import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { IsEnum, IsNumber, IsOptional, IsString } from 'class-validator';
import { ProductsService } from './products.service';
import { CreateProductDto, UpdateProductDto } from './dto/product.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';

class AdjustStockDto {
  @IsNumber()
  quantity: number;

  @IsEnum(['ADJUSTMENT', 'WASTAGE'])
  reason: 'ADJUSTMENT' | 'WASTAGE';

  @IsOptional()
  @IsString()
  note?: string;
}

@Controller('products')
@UseGuards(JwtAuthGuard, BusinessContextGuard, RolesGuard)
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('search') search?: string,
    @Query('lowStock') lowStock?: string,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
  ) {
    return this.products.list(user.businessId, {
      search,
      lowStock: lowStock === 'true',
      skip: skip ? Number(skip) : undefined,
      take: take ? Number(take) : undefined,
    });
  }

  @Get('valuation')
  valuation(@CurrentUser() user: AuthenticatedUser) {
    return this.products.valuation(user.businessId);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.products.get(user.businessId, id);
  }

  @Get(':id/movements')
  movements(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.products.movements(user.businessId, id);
  }

  @Post()
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateProductDto) {
    return this.products.create(user, dto);
  }

  @Patch(':id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  update(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpdateProductDto) {
    return this.products.update(user, id, dto);
  }

  @Post(':id/adjust-stock')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  adjustStock(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: AdjustStockDto) {
    return this.products.adjustStock(user, id, dto.quantity, dto.reason, dto.note);
  }
}
