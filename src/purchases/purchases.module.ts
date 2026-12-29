import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { Injectable, Module, NotFoundException, BadRequestException } from '@nestjs/common';
import { IsArray, IsEnum, IsNumber, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import { AuditService } from '../common/audit/audit.service';

export class PurchaseItemDto {
  @IsString()
  productId: string;

  @IsNumber()
  @Min(0.001)
  quantity: number;

  @IsNumber()
  @Min(0)
  unitCost: number;
}

export class CreatePurchaseDto {
  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsOptional()
  @IsString()
  invoiceNumber?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PurchaseItemDto)
  items: PurchaseItemDto[];

  @IsEnum(['CASH', 'UPI', 'CARD', 'CREDIT'])
  paymentMethod: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  paidAmount?: number;
}

@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(businessId: string) {
    return this.prisma.purchase.findMany({
      where: { businessId },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async create(actor: AuthenticatedUser, dto: CreatePurchaseDto) {
    const purchase = await this.prisma.$transaction(async (tx) => {
      const productIds = dto.items.map((i) => i.productId);
      const products = await tx.product.findMany({
        where: { id: { in: productIds }, businessId: actor.businessId },
      });
      if (products.length !== new Set(productIds).size) {
        throw new NotFoundException('One or more products not found');
      }
      const productMap = new Map(products.map((p) => [p.id, p]));

      let total = 0;
      const itemRows = dto.items.map((item) => {
        const lineTotal = Number(item.unitCost) * Number(item.quantity);
        total += lineTotal;
        return {
          productId: item.productId,
          productName: productMap.get(item.productId)!.name,
          quantity: item.quantity,
          unitCost: item.unitCost,
          lineTotal,
        };
      });

      const paidAmount = Math.min(Number(dto.paidAmount ?? total), total);
      const dueAmount = total - paidAmount;

      for (const item of itemRows) {
        const product = productMap.get(item.productId)!;
        if (product.trackInventory && !product.isService) {
          await tx.product.update({
            where: { id: item.productId },
            data: {
              stockQty: { increment: item.quantity },
              purchasePrice: item.unitCost,
            },
          });
          await tx.stockMovement.create({
            data: {
              businessId: actor.businessId,
              productId: item.productId,
              type: 'PURCHASE_IN',
              quantity: item.quantity,
              unitCost: item.unitCost,
              referenceType: 'PURCHASE',
            },
          });
        }
      }

      const created = await tx.purchase.create({
        data: {
          businessId: actor.businessId,
          supplierId: dto.supplierId,
          invoiceNumber: dto.invoiceNumber,
          status: dueAmount === 0 ? 'COMPLETED' : paidAmount === 0 ? 'PENDING_PAYMENT' : 'PARTIALLY_PAID',
          total,
          paidAmount,
          dueAmount,
          createdById: actor.userId,
          items: { create: itemRows },
          ...(paidAmount > 0
            ? {
                payments: {
                  create: {
                    businessId: actor.businessId,
                    direction: 'OUT',
                    method: dto.paymentMethod as never,
                    amount: paidAmount,
                    createdById: actor.userId,
                  },
                },
              }
            : {}),
        },
        include: { items: true },
      });

      if (dto.supplierId && dueAmount > 0) {
        await tx.supplier.update({
          where: { id: dto.supplierId },
          data: { creditBalance: { increment: dueAmount } },
        });
      }

      return created;
    });

    await this.audit.log({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'CREATE',
      entityType: 'Purchase',
      entityId: purchase.id,
      after: { total: purchase.total, paidAmount: purchase.paidAmount },
    });
    return purchase;
  }

  async addPayment(actor: AuthenticatedUser, id: string, amount: number, method: 'CASH' | 'UPI' | 'CARD') {
    return this.prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.findFirst({ where: { id, businessId: actor.businessId } });
      if (!purchase) throw new NotFoundException('Purchase not found');

      const paidAmount = Number(purchase.paidAmount) + amount;
      if (paidAmount > Number(purchase.total)) throw new BadRequestException('Payment exceeds total');
      const dueAmount = Number(purchase.total) - paidAmount;

      const updated = await tx.purchase.update({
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
          direction: 'OUT',
          method: method as never,
          amount,
          purchaseId: id,
          createdById: actor.userId,
        },
      });

      if (purchase.supplierId && Number(purchase.dueAmount) > 0) {
        await tx.supplier.update({
          where: { id: purchase.supplierId },
          data: { creditBalance: { decrement: Math.min(amount, Number(purchase.dueAmount)) } },
        });
      }

      await this.audit.log({
        businessId: actor.businessId,
        userId: actor.userId,
        action: 'UPDATE',
        entityType: 'Purchase',
        entityId: id,
        before: { paidAmount: purchase.paidAmount, dueAmount: purchase.dueAmount },
        after: { payment: amount, method, paidAmount, dueAmount },
      });

      return updated;
    });
  }
}

class PaymentDto {
  @IsNumber()
  @Min(0.01)
  amount: number;

  @IsEnum(['CASH', 'UPI', 'CARD'])
  method: string;
}

@Controller('purchases')
@UseGuards(JwtAuthGuard, BusinessContextGuard, RolesGuard)
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
export class PurchasesController {
  constructor(private readonly purchases: PurchasesService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.purchases.list(user.businessId);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreatePurchaseDto) {
    return this.purchases.create(user, dto);
  }

  @Post(':id/payments')
  addPayment(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: PaymentDto) {
    return this.purchases.addPayment(user, id, dto.amount, dto.method as 'CASH' | 'UPI' | 'CARD');
  }
}

@Module({
  controllers: [PurchasesController],
  providers: [PurchasesService],
  exports: [PurchasesService],
})
export class PurchasesModule {}
