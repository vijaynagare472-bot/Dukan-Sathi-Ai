import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { IsEnum, IsNumber, Min } from 'class-validator';
import { SalesService } from './sales.service';
import { CreateSaleDto } from './dto/create-sale.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';

class PaymentDto {
  @IsNumber()
  @Min(0.01)
  amount: number;

  @IsEnum(['CASH', 'UPI', 'CARD'])
  method: string;
}

@Controller('sales')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('customerId') customerId?: string,
  ) {
    return this.sales.list(user.businessId, from, to, customerId);
  }

  @Get('daily-report')
  dailyReport(@CurrentUser() user: AuthenticatedUser, @Query('date') date: string) {
    return this.sales.dailyReport(user.businessId, date);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.sales.get(user.businessId, id);
  }

  @Post()
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateSaleDto) {
    return this.sales.create(user, dto);
  }

  @Post(':id/payments')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  addPayment(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: PaymentDto) {
    return this.sales.addPayment(user, id, dto.amount, dto.method as 'CASH' | 'UPI' | 'CARD');
  }

  @Post(':id/cancel')
  @Roles('OWNER', 'MANAGER')
  cancel(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.sales.cancel(user, id);
  }
}
