import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Injectable, Module, NotFoundException } from '@nestjs/common';
import {
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import { AuditService } from '../common/audit/audit.service';

const EXPENSE_CATEGORIES = [
  'SHOP_RENT',
  'ELECTRICITY',
  'STAFF_SALARY',
  'TRANSPORT',
  'MAINTENANCE',
  'RAW_MATERIAL',
  'FOOD',
  'MARKETING',
  'INTERNET',
  'OTHER',
] as const;

const PAYMENT_METHODS = ['CASH', 'UPI', 'CARD', 'CREDIT'] as const;

export class CreateExpenseDto {
  @IsEnum(EXPENSE_CATEGORIES)
  category: string;

  @IsNumber()
  @Min(0.01)
  amount: number;

  @IsOptional()
  @IsString()
  description?: string;

  @IsEnum(PAYMENT_METHODS)
  paidVia: string;

  @IsDateString()
  expenseDate: string;

  @IsOptional()
  @IsString()
  receiptUrl?: string;
}

export class UpdateExpenseDto {
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  amount?: number;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(PAYMENT_METHODS)
  paidVia?: string;

  @IsOptional()
  @IsDateString()
  expenseDate?: string;
}

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async summary(businessId: string, from: Date, to: Date) {
    const group = await this.prisma.expense.groupBy({
      by: ['category'],
      where: { businessId, expenseDate: { gte: from, lte: to } },
      _sum: { amount: true },
    });
    const total = group.reduce((sum, g) => sum + Number(g._sum.amount ?? 0), 0);
    return { total, byCategory: group };
  }

  list(businessId: string, from?: string, to?: string) {
    return this.prisma.expense.findMany({
      where: {
        businessId,
        ...(from || to
          ? {
              expenseDate: {
                ...(from ? { gte: new Date(from) } : {}),
                ...(to ? { lte: new Date(to) } : {}),
              },
            }
          : {}),
      },
      orderBy: { expenseDate: 'desc' },
      take: 200,
    });
  }

  async create(user: AuthenticatedUser, dto: CreateExpenseDto) {
    const expense = await this.prisma.expense.create({
      data: {
        businessId: user.businessId,
        category: dto.category as never,
        amount: dto.amount,
        description: dto.description,
        paidVia: dto.paidVia as never,
        expenseDate: new Date(dto.expenseDate),
        receiptUrl: dto.receiptUrl,
        createdById: user.userId,
      },
    });
    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'CREATE',
      entityType: 'Expense',
      entityId: expense.id,
      after: expense,
    });
    return expense;
  }

  async update(user: AuthenticatedUser, id: string, dto: UpdateExpenseDto) {
    const before = await this.prisma.expense.findFirst({
      where: { id, businessId: user.businessId },
    });
    if (!before) throw new NotFoundException('Expense not found');
    const after = await this.prisma.expense.update({
      where: { id },
      data: {
        ...(dto.amount !== undefined ? { amount: dto.amount } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.paidVia ? { paidVia: dto.paidVia as never } : {}),
        ...(dto.expenseDate ? { expenseDate: new Date(dto.expenseDate) } : {}),
      },
    });
    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'UPDATE',
      entityType: 'Expense',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  async remove(user: AuthenticatedUser, id: string) {
    const before = await this.prisma.expense.findFirst({
      where: { id, businessId: user.businessId },
    });
    if (!before) throw new NotFoundException('Expense not found');
    await this.prisma.expense.delete({ where: { id } });
    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'DELETE',
      entityType: 'Expense',
      entityId: id,
      before,
    });
    return { deleted: true };
  }
}

@Controller('expenses')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.expenses.list(user.businessId, from, to);
  }

  @Get('summary')
  summary(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    return this.expenses.summary(user.businessId, new Date(from), new Date(to));
  }

  @Post()
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT', 'CASHIER')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateExpenseDto) {
    return this.expenses.create(user, dto);
  }

  @Patch(':id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  update(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpdateExpenseDto) {
    return this.expenses.update(user, id, dto);
  }

  @Patch(':id/delete')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.expenses.remove(user, id);
  }
}

@Module({
  controllers: [ExpensesController],
  providers: [ExpensesService],
  exports: [ExpensesService],
})
export class ExpensesModule {}
