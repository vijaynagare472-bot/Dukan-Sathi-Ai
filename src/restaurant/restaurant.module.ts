import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Injectable, Module, NotFoundException, BadRequestException } from '@nestjs/common';
import { IsArray, IsEnum, IsInt, IsNumber, IsOptional, IsString, Min, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import { AuditService } from '../common/audit/audit.service';
import { SalesService } from '../sales/sales.service';
import { SalesModule } from '../sales/sales.module';

export class CreateTableDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  capacity?: number;
}

export class KotItemDto {
  @IsString()
  productId: string;

  @IsNumber()
  @Min(0.001)
  quantity: number;
}

export class CreateKotDto {
  @IsOptional()
  @IsString()
  tableId?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => KotItemDto)
  items: KotItemDto[];

  @IsOptional()
  @IsEnum(['DINE_IN', 'TAKEAWAY', 'DELIVERY'])
  orderType?: string;
}

export class CloseKotDto {
  @IsEnum(['CASH', 'UPI', 'CARD'])
  method: string;
}

@Injectable()
export class RestaurantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sales: SalesService,
  ) {}

  listTables(businessId: string) {
    return this.prisma.restaurantTable.findMany({
      where: { businessId, isActive: true },
      orderBy: { name: 'asc' },
    });
  }

  async createTable(user: AuthenticatedUser, dto: CreateTableDto) {
    const table = await this.prisma.restaurantTable.create({
      data: { businessId: user.businessId, name: dto.name, capacity: dto.capacity ?? 4 },
    });
    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'CREATE',
      entityType: 'RestaurantTable',
      entityId: table.id,
      after: table,
    });
    return table;
  }

  async updateTable(user: AuthenticatedUser, id: string, dto: CreateTableDto) {
    const before = await this.prisma.restaurantTable.findFirst({
      where: { id, businessId: user.businessId },
    });
    if (!before) throw new NotFoundException('Table not found');
    const after = await this.prisma.restaurantTable.update({
      where: { id },
      data: { ...(dto.name ? { name: dto.name } : {}), ...(dto.capacity ? { capacity: dto.capacity } : {}) },
    });
    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'UPDATE',
      entityType: 'RestaurantTable',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  openKots(businessId: string) {
    return this.prisma.sale.findMany({
      where: {
        businessId,
        orderType: { in: ['DINE_IN', 'TAKEAWAY', 'DELIVERY'] },
        status: { in: ['PENDING_PAYMENT', 'PARTIALLY_PAID'] },
      },
      include: { items: true },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
  }

  async createKot(actor: AuthenticatedUser, dto: CreateKotDto) {
    const orderType = dto.orderType ?? 'DINE_IN';
    if (orderType === 'DINE_IN') {
      if (!dto.tableId) throw new BadRequestException('tableId required for dine-in');
      const table = await this.prisma.restaurantTable.findFirst({
        where: { id: dto.tableId, businessId: actor.businessId },
      });
      if (!table) throw new NotFoundException('Table not found');
    }

    const kot = await this.prisma.$transaction(async (tx) => {
      const productIds = dto.items.map((i) => i.productId);
      const products = await tx.product.findMany({
        where: { id: { in: productIds }, businessId: actor.businessId, isActive: true },
      });
      if (products.length !== new Set(productIds).size) {
        throw new NotFoundException('One or more menu items not found');
      }
      const productMap = new Map(products.map((p) => [p.id, p]));

      let subtotal = 0;
      let taxTotal = 0;
      let costTotal = 0;
      const itemRows = dto.items.map((item) => {
        const product = productMap.get(item.productId)!;
        const unitPrice = Number(product.sellingPrice);
        const lineSubtotal = unitPrice * Number(item.quantity);
        const tax = (lineSubtotal * Number(product.taxPercent)) / 100;
        subtotal += lineSubtotal;
        taxTotal += tax;
        costTotal += Number(product.purchasePrice) * Number(item.quantity);
        return {
          productId: product.id,
          productName: product.name,
          quantity: item.quantity,
          unitPrice,
          unitCost: product.purchasePrice,
          discount: 0,
          taxPercent: product.taxPercent,
          lineTotal: lineSubtotal + tax,
        };
      });

      const total = subtotal + taxTotal;

      for (const item of itemRows) {
        const product = productMap.get(item.productId)!;
        if (product.trackInventory && !product.isService) {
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
              referenceType: 'KOT',
            },
          });
        }
      }

      const today = new Date();
      const kotCount = await tx.sale.count({
        where: {
          businessId: actor.businessId,
          orderType: { in: ['DINE_IN', 'TAKEAWAY', 'DELIVERY'] },
          createdAt: {
            gte: new Date(today.getFullYear(), today.getMonth(), today.getDate()),
          },
        },
      });
      const kotNumber = `KOT-${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}-${String(kotCount + 1).padStart(4, '0')}`;

      const invoiceNumber = await this.sales.nextInvoiceNumber(tx, actor.businessId);

      return tx.sale.create({
        data: {
          businessId: actor.businessId,
          invoiceNumber,
          status: 'PENDING_PAYMENT',
          subtotal,
          discountTotal: 0,
          taxTotal,
          total,
          costTotal,
          paidAmount: 0,
          dueAmount: total,
          orderType,
          tableId: dto.tableId,
          kotNumber,
          createdById: actor.userId,
          items: { create: itemRows },
        },
        include: { items: true },
      });
    });

    await this.audit.log({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'CREATE',
      entityType: 'KOT',
      entityId: kot.id,
      after: { kotNumber: kot.kotNumber, total: kot.total, tableId: kot.tableId },
    });
    return kot;
  }

  async closeKot(actor: AuthenticatedUser, id: string, dto: CloseKotDto) {
    const sale = await this.prisma.sale.findFirst({ where: { id, businessId: actor.businessId } });
    if (!sale) throw new NotFoundException('KOT not found');
    if (sale.status === 'CANCELLED') throw new BadRequestException('KOT is cancelled');
    if (Number(sale.dueAmount) <= 0) throw new BadRequestException('KOT already settled');

    const settled = await this.sales.addPayment(actor, id, Number(sale.dueAmount), dto.method as 'CASH' | 'UPI' | 'CARD');
    await this.audit.log({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'UPDATE',
      entityType: 'KOT',
      entityId: id,
      after: { kotNumber: sale.kotNumber, closed: true, method: dto.method },
    });
    return settled;
  }

  async cancelKot(actor: AuthenticatedUser, id: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, businessId: actor.businessId },
      include: { items: true },
    });
    if (!sale) throw new NotFoundException('KOT not found');
    if (Number(sale.paidAmount) > 0) throw new BadRequestException('Cannot cancel a paid KOT');

    const cancelled = await this.sales.cancel(actor, id);
    await this.audit.log({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'CANCEL',
      entityType: 'KOT',
      entityId: id,
      after: { kotNumber: sale.kotNumber },
    });
    return cancelled;
  }

  async dailyClosing(businessId: string, date: string) {
    const day = new Date(date);
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate());
    const end = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);

    const [sales, byOrderType, expenses, openKots] = await Promise.all([
      this.prisma.sale.aggregate({
        where: { businessId, status: { not: 'CANCELLED' }, createdAt: { gte: start, lt: end } },
        _sum: { total: true, costTotal: true, taxTotal: true, paidAmount: true, dueAmount: true },
        _count: true,
      }),
      this.prisma.sale.groupBy({
        by: ['orderType'],
        where: { businessId, status: { not: 'CANCELLED' }, createdAt: { gte: start, lt: end } },
        _sum: { total: true, costTotal: true },
        _count: true,
      }),
      this.prisma.expense.aggregate({
        where: { businessId, expenseDate: { gte: start, lt: end } },
        _sum: { amount: true },
      }),
      this.prisma.sale.count({
        where: {
          businessId,
          status: { in: ['PENDING_PAYMENT', 'PARTIALLY_PAID'] },
          createdAt: { lt: end },
        },
      }),
    ]);

    const total = Number(sales._sum.total ?? 0);
    const cost = Number(sales._sum.costTotal ?? 0);
    return {
      date: start.toISOString().slice(0, 10),
      orders: sales._count,
      sales: total,
      foodCost: cost,
      foodCostPercent: total > 0 ? Math.round((cost / total) * 10000) / 100 : 0,
      grossProfit: total - cost,
      taxes: Number(sales._sum.taxTotal ?? 0),
      collected: Number(sales._sum.paidAmount ?? 0),
      dues: Number(sales._sum.dueAmount ?? 0),
      expenses: Number(expenses._sum.amount ?? 0),
      byOrderType,
      openBills: openKots,
    };
  }
}

@Controller('restaurant')
@UseGuards(JwtAuthGuard, BusinessContextGuard, RolesGuard)
export class RestaurantController {
  constructor(private readonly restaurant: RestaurantService) {}

  @Get('tables')
  tables(@CurrentUser() user: AuthenticatedUser) {
    return this.restaurant.listTables(user.businessId);
  }

  @Post('tables')
  @Roles('OWNER', 'MANAGER')
  createTable(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateTableDto) {
    return this.restaurant.createTable(user, dto);
  }

  @Patch('tables/:id')
  @Roles('OWNER', 'MANAGER')
  updateTable(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: CreateTableDto) {
    return this.restaurant.updateTable(user, id, dto);
  }

  @Get('kots/open')
  openKots(@CurrentUser() user: AuthenticatedUser) {
    return this.restaurant.openKots(user.businessId);
  }

  @Post('kots')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'STAFF')
  createKot(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateKotDto) {
    return this.restaurant.createKot(user, dto);
  }

  @Post('kots/:id/close')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  closeKot(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: CloseKotDto) {
    return this.restaurant.closeKot(user, id, dto);
  }

  @Post('kots/:id/cancel')
  @Roles('OWNER', 'MANAGER')
  cancelKot(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.restaurant.cancelKot(user, id);
  }

  @Get('daily-closing')
  dailyClosing(@CurrentUser() user: AuthenticatedUser, @Query('date') date: string) {
    return this.restaurant.dailyClosing(user.businessId, date);
  }
}

@Module({
  imports: [SalesModule],
  controllers: [RestaurantController],
  providers: [RestaurantService],
  exports: [RestaurantService],
})
export class RestaurantModule {}
