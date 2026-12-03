import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../common/audit/audit.service';
import { CreateSaleDto } from './dto/create-sale.dto';

interface Actor {
  userId: string;
  businessId: string;
}

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async nextInvoiceNumber(tx: Prisma.TransactionClient, businessId: string) {
    const settings = await tx.businessSetting.findUnique({ where: { businessId } });
    if (!settings) throw new BadRequestException('Business settings missing');
    const number = `${settings.invoicePrefix}-${String(settings.invoiceNextNumber).padStart(6, '0')}`;
    await tx.businessSetting.update({
      where: { businessId },
      data: { invoiceNextNumber: { increment: 1 } },
    });
    return number;
  }

  async create(actor: Actor, dto: CreateSaleDto) {
    const sale = await this.prisma.$transaction(async (tx) => {
      const productIds = dto.items.map((i) => i.productId);
      const products = await tx.product.findMany({
        where: { id: { in: productIds }, businessId: actor.businessId, isActive: true },
      });
      if (products.length !== new Set(productIds).size) {
        throw new NotFoundException('One or more products not found');
      }

      const productMap = new Map(products.map((p) => [p.id, p]));

      let subtotal = 0;
      let discountTotal = Number(dto.overallDiscount ?? 0);
      let taxTotal = 0;
      let costTotal = 0;

      const itemRows = dto.items.map((item) => {
        const product = productMap.get(item.productId)!;
        const unitPrice = item.unitPrice ?? Number(product.sellingPrice);
        const lineDiscount = Number(item.discount ?? 0);
        const lineSubtotal = unitPrice * Number(item.quantity);
        const taxable = lineSubtotal - lineDiscount;
        const tax = (taxable * Number(product.taxPercent)) / 100;
        const lineTotal = taxable + tax;

        subtotal += lineSubtotal;
        discountTotal += lineDiscount;
        taxTotal += tax;
        costTotal += Number(product.purchasePrice) * Number(item.quantity);

        return {
          productId: product.id,
          productName: product.name,
          quantity: item.quantity,
          unitPrice,
          unitCost: product.purchasePrice,
          discount: lineDiscount,
          taxPercent: product.taxPercent,
          lineTotal,
        };
      });

      const total = subtotal - discountTotal + taxTotal;
      const paidAmount = Math.min(Number(dto.paidAmount ?? total), total);
      const dueAmount = total - paidAmount;

      let status: 'COMPLETED' | 'PARTIALLY_PAID' | 'PENDING_PAYMENT' = 'COMPLETED';
      if (paidAmount === 0) status = 'PENDING_PAYMENT';
      else if (dueAmount > 0) status = 'PARTIALLY_PAID';

      for (const item of itemRows) {
        const product = productMap.get(item.productId)!;
        if (product.trackInventory && !product.isService) {
          if (Number(product.stockQty) < Number(item.quantity)) {
            throw new BadRequestException(`Insufficient stock for ${product.name}`);
          }
          await tx.product.update({
            where: { id: item.productId },
            data: { stockQty: { decrement: item.quantity } },
          });
          await tx.stockMovement.create({
            data: {
              businessId: actor.businessId,
              productId: item.productId,
              type: 'SALE_OUT',
              quantity: item.quantity,
              unitCost: item.unitCost,
              referenceType: 'SALE',
            },
          });
        }
      }

      const invoiceNumber = await this.nextInvoiceNumber(tx, actor.businessId);

      const created = await tx.sale.create({
        data: {
          businessId: actor.businessId,
          invoiceNumber,
          customerId: dto.customerId,
          status,
          subtotal,
          discountTotal,
          taxTotal,
          total,
          costTotal,
          paidAmount,
          dueAmount,
          note: dto.note,
          createdById: actor.userId,
          items: { create: itemRows },
          ...(paidAmount > 0
            ? {
                payments: {
                  create: {
                    businessId: actor.businessId,
                    direction: 'IN',
                    method: dto.paymentMethod as never,
                    amount: paidAmount,
                    customerId: dto.customerId,
                    createdById: actor.userId,
                  },
                },
              }
            : {}),
        },
        include: { items: true, payments: true },
      });

      if (dto.customerId && dueAmount > 0) {
        await tx.customer.update({
          where: { id: dto.customerId },
          data: { creditBalance: { increment: dueAmount } },
        });
      }

      return created;
    });

    await this.audit.log({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'CREATE',
      entityType: 'Sale',
      entityId: sale.id,
      after: { invoiceNumber: sale.invoiceNumber, total: sale.total, paidAmount: sale.paidAmount },
    });
    return sale;
  }

  list(businessId: string, from?: string, to?: string, customerId?: string) {
    return this.prisma.sale.findMany({
      where: {
        businessId,
        ...(customerId ? { customerId } : {}),
        ...(from || to
          ? {
              createdAt: {
                ...(from ? { gte: new Date(from) } : {}),
                ...(to ? { lte: new Date(to) } : {}),
              },
            }
          : {}),
      },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async get(businessId: string, id: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, businessId },
      include: { items: true, payments: true },
    });
    if (!sale) throw new NotFoundException('Sale not found');
    return sale;
  }

  async addPayment(actor: Actor, id: string, amount: number, method: 'CASH' | 'UPI' | 'CARD') {
    return this.prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findFirst({ where: { id, businessId: actor.businessId } });
      if (!sale) throw new NotFoundException('Sale not found');
      if (sale.status === 'CANCELLED') throw new BadRequestException('Sale is cancelled');

      const paidAmount = Number(sale.paidAmount) + amount;
      if (paidAmount > Number(sale.total)) {
        throw new BadRequestException('Payment exceeds total');
      }
      const dueAmount = Number(sale.total) - paidAmount;

      const updated = await tx.sale.update({
        where: { id },
        data: {
          paidAmount,
          dueAmount,
          status: dueAmount === 0 ? 'COMPLETED' : 'PARTIALLY_PAID',
        },
      });

      await tx.payment.create({
        data: {
          businessId: actor.businessId,
          direction: 'IN',
          method: method as never,
          amount,
          saleId: id,
          customerId: sale.customerId,
          createdById: actor.userId,
        },
      });

      if (sale.customerId && Number(sale.dueAmount) > 0) {
        await tx.customer.update({
          where: { id: sale.customerId },
          data: { creditBalance: { decrement: Math.min(amount, Number(sale.dueAmount)) } },
        });
      }

      await this.audit.log({
        businessId: actor.businessId,
        userId: actor.userId,
        action: 'UPDATE',
        entityType: 'Sale',
        entityId: id,
        before: { paidAmount: sale.paidAmount, dueAmount: sale.dueAmount },
        after: { payment: amount, method, paidAmount, dueAmount },
      });

      return updated;
    });
  }

  async cancel(actor: Actor, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findFirst({
        where: { id, businessId: actor.businessId },
        include: { items: true },
      });
      if (!sale) throw new NotFoundException('Sale not found');
      if (sale.status === 'CANCELLED') throw new BadRequestException('Already cancelled');

      for (const item of sale.items) {
        const product = await tx.product.findUnique({ where: { id: item.productId } });
        if (product?.trackInventory && !product.isService) {
          await tx.product.update({
            where: { id: item.productId },
            data: { stockQty: { increment: item.quantity } },
          });
          await tx.stockMovement.create({
            data: {
              businessId: actor.businessId,
              productId: item.productId,
              type: 'RETURN_IN',
              quantity: item.quantity,
              referenceType: 'SALE_CANCEL',
              referenceId: id,
            },
          });
        }
      }

      if (sale.customerId && Number(sale.dueAmount) > 0) {
        await tx.customer.update({
          where: { id: sale.customerId },
          data: { creditBalance: { decrement: Number(sale.dueAmount) } },
        });
      }

      const cancelled = await tx.sale.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });

      await this.audit.log({
        businessId: actor.businessId,
        userId: actor.userId,
        action: 'CANCEL',
        entityType: 'Sale',
        entityId: id,
        before: { status: sale.status, total: sale.total },
        after: { status: 'CANCELLED' },
      });

      return cancelled;
    });
  }

  async dailyReport(businessId: string, date: string) {
    const day = new Date(date);
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate());
    const end = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);

    const [sales, expenses, byMethod] = await Promise.all([
      this.prisma.sale.aggregate({
        where: { businessId, status: { not: 'CANCELLED' }, createdAt: { gte: start, lt: end } },
        _sum: { total: true, costTotal: true, taxTotal: true, paidAmount: true, dueAmount: true },
        _count: true,
      }),
      this.prisma.expense.aggregate({
        where: { businessId, expenseDate: { gte: start, lt: end } },
        _sum: { amount: true },
      }),
      this.prisma.payment.groupBy({
        by: ['method'],
        where: { businessId, direction: 'IN', paidAt: { gte: start, lt: end } },
        _sum: { amount: true },
      }),
    ]);

    const total = Number(sales._sum.total ?? 0);
    const cost = Number(sales._sum.costTotal ?? 0);
    return {
      date: start.toISOString().slice(0, 10),
      orders: sales._count,
      sales: total,
      cogs: cost,
      grossProfit: total - cost,
      taxes: Number(sales._sum.taxTotal ?? 0),
      collected: Number(sales._sum.paidAmount ?? 0),
      dues: Number(sales._sum.dueAmount ?? 0),
      expenses: Number(expenses._sum.amount ?? 0),
      collectionByMethod: byMethod,
    };
  }
}
