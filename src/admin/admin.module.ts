import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import {
  DEFAULT_FEATURES,
  DEFAULT_REMOTE_CONFIG,
  DEFAULT_SLIDER_CONFIG,
  RemoteConfigModule,
  RemoteConfigService,
} from '../remote-config/remote-config.module';
import { AuthModule } from '../auth/auth.module';
import { FirebaseService } from '../auth/firebase.service';
import { SuperAdminGuard } from './super-admin.guard';

export class UpdateUserStatusDto {
  @IsEnum(['ACTIVE', 'DISABLED'])
  status: string;

  @IsOptional()
  @IsBoolean()
  isSuperAdmin?: boolean;
}

export class AdminSubscriptionDto {
  @IsEnum(['FREE', 'STARTER', 'PRO', 'PREMIUM_AI', 'ENTERPRISE'])
  plan: string;

  @IsEnum(['TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED'])
  status: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  days?: number;
}

export class UpsertCouponDto {
  @IsString()
  code: string;

  @IsEnum(['PERCENT', 'FLAT'])
  discountType: string;

  @IsNumber()
  @Min(0.01)
  discountValue: number;

  @IsOptional()
  @IsString()
  applicablePlan?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxUses?: number;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpsertBannerDto {
  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  subtitle?: string;

  @IsString()
  body: string;

  @IsOptional()
  @IsEnum(['INFO', 'PROMO', 'WARNING'])
  type?: string;

  @IsOptional()
  @IsString()
  placement?: string;

  @IsOptional()
  @IsEnum(['IMAGE', 'GIF', 'WEBP', 'MP4'])
  mediaType?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsString()
  fallbackImageUrl?: string;

  @IsOptional()
  @IsEnum(['CONTAIN', 'COVER'])
  fitMode?: string;

  @IsOptional()
  @IsBoolean()
  showTextOverlay?: boolean;

  @IsOptional()
  @IsEnum(['INTERNAL', 'URL', 'REMOTE_PAGE', 'NONE'])
  clickActionType?: string;

  @IsOptional()
  @IsString()
  ctaLabel?: string;

  @IsOptional()
  @IsString()
  ctaTarget?: string;

  @IsOptional()
  @IsString()
  language?: string;

  @IsOptional()
  @IsEnum(['ALL', 'OWNER', 'STAFF'])
  targetRole?: string;

  @IsOptional()
  @IsInt()
  priority?: number;

  @IsOptional()
  @IsInt()
  displayOrder?: number;

  @IsOptional()
  @IsString()
  aspectRatio?: string;

  @IsOptional()
  @IsEnum(['DRAFT', 'PUBLISHED', 'SCHEDULED', 'PAUSED', 'ARCHIVED'])
  status?: string;

  @IsOptional()
  @IsDateString()
  scheduledFor?: string;

  @IsOptional()
  @IsString()
  campaignId?: string | null;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ReorderBannersDto {
  @IsArray()
  orderedIds: string[];
}

export class UpdateSliderConfigDto {
  @IsOptional()
  @IsBoolean()
  showHomeSlider?: boolean;

  @IsOptional()
  @IsBoolean()
  autoPlay?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1500)
  @Max(20000)
  slideDurationMs?: number;

  @IsOptional()
  @IsEnum(['slide', 'fade', 'zoom'])
  transitionAnimation?: string;

  @IsOptional()
  @IsString()
  aspectRatio?: string;

  @IsOptional()
  @IsInt()
  @Min(80)
  @Max(320)
  heightDp?: number;

  @IsOptional()
  @IsEnum(['CONTAIN', 'COVER'])
  defaultFitMode?: string;

  @IsOptional()
  @IsBoolean()
  manualSwipe?: boolean;
}

export class UpsertAppVersionDto {
  @IsString()
  minVersion: string;

  @IsString()
  latestVersion: string;

  @IsOptional()
  @IsBoolean()
  forceUpdate?: boolean;

  @IsOptional()
  @IsBoolean()
  maintenanceMode?: boolean;

  @IsOptional()
  @IsString()
  releaseNotes?: string;
}

export class UpdateSupportTicketDto {
  @IsOptional()
  @IsEnum(['OPEN', 'IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED'])
  status?: string;

  @IsOptional()
  @IsString()
  assignedStaff?: string;

  @IsOptional()
  @IsString()
  adminReply?: string;

  @IsOptional()
  @IsString()
  internalNotes?: string;
}

export class UpsertFeatureFlagDto {
  @IsString()
  featureId: string;

  @IsString()
  featureName: string;

  @IsString()
  category: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  iconName?: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  betaOnly?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  rolloutPercent?: number;

  @IsOptional()
  @IsString()
  minAppVersion?: string;

  @IsOptional()
  @IsBoolean()
  maintenanceMode?: boolean;

  @IsOptional()
  @IsString()
  announcement?: string;

  @IsOptional()
  @IsString()
  subscriptionRequirement?: string;
}

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly remoteConfig: RemoteConfigService,
    private readonly firebase: FirebaseService,
  ) {}

  async overview() {
    const now = new Date();
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const [
      totalBusinesses,
      activeBusinesses,
      totalUsers,
      activeSubs,
      revenue,
      aiMessagesToday,
      openTickets,
      waMessagesCount,
      salesTotal,
    ] = await Promise.all([
      this.prisma.business.count(),
      this.prisma.business.count({ where: { isActive: true } }),
      this.prisma.user.count({ where: { status: 'ACTIVE' } }),
      this.prisma.subscription.findMany({ where: { status: 'ACTIVE' }, select: { plan: true } }),
      this.prisma.paymentRecord.aggregate({
        where: { status: 'PAID' },
        _sum: { amount: true },
      }),
      this.prisma.aiConversation.count({ where: { createdAt: { gte: dayStart }, role: 'USER' } }),
      this.prisma.supportTicket.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
      this.prisma.whatsappMessage.count(),
      this.prisma.sale.aggregate({ where: { status: { not: 'CANCELLED' } }, _sum: { total: true }, _count: true }),
    ]);

    const byPlan: Record<string, number> = {};
    for (const s of activeSubs) {
      byPlan[s.plan] = (byPlan[s.plan] ?? 0) + 1;
    }

    return {
      totalBusinesses,
      activeBusinesses,
      inactiveBusinesses: totalBusinesses - activeBusinesses,
      totalUsers,
      activeSubscriptions: activeSubs.length,
      subscriptionsByPlan: byPlan,
      revenueCollected: Number(revenue._sum.amount ?? 0),
      aiMessagesToday,
      openTickets,
      whatsappMessages: waMessagesCount,
      totalGmvSales: Number(salesTotal._sum.total ?? 0),
      totalBillsCount: salesTotal._count,
    };
  }

  private normalizePage(page?: string | number, limit?: string | number, maxLimit = 100) {
    const p = Math.max(1, Number(page ?? 1) || 1);
    const l = Math.min(maxLimit, Math.max(1, Number(limit ?? 25) || 25));
    return { page: p, limit: l, skip: (p - 1) * l };
  }

  async listBusinesses(opts: { search?: string; status?: string; page?: string; limit?: string } = {}) {
    const where: Record<string, unknown> = {};
    if (opts.search?.trim()) {
      where.OR = [
        { name: { contains: opts.search.trim(), mode: 'insensitive' } },
        { city: { contains: opts.search.trim(), mode: 'insensitive' } },
        { ownerMobile: { contains: opts.search.trim() } },
      ];
    }
    if (opts.status === 'ACTIVE') where.isActive = true;
    if (opts.status === 'SUSPENDED') where.isActive = false;
    const include = {
      members: { where: { role: 'OWNER' as never }, select: { user: { select: { phone: true, email: true, displayName: true } } } },
      subscriptions: { orderBy: { createdAt: 'desc' as const }, take: 1, select: { plan: true, status: true, endsAt: true } },
    };
    if (!opts.page) {
      return this.prisma.business.findMany({ where: where as never, include, orderBy: { createdAt: 'desc' }, take: 200 });
    }
    const { page, limit, skip } = this.normalizePage(opts.page, opts.limit);
    const [items, total] = await Promise.all([
      this.prisma.business.findMany({ where: where as never, include, orderBy: { createdAt: 'desc' }, skip, take: limit }),
      this.prisma.business.count({ where: where as never }),
    ]);
    return { items, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  setBusinessActive(id: string, isActive: boolean) {
    return this.prisma.business.update({ where: { id }, data: { isActive } });
  }

  async listUsers(opts: { search?: string; status?: string; page?: string; limit?: string } = {}) {
    const where: Record<string, unknown> = {};
    if (opts.search?.trim()) {
      const s = opts.search.trim();
      where.OR = [
        { displayName: { contains: s, mode: 'insensitive' } },
        { email: { contains: s, mode: 'insensitive' } },
        { phone: { contains: s } },
      ];
    }
    if (opts.status === 'ACTIVE' || opts.status === 'DISABLED') where.status = opts.status;
    const select = {
      id: true,
      phone: true,
      email: true,
      displayName: true,
      isSuperAdmin: true,
      status: true,
      createdAt: true,
      memberships: { select: { businessId: true, role: true, isActive: true, business: { select: { name: true } } } },
    };
    if (!opts.page) {
      return this.prisma.user.findMany({ where: where as never, select, orderBy: { createdAt: 'desc' }, take: 200 });
    }
    const { page, limit, skip } = this.normalizePage(opts.page, opts.limit);
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({ where: where as never, select, orderBy: { createdAt: 'desc' }, skip, take: limit }),
      this.prisma.user.count({ where: where as never }),
    ]);
    return { items, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async updateUserStatus(id: string, dto: UpdateUserStatusDto, actorUserId?: string) {
    if (actorUserId && actorUserId === id && (dto.status !== 'ACTIVE' || dto.isSuperAdmin === false)) {
      throw new BadRequestException('Cannot disable or demote your own Super Admin account.');
    }
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('User not found');
    return this.prisma.user.update({
      where: { id },
      data: {
        status: dto.status as never,
        ...(dto.isSuperAdmin !== undefined ? { isSuperAdmin: dto.isSuperAdmin } : {}),
      },
      select: { id: true, email: true, phone: true, displayName: true, isSuperAdmin: true, status: true },
    });
  }

  async listStaff(opts: { search?: string; role?: string; page?: string; limit?: string } = {}) {
    const where: Record<string, unknown> = {};
    if (opts.role?.trim()) where.role = opts.role.trim();
    if (opts.search?.trim()) {
      const s = opts.search.trim();
      where.OR = [
        { user: { displayName: { contains: s, mode: 'insensitive' } } },
        { user: { email: { contains: s, mode: 'insensitive' } } },
        { business: { name: { contains: s, mode: 'insensitive' } } },
      ];
    }
    const include = {
      user: { select: { id: true, email: true, phone: true, displayName: true, status: true } },
      business: { select: { id: true, name: true } },
    };
    if (!opts.page) {
      return this.prisma.businessMember.findMany({ where: where as never, include, orderBy: { createdAt: 'desc' }, take: 300 });
    }
    const { page, limit, skip } = this.normalizePage(opts.page, opts.limit);
    const [items, total] = await Promise.all([
      this.prisma.businessMember.findMany({ where: where as never, include, orderBy: { createdAt: 'desc' }, skip, take: limit }),
      this.prisma.businessMember.count({ where: where as never }),
    ]);
    return { items, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async listSubscriptions(opts: { status?: string; plan?: string; page?: string; limit?: string } = {}) {
    const where: Record<string, unknown> = {};
    if (opts.status?.trim()) where.status = opts.status.trim();
    if (opts.plan?.trim()) where.plan = opts.plan.trim();
    const include = {
      business: { select: { id: true, name: true, city: true, ownerMobile: true } },
      paymentRecords: { orderBy: { createdAt: 'desc' as const }, take: 5 },
    };
    if (!opts.page) {
      return this.prisma.subscription.findMany({ where: where as never, include, orderBy: { updatedAt: 'desc' }, take: 200 });
    }
    const { page, limit, skip } = this.normalizePage(opts.page, opts.limit);
    const [items, total] = await Promise.all([
      this.prisma.subscription.findMany({ where: where as never, include, orderBy: { updatedAt: 'desc' }, skip, take: limit }),
      this.prisma.subscription.count({ where: where as never }),
    ]);
    return { items, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async setBusinessSubscription(businessId: string, dto: AdminSubscriptionDto) {
    const biz = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!biz) throw new NotFoundException('Business not found');

    const now = new Date();
    const endsAt = new Date(now.getTime() + (dto.days ?? 30) * 86_400_000);
    const existing = await this.prisma.subscription.findFirst({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      return this.prisma.subscription.update({
        where: { id: existing.id },
        data: { plan: dto.plan as never, status: dto.status as never, startsAt: now, endsAt },
      });
    }
    return this.prisma.subscription.create({
      data: {
        businessId,
        userId: biz.ownerUserId,
        plan: dto.plan as never,
        status: dto.status as never,
        startsAt: now,
        endsAt,
      },
    });
  }

  listCoupons() {
    return this.prisma.coupon.findMany({ orderBy: { createdAt: 'desc' } });
  }

  upsertCoupon(dto: UpsertCouponDto) {
    const code = dto.code.trim().toUpperCase();
    return this.prisma.coupon.upsert({
      where: { code },
      update: {
        discountType: dto.discountType,
        discountValue: dto.discountValue,
        applicablePlan: dto.applicablePlan,
        maxUses: dto.maxUses ?? 100,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        isActive: dto.isActive ?? true,
      },
      create: {
        code,
        discountType: dto.discountType,
        discountValue: dto.discountValue,
        applicablePlan: dto.applicablePlan,
        maxUses: dto.maxUses ?? 100,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        isActive: dto.isActive ?? true,
      },
    });
  }

  listReferrals() {
    return this.prisma.referralRecord.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  }

  async whatsappOverview() {
    const [configs, recentMessages] = await Promise.all([
      this.prisma.whatsappShopConfig.findMany({
        select: {
          id: true,
          businessId: true,
          phoneNumberId: true,
          displayPhoneNumber: true,
          verifiedName: true,
          connectionStatus: true,
          lastError: true,
          updatedAt: true,
          business: { select: { name: true } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.whatsappMessage.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);
    return { configs, recentMessages };
  }

  async listTickets(opts: { status?: string; search?: string; page?: string; limit?: string } = {}) {
    const where: Record<string, unknown> = {};
    if (opts.status?.trim()) where.status = opts.status.trim();
    if (opts.search?.trim()) {
      const s = opts.search.trim();
      where.OR = [
        { problemDescription: { contains: s, mode: 'insensitive' } },
        { customerName: { contains: s, mode: 'insensitive' } },
        { errorRefId: { contains: s, mode: 'insensitive' } },
        { assignedStaff: { contains: s, mode: 'insensitive' } },
      ];
    }
    const include = {
      business: { select: { id: true, name: true } },
      user: { select: { id: true, email: true, displayName: true } },
    };
    if (!opts.page) {
      return this.prisma.supportTicket.findMany({ where: where as never, include, orderBy: { createdAt: 'desc' }, take: 200 });
    }
    const { page, limit, skip } = this.normalizePage(opts.page, opts.limit);
    const [items, total] = await Promise.all([
      this.prisma.supportTicket.findMany({ where: where as never, include, orderBy: { createdAt: 'desc' }, skip, take: limit }),
      this.prisma.supportTicket.count({ where: where as never }),
    ]);
    return { items, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async updateTicket(id: string, dto: UpdateSupportTicketDto, actorUserId?: string) {
    const updated = await this.prisma.supportTicket.update({
      where: { id },
      data: dto,
    });
    if (actorUserId) {
      await this.prisma.auditLog.create({
        data: {
          userId: actorUserId,
          businessId: updated.businessId,
          action: 'UPDATE',
          entityType: 'SupportTicket',
          entityId: updated.id,
          after: {
            status: updated.status,
            assignedStaff: updated.assignedStaff,
            hasAdminReply: Boolean(updated.adminReply?.trim()),
            hasInternalNotes: Boolean(updated.internalNotes?.trim()),
          },
        },
      });
    }
    return updated;
  }

  async listDiagnostics(opts: { feature?: string; category?: string; appVersion?: string; search?: string; page?: string; limit?: string } = {}) {
    const where: Record<string, unknown> = {};
    if (opts.feature?.trim()) where.feature = opts.feature.trim();
    if (opts.category?.trim()) where.category = opts.category.trim();
    if (opts.appVersion?.trim()) where.appVersion = opts.appVersion.trim();
    if (opts.search?.trim()) {
      const s = opts.search.trim();
      where.OR = [
        { refId: { contains: s, mode: 'insensitive' } },
        { internalMessage: { contains: s, mode: 'insensitive' } },
        { deviceInfo: { contains: s, mode: 'insensitive' } },
      ];
    }
    const { page, limit, skip } = this.normalizePage(opts.page ?? 1, opts.limit ?? 30);
    const [items, total] = await Promise.all([
      this.prisma.errorDiagnostic.findMany({
        where: where as never,
        include: { business: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.errorDiagnostic.count({ where: where as never }),
    ]);
    return { items, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async listBanners() {
    await this.remoteConfig.promoteScheduled();
    return this.prisma.notificationBanner.findMany({
      orderBy: [{ displayOrder: 'asc' }, { priority: 'asc' }, { createdAt: 'desc' }],
    });
  }

  private assertSafeHttpsMedia(url?: string | null, fieldName = 'imageUrl') {
    const clean = (url ?? '').trim();
    if (!clean) return;
    if (!clean.startsWith('https://')) {
      throw new BadRequestException(`${fieldName} must use a valid HTTPS URL.`);
    }
  }

  async createBanner(dto: UpsertBannerDto) {
    this.assertSafeHttpsMedia(dto.imageUrl, 'imageUrl');
    this.assertSafeHttpsMedia(dto.fallbackImageUrl, 'fallbackImageUrl');
    this.remoteConfig.validateDestination(dto.ctaTarget);
    const status = dto.status ?? (dto.scheduledFor ? 'SCHEDULED' : dto.isActive === false ? 'DRAFT' : 'PUBLISHED');
    const isActive = status === 'PUBLISHED' ? (dto.isActive ?? true) : false;
    const res = await this.prisma.notificationBanner.create({
      data: {
        title: dto.title.trim(),
        subtitle: dto.subtitle ?? '',
        body: dto.body,
        type: dto.type ?? 'INFO',
        placement: dto.placement ?? 'HOME_CAROUSEL',
        mediaType: dto.mediaType ?? 'IMAGE',
        imageUrl: dto.imageUrl?.trim() || null,
        fallbackImageUrl: dto.fallbackImageUrl?.trim() || null,
        fitMode: dto.fitMode ?? 'CONTAIN',
        showTextOverlay: dto.showTextOverlay ?? false,
        clickActionType: dto.clickActionType ?? 'INTERNAL',
        ctaLabel: dto.ctaLabel,
        ctaTarget: dto.ctaTarget,
        language: dto.language ?? 'ALL',
        targetRole: dto.targetRole ?? 'ALL',
        priority: dto.priority ?? 10,
        displayOrder: dto.displayOrder ?? 10,
        aspectRatio: dto.aspectRatio ?? '8:3',
        status,
        scheduledFor: dto.scheduledFor ? new Date(dto.scheduledFor) : null,
        campaignId: dto.campaignId || null,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        isActive,
      },
    });
    this.remoteConfig.invalidateCache();
    return res;
  }

  async updateBanner(id: string, dto: UpsertBannerDto) {
    this.assertSafeHttpsMedia(dto.imageUrl, 'imageUrl');
    this.assertSafeHttpsMedia(dto.fallbackImageUrl, 'fallbackImageUrl');
    this.remoteConfig.validateDestination(dto.ctaTarget);
    const existing = await this.prisma.notificationBanner.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Banner not found');
    const status = dto.status ?? (dto.scheduledFor ? 'SCHEDULED' : dto.isActive === false ? 'PAUSED' : 'PUBLISHED');
    const isActive = status === 'PUBLISHED' ? (dto.isActive ?? true) : false;
    const res = await this.prisma.notificationBanner.update({
      where: { id },
      data: {
        title: dto.title.trim(),
        subtitle: dto.subtitle ?? '',
        body: dto.body,
        type: dto.type ?? existing.type,
        placement: dto.placement ?? existing.placement,
        mediaType: dto.mediaType ?? existing.mediaType,
        imageUrl: dto.imageUrl !== undefined ? (dto.imageUrl?.trim() || null) : existing.imageUrl,
        fallbackImageUrl: dto.fallbackImageUrl !== undefined ? (dto.fallbackImageUrl?.trim() || null) : existing.fallbackImageUrl,
        fitMode: dto.fitMode ?? existing.fitMode,
        showTextOverlay: dto.showTextOverlay ?? existing.showTextOverlay,
        clickActionType: dto.clickActionType ?? existing.clickActionType,
        ctaLabel: dto.ctaLabel,
        ctaTarget: dto.ctaTarget,
        language: dto.language ?? existing.language,
        targetRole: dto.targetRole ?? existing.targetRole,
        priority: dto.priority ?? existing.priority,
        displayOrder: dto.displayOrder ?? existing.displayOrder,
        aspectRatio: dto.aspectRatio ?? existing.aspectRatio,
        status,
        scheduledFor: dto.scheduledFor ? new Date(dto.scheduledFor) : null,
        campaignId: dto.campaignId !== undefined ? (dto.campaignId || null) : existing.campaignId,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        isActive,
      },
    });
    this.remoteConfig.invalidateCache();
    return res;
  }

  async deleteBanner(id: string) {
    const res = await this.prisma.notificationBanner.delete({ where: { id } });
    this.remoteConfig.invalidateCache();
    return res;
  }

  async toggleBanner(id: string, isActive: boolean) {
    const res = await this.prisma.notificationBanner.update({
      where: { id },
      data: { isActive, status: isActive ? 'PUBLISHED' : 'PAUSED' },
    });
    this.remoteConfig.invalidateCache();
    return res;
  }

  async publishBanner(id: string) {
    const res = await this.prisma.notificationBanner.update({
      where: { id },
      data: { isActive: true, status: 'PUBLISHED', scheduledFor: null },
    });
    this.remoteConfig.invalidateCache();
    return res;
  }

  async duplicateBanner(id: string) {
    const src = await this.prisma.notificationBanner.findUnique({ where: { id } });
    if (!src) throw new NotFoundException('Banner not found');
    const copy = await this.prisma.notificationBanner.create({
      data: {
        title: `${src.title} (Copy)`,
        subtitle: src.subtitle,
        body: src.body,
        type: src.type,
        placement: src.placement,
        mediaType: src.mediaType,
        imageUrl: src.imageUrl,
        fallbackImageUrl: src.fallbackImageUrl,
        fitMode: src.fitMode,
        showTextOverlay: src.showTextOverlay,
        clickActionType: src.clickActionType,
        ctaLabel: src.ctaLabel,
        ctaTarget: src.ctaTarget,
        language: src.language,
        targetRole: src.targetRole,
        priority: src.priority,
        displayOrder: src.displayOrder + 1,
        aspectRatio: src.aspectRatio,
        status: 'DRAFT',
        isActive: false,
        campaignId: src.campaignId,
      },
    });
    return copy;
  }

  async reorderBanners(orderedIds: string[]) {
    if (!orderedIds.length) return { updated: 0 };
    await this.prisma.$transaction(
      orderedIds.map((id, idx) =>
        this.prisma.notificationBanner.updateMany({
          where: { id },
          data: { displayOrder: idx + 1 },
        }),
      ),
    );
    this.remoteConfig.invalidateCache();
    return { updated: orderedIds.length };
  }

  async getSliderConfig() {
    await this.remoteConfig.ensureSeedDefaults();
    const pub = await this.prisma.remoteConfigRevision.findFirst({ where: { status: 'PUBLISHED' }, orderBy: { version: 'desc' } });
    const cfg = (pub?.configJson as Record<string, unknown> | undefined) ?? DEFAULT_REMOTE_CONFIG;
    return {
      ...DEFAULT_SLIDER_CONFIG,
      ...((cfg.sliderConfig as Record<string, unknown> | undefined) ?? {}),
    };
  }

  async updateSliderConfig(actorId: string, dto: UpdateSliderConfigDto) {
    await this.remoteConfig.ensureSeedDefaults();
    const pub = await this.prisma.remoteConfigRevision.findFirst({ where: { status: 'PUBLISHED' }, orderBy: { version: 'desc' } });
    const maxRow = await this.prisma.remoteConfigRevision.findFirst({ orderBy: { version: 'desc' } });
    const baseCfg = ((pub?.configJson as Record<string, unknown> | undefined) ?? DEFAULT_REMOTE_CONFIG);
    const nextSlider = {
      ...DEFAULT_SLIDER_CONFIG,
      ...((baseCfg.sliderConfig as Record<string, unknown> | undefined) ?? {}),
      ...Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)),
    };
    const nextCfg = { ...baseCfg, sliderConfig: nextSlider };
    const nextVer = (maxRow?.version ?? 0) + 1;
    await this.prisma.$transaction([
      this.prisma.remoteConfigRevision.updateMany({ where: { status: 'PUBLISHED' }, data: { status: 'ARCHIVED' } }),
      this.prisma.remoteConfigRevision.create({
        data: {
          version: nextVer,
          status: 'PUBLISHED',
          note: 'Updated Home Slider settings',
          configJson: nextCfg as never,
          publishedAt: new Date(),
          publishedByUserId: actorId,
        },
      }),
    ]);
    this.remoteConfig.invalidateCache();
    return nextSlider;
  }

  listAppVersions() {
    return this.prisma.appVersionConfig.findMany();
  }

  async upsertAppVersion(platform: string, dto: UpsertAppVersionDto) {
    const key = platform.trim().toUpperCase();
    const res = await this.prisma.appVersionConfig.upsert({
      where: { platform: key },
      update: {
        minVersion: dto.minVersion,
        latestVersion: dto.latestVersion,
        forceUpdate: dto.forceUpdate ?? false,
        maintenanceMode: dto.maintenanceMode ?? false,
        releaseNotes: dto.releaseNotes ?? '',
      },
      create: {
        platform: key,
        minVersion: dto.minVersion,
        latestVersion: dto.latestVersion,
        forceUpdate: dto.forceUpdate ?? false,
        maintenanceMode: dto.maintenanceMode ?? false,
        releaseNotes: dto.releaseNotes ?? '',
      },
    });
    this.remoteConfig.invalidateCache();
    return res;
  }

  async listFeatures() {
    const existing = await this.prisma.featureFlag.findMany({ orderBy: [{ sortOrder: 'asc' }, { category: 'asc' }] });
    if (existing.length === 0) {
      await this.seedDefaultFeatures();
      return this.prisma.featureFlag.findMany({ orderBy: [{ sortOrder: 'asc' }, { category: 'asc' }] });
    }
    return existing;
  }

  async seedDefaultFeatures() {
    for (const f of DEFAULT_FEATURES) {
      await this.prisma.featureFlag.upsert({
        where: { featureId: f.featureId },
        update: {},
        create: { ...f, enabled: true, status: 'AVAILABLE' },
      });
    }
    return { seeded: DEFAULT_FEATURES.length };
  }

  async upsertFeature(dto: UpsertFeatureFlagDto) {
    const res = await this.prisma.featureFlag.upsert({
      where: { featureId: dto.featureId },
      update: {
        featureName: dto.featureName,
        category: dto.category,
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.iconName !== undefined ? { iconName: dto.iconName } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        status: dto.status ?? 'AVAILABLE',
        enabled: dto.enabled ?? true,
        ...(dto.betaOnly !== undefined ? { betaOnly: dto.betaOnly } : {}),
        ...(dto.rolloutPercent !== undefined ? { rolloutPercent: dto.rolloutPercent } : {}),
        ...(dto.minAppVersion !== undefined ? { minAppVersion: dto.minAppVersion } : {}),
        ...(dto.maintenanceMode !== undefined ? { maintenanceMode: dto.maintenanceMode } : {}),
        ...(dto.announcement !== undefined ? { announcement: dto.announcement } : {}),
        subscriptionRequirement: dto.subscriptionRequirement ?? 'FREE',
      },
      create: {
        featureId: dto.featureId,
        featureName: dto.featureName,
        category: dto.category,
        description: dto.description ?? '',
        iconName: dto.iconName ?? 'extension',
        sortOrder: dto.sortOrder ?? 100,
        status: dto.status ?? 'AVAILABLE',
        enabled: dto.enabled ?? true,
        betaOnly: dto.betaOnly ?? false,
        rolloutPercent: dto.rolloutPercent ?? 100,
        minAppVersion: dto.minAppVersion ?? '8.0.0',
        maintenanceMode: dto.maintenanceMode ?? false,
        announcement: dto.announcement ?? '',
        subscriptionRequirement: dto.subscriptionRequirement ?? 'FREE',
      },
    });
    this.remoteConfig.invalidateCache();
    return res;
  }

  async systemHealth() {
    await this.prisma.$queryRaw`SELECT 1`;
    const diagnostics = await this.prisma.errorDiagnostic.findMany({
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return {
      status: 'HEALTHY',
      database: 'CONNECTED',
      timestamp: new Date().toISOString(),
      integrations: {
        googleOAuth: Boolean(this.config.get('GOOGLE_CLIENT_ID')),
        firebasePush: this.firebase.hasAdminCredential,
        razorpay: Boolean(this.config.get('RAZORPAY_KEY_ID') && this.config.get('RAZORPAY_KEY_SECRET')),
        s3Storage: Boolean(this.config.get('S3_BUCKET')),
        whatsappWebhook: Boolean(this.config.get('WHATSAPP_APP_SECRET') && this.config.get('WHATSAPP_WEBHOOK_VERIFY_TOKEN')),
        geminiAi: Boolean(this.config.get('GEMINI_API_KEY')),
      },
      recentDiagnostics: diagnostics,
    };
  }

  async aiUsage(days: number) {
    const now = new Date();
    const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1);
    const byDay = await this.prisma.aiConversation.groupBy({
      by: ['role'],
      where: { createdAt: { gte: since } },
      _count: true,
    });
    const topBusinesses = await this.prisma.aiConversation.groupBy({
      by: ['businessId'],
      where: { createdAt: { gte: since }, role: 'USER' },
      _count: true,
      orderBy: { _count: { businessId: 'desc' } },
      take: 10,
    });
    return { since, byDay, topBusinesses };
  }

  async auditLogs(opts: { take?: number; action?: string; entityType?: string; userId?: string; search?: string; page?: string; limit?: string } = {}) {
    const where: Record<string, unknown> = {};
    if (opts.action?.trim()) where.action = opts.action.trim().toUpperCase();
    if (opts.entityType?.trim()) where.entityType = { contains: opts.entityType.trim(), mode: 'insensitive' };
    if (opts.userId?.trim()) where.userId = opts.userId.trim();
    if (opts.search?.trim()) {
      const s = opts.search.trim();
      where.OR = [
        { entityType: { contains: s, mode: 'insensitive' } },
        { entityId: { contains: s, mode: 'insensitive' } },
        { user: { email: { contains: s, mode: 'insensitive' } } },
      ];
    }
    const include = { user: { select: { id: true, email: true, displayName: true } } };
    if (!opts.page) {
      return this.prisma.auditLog.findMany({
        where: where as never,
        include,
        orderBy: { createdAt: 'desc' },
        take: Math.min(500, Math.max(1, opts.take ?? 100)),
      });
    }
    const { page, limit, skip } = this.normalizePage(opts.page, opts.limit);
    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({ where: where as never, include, orderBy: { createdAt: 'desc' }, skip, take: limit }),
      this.prisma.auditLog.count({ where: where as never }),
    ]);
    return { items, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }
}

@Controller('admin')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('overview')
  overview() {
    return this.admin.overview();
  }

  @Get('businesses')
  businesses(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.admin.listBusinesses({ search, status, page, limit });
  }

  @Patch('businesses/:id/status')
  setBusinessStatus(@Param('id') id: string, @Query('active') active: string) {
    return this.admin.setBusinessActive(id, active === 'true');
  }

  @Get('users')
  users(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.admin.listUsers({ search, status, page, limit });
  }

  @Patch('users/:id/status')
  updateUser(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpdateUserStatusDto) {
    return this.admin.updateUserStatus(id, dto, actor.userId);
  }

  @Get('staff')
  staff(
    @Query('search') search?: string,
    @Query('role') role?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.admin.listStaff({ search, role, page, limit });
  }

  @Get('subscriptions')
  subscriptions(
    @Query('status') status?: string,
    @Query('plan') plan?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.admin.listSubscriptions({ status, plan, page, limit });
  }

  @Put('subscriptions/:businessId')
  setSubscription(@Param('businessId') businessId: string, @Body() dto: AdminSubscriptionDto) {
    return this.admin.setBusinessSubscription(businessId, dto);
  }

  @Get('coupons')
  coupons() {
    return this.admin.listCoupons();
  }

  @Post('coupons')
  upsertCoupon(@Body() dto: UpsertCouponDto) {
    return this.admin.upsertCoupon(dto);
  }

  @Get('referrals')
  referrals() {
    return this.admin.listReferrals();
  }

  @Get('whatsapp')
  whatsapp() {
    return this.admin.whatsappOverview();
  }

  @Get('support/tickets')
  tickets(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.admin.listTickets({ status, search, page, limit });
  }

  @Patch('support/tickets/:id')
  updateTicket(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateSupportTicketDto,
  ) {
    return this.admin.updateTicket(id, dto, actor.userId);
  }

  @Get('diagnostics')
  diagnostics(
    @Query('feature') feature?: string,
    @Query('category') category?: string,
    @Query('appVersion') appVersion?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.admin.listDiagnostics({ feature, category, appVersion, search, page, limit });
  }

  @Get('banners')
  banners() {
    return this.admin.listBanners();
  }

  @Get('banners/slider-config')
  sliderConfig() {
    return this.admin.getSliderConfig();
  }

  @Put('banners/slider-config')
  updateSliderConfig(@CurrentUser() actor: AuthenticatedUser, @Body() dto: UpdateSliderConfigDto) {
    return this.admin.updateSliderConfig(actor.userId, dto);
  }

  @Post('banners/reorder')
  reorderBanners(@Body() dto: ReorderBannersDto) {
    return this.admin.reorderBanners(dto.orderedIds ?? []);
  }

  @Post('banners')
  createBanner(@Body() dto: UpsertBannerDto) {
    return this.admin.createBanner(dto);
  }

  @Put('banners/:id')
  updateBanner(@Param('id') id: string, @Body() dto: UpsertBannerDto) {
    return this.admin.updateBanner(id, dto);
  }

  @Post('banners/:id/publish')
  publishBanner(@Param('id') id: string) {
    return this.admin.publishBanner(id);
  }

  @Post('banners/:id/duplicate')
  duplicateBanner(@Param('id') id: string) {
    return this.admin.duplicateBanner(id);
  }

  @Delete('banners/:id')
  deleteBanner(@Param('id') id: string) {
    return this.admin.deleteBanner(id);
  }

  @Patch('banners/:id/status')
  toggleBanner(@Param('id') id: string, @Query('active') active: string) {
    return this.admin.toggleBanner(id, active === 'true');
  }

  @Get('app-versions')
  versions() {
    return this.admin.listAppVersions();
  }

  @Put('app-versions/:platform')
  upsertVersion(@Param('platform') platform: string, @Body() dto: UpsertAppVersionDto) {
    return this.admin.upsertAppVersion(platform, dto);
  }

  @Get('features')
  features() {
    return this.admin.listFeatures();
  }

  @Post('features/seed-defaults')
  seedFeatures() {
    return this.admin.seedDefaultFeatures();
  }

  @Post('features')
  upsertFeature(@Body() dto: UpsertFeatureFlagDto) {
    return this.admin.upsertFeature(dto);
  }

  @Get('system-health')
  systemHealth() {
    return this.admin.systemHealth();
  }

  @Get('ai-usage')
  aiUsage(@Query('days') days?: string) {
    return this.admin.aiUsage(Number(days ?? 7));
  }

  @Get('audit-logs')
  auditLogs(
    @Query('take') take?: string,
    @Query('action') action?: string,
    @Query('entityType') entityType?: string,
    @Query('userId') userId?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.admin.auditLogs({
      take: take ? Number(take) : undefined,
      action,
      entityType,
      userId,
      search,
      page,
      limit,
    });
  }
}

@Module({
  imports: [RemoteConfigModule, AuthModule],
  controllers: [AdminController],
  providers: [AdminService, SuperAdminGuard],
  exports: [AdminService],
})
export class AdminModule {}
