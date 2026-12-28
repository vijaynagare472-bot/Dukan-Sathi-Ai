import { Body, Controller, Get, Injectable, Module, Post, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsArray, IsObject, IsOptional, IsString, ValidateNested } from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import { ProductsService } from '../products/products.service';
import { CustomersService } from '../customers/customers.module';
import { SalesService } from '../sales/sales.service';
import { ExpensesService } from '../expenses/expenses.module';
import { ProductsModule } from '../products/products.module';
import { CustomersModule } from '../customers/customers.module';
import { SalesModule } from '../sales/sales.module';
import { ExpensesModule } from '../expenses/expenses.module';

export class SyncOpItemDto {
  @IsString()
  opId: string;

  @IsString()
  idempotencyKey: string;

  @IsString()
  entityType: string; // PRODUCT | CUSTOMER | LEDGER | SALE | EXPENSE | CASH_DRAWER | PURCHASE

  @IsOptional()
  @IsString()
  clientUuid?: string;

  @IsObject()
  payload: Record<string, unknown>;
}

export class PushSyncDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SyncOpItemDto)
  operations: SyncOpItemDto[];
}

@Injectable()
export class SyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly customers: CustomersService,
    private readonly sales: SalesService,
    private readonly expenses: ExpensesService,
  ) {}

  private async resolveProductId(businessId: string, ref?: string): Promise<string | undefined> {
    if (!ref) return undefined;
    const byId = await this.prisma.product.findFirst({ where: { businessId, id: ref } });
    if (byId) return byId.id;
    const byUuid = await this.prisma.product.findFirst({ where: { businessId, clientUuid: ref } });
    return byUuid?.id;
  }

  private async resolveCustomerId(businessId: string, ref?: string): Promise<string | undefined> {
    if (!ref) return undefined;
    const byId = await this.prisma.customer.findFirst({ where: { businessId, id: ref } });
    if (byId) return byId.id;
    const byUuid = await this.prisma.customer.findFirst({ where: { businessId, clientUuid: ref } });
    return byUuid?.id;
  }

  async pushBatch(actor: AuthenticatedUser, ops: SyncOpItemDto[]) {
    const results: Array<{
      opId: string;
      idempotencyKey: string;
      status: string;
      serverId?: string;
      duplicate?: boolean;
      error?: string;
    }> = [];

    for (const op of ops) {
      const existing = await this.prisma.syncOperation.findUnique({
        where: {
          businessId_idempotencyKey: {
            businessId: actor.businessId,
            idempotencyKey: op.idempotencyKey,
          },
        },
      });
      if (existing && existing.status === 'APPLIED') {
        results.push({
          opId: op.opId,
          idempotencyKey: op.idempotencyKey,
          status: 'APPLIED',
          serverId: existing.serverId ?? undefined,
          duplicate: true,
        });
        continue;
      }

      try {
        const p = op.payload;
        let serverId: string | undefined;
        const kind = op.entityType.toUpperCase();

        if (kind === 'PRODUCT' || kind === 'PRODUCT_UPSERT') {
          const prod = await this.products.create(actor, {
            name: String(p.name ?? 'Item'),
            clientUuid: op.clientUuid ?? (p.clientUuid ? String(p.clientUuid) : undefined),
            categoryName: p.category ? String(p.category) : undefined,
            unit: p.unit ? String(p.unit) : 'PCS',
            hsn: p.hsn ? String(p.hsn) : undefined,
            barcode: p.barcode ? String(p.barcode) : undefined,
            purchasePrice: Number(p.purchasePrice ?? p.purchase_price ?? 0),
            sellingPrice: Number(p.sellingPrice ?? p.sell_price ?? p.sellPrice ?? 0),
            taxPercent: Number(p.taxPercent ?? p.gstRate ?? p.gst_rate ?? 0),
            openingStock: Number(p.stock ?? p.openingStock ?? 0),
            minStockLevel: Number(p.minStock ?? p.minStockLevel ?? 0),
            photoUrl: p.photoUrl ? String(p.photoUrl) : undefined,
            photoPreset: p.photoPreset ? String(p.photoPreset) : undefined,
          });
          serverId = prod.id;
        } else if (kind === 'CUSTOMER' || kind === 'CUSTOMER_UPSERT') {
          const cust = await this.customers.create(actor, {
            name: String(p.name ?? 'Customer'),
            mobile: p.mobile ? String(p.mobile) : (p.phone ? String(p.phone) : undefined),
            notes: p.notes ? String(p.notes) : undefined,
            clientUuid: op.clientUuid ?? (p.clientUuid ? String(p.clientUuid) : undefined),
          });
          serverId = cust.id;
        } else if (kind === 'LEDGER' || kind === 'CUSTOMER_CREDIT' || kind === 'CUSTOMER_PAYMENT') {
          const cid = await this.resolveCustomerId(
            actor.businessId,
            String(p.customerId ?? p.customerClientUuid ?? ''),
          );
          if (!cid) throw new Error('Customer not resolved for ledger sync');
          const defaultType = kind === 'CUSTOMER_PAYMENT' ? 'GOT' : 'GAVE';
          const type = String(p.type ?? defaultType).toUpperCase() === 'GOT' ? 'GOT' : 'GAVE';
          const out = await this.customers.recordLedger(actor, cid, type, {
            amount: Number(p.amount ?? 0),
            method: p.method ? String(p.method).toUpperCase() : undefined,
            note: p.note ? String(p.note) : undefined,
            clientUuid: op.clientUuid,
            idempotencyKey: op.idempotencyKey,
          });
          serverId = out.entry.id;
        } else if (kind === 'EXPENSE' || kind === 'EXPENSE_CREATE') {
          const exp = await this.expenses.create(actor, {
            category: String(p.category ?? 'OTHER'),
            amount: Number(p.amount ?? 0),
            description: p.note ? String(p.note) : (p.description ? String(p.description) : undefined),
            paidVia: p.method ? String(p.method).toUpperCase() : 'CASH',
            expenseDate: String(p.date ?? p.expenseDate ?? new Date().toISOString()),
            source: p.source ? String(p.source) : 'offline_sync',
            clientUuid: op.clientUuid ?? (p.clientUuid ? String(p.clientUuid) : undefined),
          });
          serverId = exp.id;
        } else if (kind === 'SALE' || kind === 'SALE_CREATE') {
          const rawItems = Array.isArray(p.items) ? (p.items as Array<Record<string, unknown>>) : [];
          const items: Array<{
            productId: string;
            quantity: number;
            unitPrice?: number;
            discount?: number;
            unit?: string;
            hsn?: string;
          }> = [];
          for (const it of rawItems) {
            const rawProdRef =
              it.productId ??
              it.productClientUuid ??
              it.clientUuid ??
              (it.localProductId !== undefined ? `prod_${it.localProductId}` : '');
            const pid = await this.resolveProductId(actor.businessId, String(rawProdRef));
            if (!pid) throw new Error(`Product not resolved: ${String(rawProdRef)}`);
            items.push({
              productId: pid,
              quantity: Number(it.quantity ?? it.qty ?? 1),
              unitPrice: it.unitPrice !== undefined ? Number(it.unitPrice) : Number(it.price ?? 0),
              discount: it.discount !== undefined ? Number(it.discount) : 0,
              unit: it.unit ? String(it.unit) : undefined,
              hsn: it.hsn ? String(it.hsn) : undefined,
            });
          }
          const cid = p.customerId || p.customerClientUuid
            ? await this.resolveCustomerId(actor.businessId, String(p.customerId ?? p.customerClientUuid))
            : undefined;
          const rawPayments = Array.isArray(p.payments)
            ? p.payments
            : (Array.isArray(p.payBreakdown) ? p.payBreakdown : undefined);
          const normMethod = (m: unknown): string => {
            const up = String(m ?? 'CASH').trim().toUpperCase();
            if (up === 'UDHAR') return 'CREDIT';
            if (['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CREDIT', 'OTHER'].includes(up)) return up;
            return 'OTHER';
          };
          const mappedPayments = Array.isArray(rawPayments)
            ? (rawPayments as Array<Record<string, unknown>>).map((part) => ({
                method: normMethod(part.method),
                amount: Number(part.amount ?? 0),
                ...(part.cashBreakdown && typeof part.cashBreakdown === 'object'
                  ? { cashBreakdown: part.cashBreakdown as Record<string, number> }
                  : {}),
              }))
            : undefined;
          const sale = await this.sales.create(actor, {
            customerId: cid,
            customerMobile: p.customerMobile ? String(p.customerMobile) : undefined,
            tempBuyerName: p.tempBuyerName ? String(p.tempBuyerName) : undefined,
            clientUuid: op.clientUuid ?? (p.clientUuid ? String(p.clientUuid) : undefined),
            idempotencyKey: op.idempotencyKey,
            items,
            payments: mappedPayments as never,
            paymentMethod: p.paymentMethod
              ? normMethod(p.paymentMethod)
              : (p.method ? normMethod(p.method) : undefined),
            paidAmount: p.paidAmount !== undefined
              ? Number(p.paidAmount)
              : (p.paid !== undefined ? Number(p.paid) : undefined),
            overallDiscount: p.overallDiscount !== undefined
              ? Number(p.overallDiscount)
              : (p.discount !== undefined ? Number(p.discount) : 0),
            deliveryCharge: p.deliveryCharge !== undefined ? Number(p.deliveryCharge) : 0,
            deliveryAddress: p.deliveryAddress ? String(p.deliveryAddress) : undefined,
            taxInclusive: p.taxInclusive !== undefined ? Boolean(p.taxInclusive) : true,
            note: p.note ? String(p.note) : undefined,
          });
          serverId = sale.id;
        } else if (kind === 'PURCHASE' || kind === 'STOCK_ADJUST') {
          const pid = await this.resolveProductId(
            actor.businessId,
            String(p.productId ?? p.productClientUuid ?? ''),
          );
          if (!pid) throw new Error('Product not resolved for stock sync');
          const delta = Number(p.delta ?? p.qty ?? 0);
          const rawReason = String(p.type ?? '').toUpperCase();
          const reason: 'ADJUSTMENT' | 'WASTAGE' = rawReason.includes('WAST') || rawReason.includes('DAMAGE') ? 'WASTAGE' : 'ADJUSTMENT';
          const updatedProd = await this.products.adjustStock(
            actor,
            pid,
            delta,
            reason,
            p.note ? String(p.note) : undefined,
          );
          serverId = updatedProd.id;
        } else if (kind === 'SALE_CANCEL') {
          const saleRef = String(p.saleClientUuid ?? op.clientUuid ?? p.saleId ?? '');
          const saleRow = await this.prisma.sale.findFirst({
            where: {
              businessId: actor.businessId,
              OR: [{ clientUuid: saleRef }, { id: saleRef }],
            },
          });
          if (saleRow && saleRow.status !== 'CANCELLED') {
            await this.sales.cancel(actor, saleRow.id);
          }
          serverId = saleRow?.id;
        } else {
          throw new Error(`Unsupported sync entityType: ${op.entityType}`);
        }

        await this.prisma.syncOperation.upsert({
          where: {
            businessId_idempotencyKey: {
              businessId: actor.businessId,
              idempotencyKey: op.idempotencyKey,
            },
          },
          update: { status: 'APPLIED', serverId, error: null },
          create: {
            businessId: actor.businessId,
            opId: op.opId,
            idempotencyKey: op.idempotencyKey,
            entityType: kind,
            clientUuid: op.clientUuid,
            serverId,
            status: 'APPLIED',
          },
        });

        results.push({
          opId: op.opId,
          idempotencyKey: op.idempotencyKey,
          status: 'APPLIED',
          serverId,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Sync failed';
        await this.prisma.syncOperation.upsert({
          where: {
            businessId_idempotencyKey: {
              businessId: actor.businessId,
              idempotencyKey: op.idempotencyKey,
            },
          },
          update: { status: 'FAILED', error: msg.slice(0, 500) },
          create: {
            businessId: actor.businessId,
            opId: op.opId,
            idempotencyKey: op.idempotencyKey,
            entityType: op.entityType,
            clientUuid: op.clientUuid,
            status: 'FAILED',
            error: msg.slice(0, 500),
          },
        });
        results.push({
          opId: op.opId,
          idempotencyKey: op.idempotencyKey,
          status: 'FAILED',
          error: msg,
        });
      }
    }

    return {
      processed: results.length,
      applied: results.filter((r) => r.status === 'APPLIED').length,
      failed: results.filter((r) => r.status === 'FAILED').length,
      results,
    };
  }

  async pullDelta(businessId: string, since?: string, take = 200) {
    const cursor = since ? new Date(since) : new Date(0);
    const [products, customers, sales, expenses, ledgerEntries] = await Promise.all([
      this.prisma.product.findMany({
        where: { businessId, updatedAt: { gte: cursor } },
        take,
        orderBy: { updatedAt: 'asc' },
      }),
      this.prisma.customer.findMany({
        where: { businessId, updatedAt: { gte: cursor } },
        take,
        orderBy: { updatedAt: 'asc' },
      }),
      this.prisma.sale.findMany({
        where: { businessId, updatedAt: { gte: cursor } },
        include: { items: true },
        take,
        orderBy: { updatedAt: 'asc' },
      }),
      this.prisma.expense.findMany({
        where: { businessId, updatedAt: { gte: cursor } },
        take,
        orderBy: { updatedAt: 'asc' },
      }),
      this.prisma.customerLedgerEntry.findMany({
        where: { businessId, createdAt: { gte: cursor } },
        take,
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    return {
      serverTime: new Date().toISOString(),
      products,
      customers,
      sales,
      expenses,
      ledgerEntries,
    };
  }
}

@Controller('sync')
@UseGuards(JwtAuthGuard, BusinessContextGuard, RolesGuard)
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  @Post('push')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  push(@CurrentUser() user: AuthenticatedUser, @Body() dto: PushSyncDto) {
    return this.sync.pushBatch(user, dto.operations);
  }

  @Get('pull')
  pull(
    @CurrentUser() user: AuthenticatedUser,
    @Query('since') since?: string,
    @Query('take') take?: string,
  ) {
    return this.sync.pullDelta(user.businessId, since, take ? Math.min(500, Number(take)) : 200);
  }
}

@Module({
  imports: [ProductsModule, CustomersModule, SalesModule, ExpensesModule],
  controllers: [SyncController],
  providers: [SyncService],
  exports: [SyncService],
})
export class SyncModule {}
