import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Injectable, Module, NotFoundException } from '@nestjs/common';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import { AuditService } from '../common/audit/audit.service';

export class UpsertCustomerDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsOptional()
  @IsString()
  mobile?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  clientUuid?: string;

  @IsOptional()
  @IsBoolean()
  whatsappOptIn?: boolean;

  @IsOptional()
  @IsBoolean()
  whatsappOptedOut?: boolean;

  @IsOptional()
  @IsString()
  preferredLang?: string;
}

export class CustomerLedgerDto {
  @IsNumber()
  @Min(0.01)
  amount: number;

  @IsOptional()
  @IsEnum(['CASH', 'UPI', 'CARD', 'CREDIT'])
  method?: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsString()
  clientUuid?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private cleanMobile(mobile?: string): string | null {
    const clean = (mobile ?? '').trim();
    return clean.length > 0 ? clean : null;
  }

  list(businessId: string, search?: string) {
    return this.prisma.customer.findMany({
      where: {
        businessId,
        deletedAt: null,
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { mobile: { contains: search } },
              ],
            }
          : {}),
      },
      orderBy: [{ creditBalance: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
  }

  async ledger(businessId: string, id: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, businessId, deletedAt: null },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    const [ledgerEntries, sales, payments] = await Promise.all([
      this.prisma.customerLedgerEntry.findMany({
        where: { businessId, customerId: id },
        orderBy: { entryDate: 'desc' },
        take: 200,
      }),
      this.prisma.sale.findMany({
        where: { businessId, customerId: id },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.payment.findMany({
        where: { businessId, customerId: id },
        orderBy: { paidAt: 'desc' },
        take: 100,
      }),
    ]);
    return { customer, ledgerEntries, sales, payments };
  }

  async create(user: AuthenticatedUser, dto: UpsertCustomerDto) {
    if (dto.clientUuid) {
      const existing = await this.prisma.customer.findFirst({
        where: { businessId: user.businessId, clientUuid: dto.clientUuid },
      });
      if (existing) return existing;
    }

    const customer = await this.prisma.customer.create({
      data: {
        businessId: user.businessId,
        name: dto.name.trim(),
        mobile: this.cleanMobile(dto.mobile),
        notes: dto.notes?.trim(),
        clientUuid: dto.clientUuid,
        whatsappOptIn: dto.whatsappOptIn ?? false,
        whatsappOptedOut: dto.whatsappOptedOut ?? false,
        preferredLang: dto.preferredLang ?? 'hi',
      },
    });
    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'CREATE',
      entityType: 'Customer',
      entityId: customer.id,
      after: customer,
    });
    return customer;
  }

  async update(user: AuthenticatedUser, id: string, dto: UpsertCustomerDto) {
    const before = await this.prisma.customer.findFirst({
      where: { id, businessId: user.businessId, deletedAt: null },
    });
    if (!before) throw new NotFoundException('Customer not found');
    const after = await this.prisma.customer.update({
      where: { id },
      data: {
        name: dto.name.trim(),
        mobile: dto.mobile !== undefined ? this.cleanMobile(dto.mobile) : undefined,
        notes: dto.notes?.trim(),
        whatsappOptIn: dto.whatsappOptIn,
        whatsappOptedOut: dto.whatsappOptedOut,
        preferredLang: dto.preferredLang,
        syncVersion: { increment: 1 },
      },
    });
    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'UPDATE',
      entityType: 'Customer',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  /** Standalone customer Udhar (GAVE) or payment collection (GOT) compatible with Flutter Khata. */
  async recordLedger(user: AuthenticatedUser, customerId: string, type: 'GAVE' | 'GOT', dto: CustomerLedgerDto) {
    if (dto.idempotencyKey) {
      const replay = await this.prisma.customerLedgerEntry.findFirst({
        where: { businessId: user.businessId, idempotencyKey: dto.idempotencyKey },
      });
      if (replay) {
        const customer = await this.prisma.customer.findUnique({ where: { id: customerId } });
        return { entry: replay, customer, duplicate: true };
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const cust = await tx.customer.findFirst({
        where: { id: customerId, businessId: user.businessId, deletedAt: null },
      });
      if (!cust) throw new NotFoundException('Customer not found');

      const nextBalance =
        type === 'GAVE'
          ? Number(cust.creditBalance) + dto.amount
          : Math.max(0, Number(cust.creditBalance) - dto.amount);

      const updatedCust = await tx.customer.update({
        where: { id: customerId },
        data: { creditBalance: nextBalance, syncVersion: { increment: 1 } },
      });

      const entry = await tx.customerLedgerEntry.create({
        data: {
          businessId: user.businessId,
          customerId,
          type,
          amount: dto.amount,
          method: dto.method?.toLowerCase() ?? (type === 'GAVE' ? 'credit' : 'cash'),
          note: dto.note?.trim(),
          clientUuid: dto.clientUuid,
          idempotencyKey: dto.idempotencyKey,
          createdById: user.userId,
        },
      });

      if (type === 'GOT') {
        await tx.payment.create({
          data: {
            businessId: user.businessId,
            direction: 'IN',
            method: ((dto.method ?? 'CASH').toUpperCase() as 'CASH' | 'UPI' | 'CARD' | 'CREDIT'),
            amount: dto.amount,
            customerId,
            reference: dto.note?.trim(),
            createdById: user.userId,
          },
        });
      }

      return { entry, customer: updatedCust, duplicate: false };
    });

    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'CREATE',
      entityType: 'CustomerLedgerEntry',
      entityId: result.entry.id,
      after: { type, amount: dto.amount, customerId, creditBalance: result.customer.creditBalance },
    });
    return result;
  }
}

@Controller('customers')
@UseGuards(JwtAuthGuard, BusinessContextGuard, RolesGuard)
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Query('search') search?: string) {
    return this.customers.list(user.businessId, search);
  }

  @Get(':id/ledger')
  ledger(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.customers.ledger(user.businessId, id);
  }

  @Post()
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpsertCustomerDto) {
    return this.customers.create(user, dto);
  }

  @Patch(':id')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  update(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpsertCustomerDto) {
    return this.customers.update(user, id, dto);
  }

  @Post(':id/credit')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  addCredit(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: CustomerLedgerDto) {
    return this.customers.recordLedger(user, id, 'GAVE', dto);
  }

  @Post(':id/payments')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  collectDue(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: CustomerLedgerDto) {
    return this.customers.recordLedger(user, id, 'GOT', dto);
  }
}

@Module({
  controllers: [CustomersController],
  providers: [CustomersService],
  exports: [CustomersService],
})
export class CustomersModule {}
