import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { Injectable, Module, NotFoundException } from '@nestjs/common';
import { IsOptional, IsString, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import { AuditService } from '../common/audit/audit.service';

export class UpsertSupplierDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsOptional()
  @IsString()
  mobile?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  gstin?: string;
}

@Injectable()
export class SuppliersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(businessId: string) {
    return this.prisma.supplier.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async ledger(businessId: string, id: string) {
    const supplier = await this.prisma.supplier.findFirst({ where: { id, businessId } });
    if (!supplier) throw new NotFoundException('Supplier not found');
    const purchases = await this.prisma.purchase.findMany({
      where: { businessId, supplierId: id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return { supplier, purchases };
  }

  async create(user: AuthenticatedUser, dto: UpsertSupplierDto) {
    const supplier = await this.prisma.supplier.create({
      data: { ...dto, businessId: user.businessId },
    });
    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'CREATE',
      entityType: 'Supplier',
      entityId: supplier.id,
      after: supplier,
    });
    return supplier;
  }

  async update(user: AuthenticatedUser, id: string, dto: UpsertSupplierDto) {
    const before = await this.prisma.supplier.findFirst({
      where: { id, businessId: user.businessId },
    });
    if (!before) throw new NotFoundException('Supplier not found');
    const after = await this.prisma.supplier.update({ where: { id }, data: dto });
    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'UPDATE',
      entityType: 'Supplier',
      entityId: id,
      before,
      after,
    });
    return after;
  }
}

@Controller('suppliers')
@UseGuards(JwtAuthGuard, BusinessContextGuard, RolesGuard)
export class SuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.suppliers.list(user.businessId);
  }

  @Get(':id/ledger')
  ledger(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.suppliers.ledger(user.businessId, id);
  }

  @Post()
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpsertSupplierDto) {
    return this.suppliers.create(user, dto);
  }

  @Patch(':id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  update(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpsertSupplierDto) {
    return this.suppliers.update(user, id, dto);
  }
}

@Module({
  controllers: [SuppliersController],
  providers: [SuppliersService],
  exports: [SuppliersService],
})
export class SuppliersModule {}
