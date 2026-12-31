import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { IsEnum, IsObject, IsOptional, IsString, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import { AuditService } from '../common/audit/audit.service';

export class UpdateBusinessProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  name?: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  middleName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @IsString()
  ownerMobile?: string;

  @IsOptional()
  @IsString()
  stateName?: string;

  @IsOptional()
  @IsString()
  districtName?: string;

  @IsOptional()
  @IsString()
  villageName?: string;

  @IsOptional()
  @IsString()
  geoLocationId?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  pinCode?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  gstin?: string;

  @IsOptional()
  @IsString()
  upiId?: string;

  @IsOptional()
  @IsString()
  businessType?: string;

  @IsOptional()
  @IsString()
  language?: string;

  @IsOptional()
  @IsObject()
  billLook?: Record<string, unknown>;
}

export class AddMemberDto {
  @IsString()
  identifier: string; // email or phone of registered user

  @IsEnum(['MANAGER', 'ACCOUNTANT', 'CASHIER', 'STAFF'])
  role: string;
}

export class UpdateMemberRoleDto {
  @IsEnum(['MANAGER', 'ACCOUNTANT', 'CASHIER', 'STAFF'])
  role: string;
}

@Injectable()
export class BusinessesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listForUser(userId: string) {
    return this.prisma.business.findMany({
      where: { isActive: true, members: { some: { userId, isActive: true } } },
      include: {
        settings: true,
        members: { where: { userId } },
      },
    });
  }

  async getProfile(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      include: { settings: true },
    });
    if (!business) throw new NotFoundException('Business not found');
    return business;
  }

  async updateProfile(actor: AuthenticatedUser, dto: UpdateBusinessProfileDto) {
    const { language, billLook, ...bizFields } = dto;
    const updated = await this.prisma.$transaction(async (tx) => {
      let resolvedGeoId = dto.geoLocationId?.trim() || undefined;
      if (!resolvedGeoId && dto.city?.trim()) {
        const cleanCity = dto.city.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        const geo = await tx.geoLocation.findFirst({
          where: {
            level: 'CITY',
            isActive: true,
            OR: [
              { normalizedKey: { endsWith: `:${cleanCity}` } },
              { city: { equals: dto.city.trim(), mode: 'insensitive' } },
            ],
          },
        });
        if (geo) resolvedGeoId = geo.id;
      }
      const biz = await tx.business.update({
        where: { id: actor.businessId },
        data: {
          ...bizFields,
          ...(resolvedGeoId !== undefined ? { geoLocationId: resolvedGeoId } : {}),
          ...(dto.gstin !== undefined ? { gstin: dto.gstin.trim().toUpperCase() } : {}),
        },
      });
      if (language !== undefined || billLook !== undefined) {
        await tx.businessSetting.upsert({
          where: { businessId: actor.businessId },
          update: {
            ...(language !== undefined ? { language: language.trim().toLowerCase() } : {}),
            ...(billLook !== undefined ? { billLook: billLook as never } : {}),
          },
          create: {
            businessId: actor.businessId,
            language: (language ?? 'hi').trim().toLowerCase(),
            ...(billLook !== undefined ? { billLook: billLook as never } : {}),
          },
        });
      }
      return biz;
    });

    await this.audit.log({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'UPDATE',
      entityType: 'Business',
      entityId: actor.businessId,
      after: dto,
    });
    return updated;
  }

  listMembers(businessId: string) {
    return this.prisma.businessMember.findMany({
      where: { businessId, isActive: true },
      include: {
        user: { select: { id: true, email: true, phone: true, displayName: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async addMember(actor: AuthenticatedUser, dto: AddMemberDto) {
    const id = dto.identifier.trim();
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ email: id.toLowerCase() }, { phone: id }] },
    });
    if (!user) {
      throw new NotFoundException('User with that email or phone must sign in first before being added.');
    }

    const member = await this.prisma.businessMember.upsert({
      where: { businessId_userId: { businessId: actor.businessId, userId: user.id } },
      update: { role: dto.role as never, isActive: true },
      create: { businessId: actor.businessId, userId: user.id, role: dto.role as never },
      include: { user: { select: { id: true, email: true, phone: true, displayName: true } } },
    });
    await this.audit.log({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'CREATE',
      entityType: 'BusinessMember',
      entityId: member.id,
      after: { memberUserId: user.id, role: dto.role },
    });
    return member;
  }

  async updateMemberRole(actor: AuthenticatedUser, memberId: string, role: string) {
    const member = await this.prisma.businessMember.findFirst({
      where: { id: memberId, businessId: actor.businessId },
    });
    if (!member) throw new NotFoundException('Member not found');
    if (member.role === 'OWNER') throw new ForbiddenException('Cannot downgrade shop owner role');
    return this.prisma.businessMember.update({
      where: { id: memberId },
      data: { role: role as never },
    });
  }

  async removeMember(actor: AuthenticatedUser, memberId: string) {
    const member = await this.prisma.businessMember.findFirst({
      where: { id: memberId, businessId: actor.businessId },
    });
    if (!member) throw new NotFoundException('Member not found');
    if (member.role === 'OWNER') throw new BadRequestException('Cannot remove shop owner');
    await this.prisma.businessMember.update({ where: { id: memberId }, data: { isActive: false } });
    return { removed: true };
  }

  async dashboard(businessId: string) {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [todaySales, monthSales, monthExpenses, pendingDues, lowStock, monthPurchasesDue] =
      await Promise.all([
        this.prisma.sale.aggregate({
          where: { businessId, status: { not: 'CANCELLED' }, createdAt: { gte: startOfToday } },
          _sum: { total: true, costTotal: true, paidAmount: true },
          _count: true,
        }),
        this.prisma.sale.aggregate({
          where: { businessId, status: { not: 'CANCELLED' }, createdAt: { gte: startOfMonth } },
          _sum: { total: true, costTotal: true },
        }),
        this.prisma.expense.aggregate({
          where: { businessId, deletedAt: null, expenseDate: { gte: startOfMonth } },
          _sum: { amount: true },
        }),
        this.prisma.sale.aggregate({
          where: { businessId, status: { in: ['PENDING_PAYMENT', 'PARTIALLY_PAID'] } },
          _sum: { dueAmount: true },
        }),
        this.prisma.product.findMany({
          where: { businessId, isActive: true, deletedAt: null, trackInventory: true },
          select: { id: true, name: true, stockQty: true, minStockLevel: true },
        }),
        this.prisma.purchase.aggregate({
          where: { businessId, status: { in: ['PENDING_PAYMENT', 'PARTIALLY_PAID'] } },
          _sum: { dueAmount: true },
        }),
      ]);

    const lowStockProducts = lowStock
      .filter(
        (p) =>
          Number(p.stockQty) <= 0 ||
          (Number(p.minStockLevel) > 0 && Number(p.stockQty) <= Number(p.minStockLevel)),
      )
      .slice(0, 20);

    const todaySalesTotal = Number(todaySales._sum.total ?? 0);
    const todayCost = Number(todaySales._sum.costTotal ?? 0);
    const monthSalesTotal = Number(monthSales._sum.total ?? 0);
    const monthCost = Number(monthSales._sum.costTotal ?? 0);
    const monthExpenseTotal = Number(monthExpenses._sum.amount ?? 0);

    return {
      today: {
        sales: todaySalesTotal,
        orders: todaySales._count,
        grossProfit: todaySalesTotal - todayCost,
        cashCollection: Number(todaySales._sum.paidAmount ?? 0),
      },
      month: {
        sales: monthSalesTotal,
        grossProfit: monthSalesTotal - monthCost,
        expenses: monthExpenseTotal,
        netOperatingProfit: monthSalesTotal - monthCost - monthExpenseTotal,
      },
      pending: {
        customerDues: Number(pendingDues._sum.dueAmount ?? 0),
        supplierDues: Number(monthPurchasesDue._sum.dueAmount ?? 0),
      },
      lowStockProducts,
    };
  }
}

@Controller('businesses')
@UseGuards(JwtAuthGuard)
export class BusinessesController {
  constructor(private readonly businesses: BusinessesService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.businesses.listForUser(user.userId);
  }

  @Get('dashboard')
  @UseGuards(BusinessContextGuard, RolesGuard)
  dashboard(@CurrentUser() user: AuthenticatedUser) {
    return this.businesses.dashboard(user.businessId);
  }

  @Get('profile')
  @UseGuards(BusinessContextGuard, RolesGuard)
  profile(@CurrentUser() user: AuthenticatedUser) {
    return this.businesses.getProfile(user.businessId);
  }

  @Put('profile')
  @UseGuards(BusinessContextGuard, RolesGuard)
  @Roles('OWNER', 'MANAGER')
  updateProfile(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateBusinessProfileDto) {
    return this.businesses.updateProfile(user, dto);
  }

  @Patch('profile')
  @UseGuards(BusinessContextGuard, RolesGuard)
  @Roles('OWNER', 'MANAGER')
  patchProfile(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateBusinessProfileDto) {
    return this.businesses.updateProfile(user, dto);
  }

  @Get('members')
  @UseGuards(BusinessContextGuard, RolesGuard)
  @Roles('OWNER', 'MANAGER')
  listMembers(@CurrentUser() user: AuthenticatedUser) {
    return this.businesses.listMembers(user.businessId);
  }

  @Post('members')
  @UseGuards(BusinessContextGuard, RolesGuard)
  @Roles('OWNER')
  addMember(@CurrentUser() user: AuthenticatedUser, @Body() dto: AddMemberDto) {
    return this.businesses.addMember(user, dto);
  }

  @Patch('members/:id/role')
  @UseGuards(BusinessContextGuard, RolesGuard)
  @Roles('OWNER')
  updateMemberRole(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.businesses.updateMemberRole(user, id, dto.role);
  }

  @Delete('members/:id')
  @UseGuards(BusinessContextGuard, RolesGuard)
  @Roles('OWNER')
  removeMember(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.businesses.removeMember(user, id);
  }
}

@Module({
  controllers: [BusinessesController],
  providers: [BusinessesService],
  exports: [BusinessesService],
})
export class BusinessesModule {}
