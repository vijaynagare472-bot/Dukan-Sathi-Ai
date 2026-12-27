import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../common/audit/audit.service';
import { RazorpayService } from '../subscriptions/razorpay.service';
import { CreateSaleDto, CreateUpiOrderDto } from './dto/create-sale.dto';

interface Actor {
  userId: string;
  businessId: string;
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly razorpay: RazorpayService,
  ) {}

  async nextInvoiceNumber(tx: Prisma.TransactionClient, businessId: string) {
    const settings = await tx.businessSetting.upsert({
      where: { businessId },
      update: { invoiceNextNumber: { increment: 1 } },
      create: { businessId, invoiceNextNumber: 2 },
    });
    const seq = Math.max(1, settings.invoiceNextNumber - 1);
    return `${settings.invoicePrefix}-${String(seq).padStart(6, '0')}`;
  }

  async create(actor: Actor, dto: CreateSaleDto) {
    if (dto.idempotencyKey || dto.clientUuid) {
      const existing = await this.prisma.sale.findFirst({
        where: {
          businessId: actor.businessId,
          OR: [
            ...(dto.idempotencyKey ? [{ idempotencyKey: dto.idempotencyKey }] : []),
            ...(dto.clientUuid ? [{ clientUuid: dto.clientUuid }] : []),
          ],
        },
        include: { items: true, payments: true, cashDrawerEntries: true },
      });
      if (existing) return existing;
    }

    const taxInclusive = dto.taxInclusive ?? true;
    const deliveryCharge = Number(dto.deliveryCharge ?? 0);

    const sale = await this.prisma.$transaction(async (tx) => {
      const productIds = dto.items.map((i) => i.productId);
      const products = await tx.product.findMany({
        where: { id: { in: productIds }, businessId: actor.businessId, isActive: true, deletedAt: null },
      });
      if (products.length !== new Set(productIds).size) {
        throw new NotFoundException('One or more products not found');
      }

      const productMap = new Map(products.map((p) => [p.id, p]));

      let grossSum = 0;
      let lineDiscounts = 0;
      let costTotal = 0;
      const rawLines = dto.items.map((item) => {
        const product = productMap.get(item.productId)!;
        const unitPrice = item.unitPrice ?? Number(product.sellingPrice);
        const qty = Number(item.quantity);
        const lineDiscount = Number(item.discount ?? 0);
        const lineGross = r2(unitPrice * qty - lineDiscount);
        grossSum += unitPrice * qty;
        lineDiscounts += lineDiscount;
        costTotal += Number(product.purchasePrice) * qty;
        return { product, item, unitPrice, qty, lineDiscount, lineGross };
      });

      const rawAfterLine = Math.max(0, grossSum - lineDiscounts);
      const overallDisc = Math.min(Number(dto.overallDiscount ?? 0), rawAfterLine);
      const factor = rawAfterLine <= 0 ? 1 : (rawAfterLine - overallDisc) / rawAfterLine;
      const discountTotal = r2(lineDiscounts + overallDisc);

      let taxTotal = 0;
      const itemRows = rawLines.map(({ product, item, unitPrice, qty, lineDiscount, lineGross }) => {
        const rate = Number(product.taxPercent);
        const discountedGross = lineGross * factor;
        let lineTax = 0;
        if (taxInclusive) {
          const taxable = rate > 0 ? discountedGross / (1 + rate / 100) : discountedGross;
          lineTax = r2(discountedGross - taxable);
        } else {
          lineTax = r2((discountedGross * rate) / 100);
        }
        taxTotal = r2(taxTotal + lineTax);
        return {
          productId: product.id,
          productName: product.name,
          unit: item.unit ?? product.unit,
          hsn: item.hsn ?? product.hsn,
          quantity: qty,
          unitPrice,
          unitCost: product.purchasePrice,
          discount: lineDiscount,
          taxPercent: product.taxPercent,
          lineTotal: r2(taxInclusive ? discountedGross : discountedGross + lineTax),
        };
      });

      const beforeRound = taxInclusive
        ? rawAfterLine - overallDisc + deliveryCharge
        : rawAfterLine - overallDisc + taxTotal + deliveryCharge;
      const total = Math.round(beforeRound);
      const roundOff = r2(total - beforeRound);

      // Build payment parts (split or single)
      const parts = dto.payments?.length
        ? dto.payments
        : [
            {
              method: dto.paymentMethod ?? 'CASH',
              amount:
                dto.paymentMethod === 'CREDIT'
                  ? total
                  : Number(dto.paidAmount ?? total),
            },
          ];

      const partsSum = r2(parts.reduce((s, p) => s + Number(p.amount), 0));
      if (Math.abs(partsSum - total) > 0.5) {
        throw new BadRequestException(`Payment sum (${partsSum}) does not match bill total (${total}).`);
      }

      const paidAmount = r2(
        parts.filter((p) => p.method !== 'CREDIT').reduce((s, p) => s + Number(p.amount), 0),
      );
      const dueAmount = r2(
        parts.filter((p) => p.method === 'CREDIT').reduce((s, p) => s + Number(p.amount), 0),
      );

      if (dueAmount > 0.001 && !dto.customerId) {
        throw new BadRequestException('Credit / Udhar portion requires customerId.');
      }

      let status: 'COMPLETED' | 'PARTIALLY_PAID' | 'PENDING_PAYMENT' = 'COMPLETED';
      if (paidAmount === 0 && dueAmount > 0) status = 'PENDING_PAYMENT';
      else if (dueAmount > 0) status = 'PARTIALLY_PAID';

      for (const item of itemRows) {
        const product = productMap.get(item.productId)!;
        if (product.trackInventory && !product.isService) {
          if (Number(product.stockQty) < Number(item.quantity) - 0.0001) {
            throw new BadRequestException(`Insufficient stock for ${product.name}`);
          }
          await tx.product.update({
            where: { id: item.productId },
            data: { stockQty: { decrement: item.quantity }, syncVersion: { increment: 1 } },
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
      const nonCreditPayments = parts.filter((p) => p.method !== 'CREDIT');

      const created = await tx.sale.create({
        data: {
          businessId: actor.businessId,
          clientUuid: dto.clientUuid,
          idempotencyKey: dto.idempotencyKey,
          invoiceNumber,
          customerId: dto.customerId,
          customerMobile: dto.customerMobile,
          tempBuyerName: dto.tempBuyerName,
          status,
          taxInclusive,
          subtotal: r2(grossSum),
          discountTotal,
          deliveryCharge,
          deliveryAddress: dto.deliveryAddress,
          taxTotal,
          roundOff,
          total,
          costTotal: r2(costTotal),
          paidAmount,
          dueAmount,
          payBreakdown: parts as unknown as Prisma.InputJsonValue,
          note: dto.note,
          createdById: actor.userId,
          items: { create: itemRows },
          ...(nonCreditPayments.length > 0
            ? {
                payments: {
                  create: nonCreditPayments.map((p) => ({
                    businessId: actor.businessId,
                    direction: 'IN',
                    method: p.method as never,
                    amount: p.amount,
                    customerId: dto.customerId,
                    createdById: actor.userId,
                  })),
                },
              }
            : {}),
        },
        include: { items: true, payments: true },
      });

      // Record cash drawer denomination deltas when supplied
      for (const p of parts) {
        if (p.method === 'CASH' && p.cashBreakdown) {
          for (const [key, delta] of Object.entries(p.cashBreakdown)) {
            if (!delta) continue;
            const [prefix, rawDenom] = key.split('_');
            const denom = Number(rawDenom);
            if (!Number.isInteger(denom) || denom <= 0) continue;
            await tx.cashDrawerEntry.create({
              data: {
                businessId: actor.businessId,
                saleId: created.id,
                kind: prefix === 'c' ? 'COIN' : 'NOTE',
                denom,
                delta: Number(delta),
                note: invoiceNumber,
              },
            });
          }
        }
      }

      if (dto.customerId && dueAmount > 0.001) {
        await tx.customer.update({
          where: { id: dto.customerId },
          data: { creditBalance: { increment: dueAmount }, syncVersion: { increment: 1 } },
        });
        await tx.customerLedgerEntry.create({
          data: {
            businessId: actor.businessId,
            customerId: dto.customerId,
            type: 'GAVE',
            amount: dueAmount,
            method: 'credit',
            note: invoiceNumber,
            createdById: actor.userId,
          },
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

  /** Creates a tracked UPI payment verification request (optionally backed by Razorpay Order). */
  async createUpiPaymentOrder(actor: Actor, dto: CreateUpiOrderDto) {
    const existing = await this.prisma.salePaymentOrder.findUnique({
      where: { requestId: dto.requestId },
    });
    if (existing) return existing;

    let razorpayOrderId: string | undefined;
    if (this.razorpay.enabled) {
      const order = await this.razorpay.createOrder(dto.amount, dto.requestId);
      razorpayOrderId = order.id;
    }

    return this.prisma.salePaymentOrder.create({
      data: {
        businessId: actor.businessId,
        requestId: dto.requestId,
        saleId: dto.saleId,
        razorpayOrderId,
        amount: dto.amount,
        upiId: dto.upiId,
        note: dto.note,
        status: 'PENDING',
      },
    });
  }

  /** Checks authoritative backend verification status; never marks VERIFIED on client request alone. */
  async checkUpiPaymentOrderStatus(businessId: string, requestId: string) {
    const order = await this.prisma.salePaymentOrder.findFirst({
      where: { requestId, businessId },
    });
    if (!order) throw new NotFoundException('UPI payment request not found');
    return {
      requestId: order.requestId,
      status: order.status, // PENDING | VERIFIED | FAILED
      verifiedViaWebhook: order.verifiedViaWebhook,
      razorpayOrderId: order.razorpayOrderId,
      razorpayPaymentId: order.razorpayPaymentId,
      amount: Number(order.amount),
    };
  }

  async cashDrawerSummary(businessId: string) {
    const entries = await this.prisma.cashDrawerEntry.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const notes: Record<number, number> = { 500: 0, 200: 0, 100: 0, 50: 0, 20: 0, 10: 0 };
    const coins: Record<number, number> = { 10: 0, 5: 0, 2: 0, 1: 0 };
    for (const e of entries) {
      if (e.kind === 'COIN') coins[e.denom] = (coins[e.denom] ?? 0) + e.delta;
      else notes[e.denom] = (notes[e.denom] ?? 0) + e.delta;
    }
    const trackedCashTotal =
      Object.entries(notes).reduce((s, [d, q]) => s + Number(d) * q, 0) +
      Object.entries(coins).reduce((s, [d, q]) => s + Number(d) * q, 0);
    return { notes, coins, trackedCashTotal, entriesCount: entries.length };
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
      include: { items: true, payments: true, cashDrawerEntries: true },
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
          syncVersion: { increment: 1 },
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
        data: { status: 'CANCELLED', cancelledAt: new Date(), syncVersion: { increment: 1 } },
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
        where: { businessId, deletedAt: null, expenseDate: { gte: start, lt: end } },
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
