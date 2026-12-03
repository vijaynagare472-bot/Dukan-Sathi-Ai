import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Injectable, Module, NotFoundException } from '@nestjs/common';
import { IsOptional, IsString, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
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
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(businessId: string, search?: string) {
    return this.prisma.customer.findMany({
      where: {
        businessId,
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { mobile: { contains: search } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async ledger(businessId: string, id: string) {
    const customer = await this.prisma.customer.findFirst({ where: { id, businessId } });
    if (!customer) throw new NotFoundException('Customer not found');
    const [sales, payments] = await Promise.all([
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
    return { customer, sales, payments };
  }

  async create(user: AuthenticatedUser, dto: UpsertCustomerDto) {
    const customer = await this.prisma.customer.create({
      data: { ...dto, businessId: user.businessId },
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
      where: { id, businessId: user.businessId },
    });
    if (!before) throw new NotFoundException('Customer not found');
    const after = await this.prisma.customer.update({ where: { id }, data: dto });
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
}

@Controller('customers')
@UseGuards(JwtAuthGuard, RolesGuard)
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
}

@Module({
  controllers: [CustomersController],
  providers: [CustomersService],
  exports: [CustomersService],
})
export class CustomersModule {}
