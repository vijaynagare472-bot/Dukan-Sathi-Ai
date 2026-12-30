import {
  BadRequestException,
  Body,
  ConflictException,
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
  Query,
  Req,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { ConfigService } from '@nestjs/config';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
} from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import {
  DEFAULT_REMOTE_CONFIG,
  DISALLOWED_AD_SCREENS,
  RemoteConfigModule,
  RemoteConfigService,
} from '../remote-config/remote-config.module';
import { MediaModule, S3Signer } from '../media/media.module';
import { NotificationsModule, PushNotificationsService } from '../notifications/notifications.module';
import { SuperAdminGuard } from './super-admin.guard';

export const SYSTEM_ADMIN_ROLES = [
  { code: 'SUPER_ADMIN', name: 'Super Admin', permissions: ['*'], description: 'Full platform & security control' },
  { code: 'ADMIN', name: 'Platform Admin', permissions: ['analytics:read', 'users:read', 'users:write', 'shops:read', 'shops:write', 'staff:write', 'features:write', 'banners:write', 'ads:write', 'cms:write', 'notifications:publish', 'support:write', 'whatsapp:read', 'backups:read'], description: 'Day-to-day operations & content management' },
  { code: 'OPERATIONS_ADMIN', name: 'Operations Admin', permissions: ['analytics:read', 'users:read', 'users:write', 'shops:read', 'shops:write', 'staff:write', 'support:write'], description: 'Shop, staff & user operations' },
  { code: 'CONTENT_MANAGER', name: 'Content Manager', permissions: ['analytics:read', 'cms:write', 'banners:write', 'ui_builder:write', 'pages:write', 'media:write'], description: 'CMS articles, banners & screen UI drafts' },
  { code: 'AD_MANAGER', name: 'Advertisement Manager', permissions: ['ads:write', 'banners:write', 'media:write', 'analytics:read'], description: 'Ad campaigns, placements & CTR reporting' },
  { code: 'MARKETING_MANAGER', name: 'Marketing Manager', permissions: ['notifications:publish', 'banners:write', 'ads:write', 'analytics:read'], description: 'Offers, coupons & push/in-app campaigns' },
  { code: 'FINANCE_MANAGER', name: 'Finance Manager', permissions: ['finance:write', 'analytics:read', 'export:read'], description: 'Subscription plans, coupons & payment logs' },
  { code: 'SUPPORT_MANAGER', name: 'Support Manager', permissions: ['analytics:read', 'support:write', 'users:read', 'shops:read'], description: 'Tickets & diagnostics triage' },
  { code: 'TECHNICAL_MANAGER', name: 'Technical Manager', permissions: ['analytics:read', 'features:write', 'releases:write', 'security:read', 'backups:read'], description: 'App versions, flags & system health' },
  { code: 'AUCTION_MANAGER', name: 'Auction Manager', permissions: ['analytics:read', 'marketplace:read', 'auctions:write', 'ads:write'], description: 'City auctions, slots, bidding rules & winner confirmation' },
  { code: 'PAYMENT_MANAGER', name: 'Payment Manager', permissions: ['analytics:read', 'marketplace:read', 'finance:write', 'ad_payments:write', 'ad_refunds:approve', 'export:read'], description: 'Razorpay/UPI gateway settings, payment verification & refund approvals' },
  { code: 'AD_MODERATOR', name: 'Advertisement Moderator', permissions: ['analytics:read', 'marketplace:read', 'ads:moderate', 'ads:write', 'media:write'], description: 'Review, edit, approve, reject & moderate marketplace ads' },
  { code: 'NOTIFICATION_MANAGER', name: 'Notification Manager', permissions: ['analytics:read', 'marketplace:read', 'notifications:publish', 'notifications:approve'], description: 'Manage localized EN/HI/MR notification rules & dispatches' },
  { code: 'ANALYST', name: 'Analyst', permissions: ['analytics:read', 'export:read'], description: 'Read-only metrics & CSV exports' },
  { code: 'READ_ONLY', name: 'Read-Only Admin', permissions: ['analytics:read'], description: 'View-only executive dashboard access' },
] as const;

export const ALL_GRANULAR_PERMISSIONS = [
  'analytics:read',
  'marketplace:read',
  'auctions:write',
  'ad_payments:write',
  'ad_refunds:approve',
  'ads:moderate',
  'ui_builder:write',
  'ui_builder:publish',
  'pages:write',
  'pages:publish',
  'ads:write',
  'banners:write',
  'themes:publish',
  'features:write',
  'navigation:write',
  'users:read',
  'users:write',
  'shops:read',
  'shops:write',
  'staff:write',
  'rbac:write',
  'finance:write',
  'notifications:publish',
  'notifications:approve',
  'cms:write',
  'whatsapp:read',
  'media:write',
  'releases:write',
  'support:write',
  'security:read',
  'backups:read',
  'backups:execute',
  'export:read',
] as const;

const REDACT_KEYS = new Set([
  'passwordHash',
  'password',
  'accessToken',
  'refreshToken',
  'accessTokenEnc',
  'privateKey',
  'secret',
  'jwtSecret',
]);

export function redactSensitive(val: unknown): unknown {
  if (!val || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(redactSensitive);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    out[k] = REDACT_KEYS.has(k) ? '[REDACTED]' : redactSensitive(v);
  }
  return out;
}

export class SaveRemoteDraftDto {
  @IsObject()
  configJson: Record<string, unknown>;

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsString()
  minAppVersion?: string;

  @IsOptional()
  @IsBoolean()
  publishNow?: boolean;

  @IsOptional()
  @IsDateString()
  scheduledFor?: string;
}

export class UpsertPageDto {
  @IsString()
  @MinLength(2)
  slug: string;

  @IsString()
  @MinLength(1)
  title: string;

  @IsOptional()
  @IsString()
  subtitle?: string;

  @IsOptional()
  @IsString()
  pageType?: string;

  @IsOptional()
  @IsString()
  language?: string;

  @IsOptional()
  @IsString()
  iconName?: string;

  @IsOptional()
  @IsBoolean()
  showInQuickActions?: boolean;

  @IsOptional()
  @IsBoolean()
  showInMore?: boolean;

  @IsArray()
  sectionsJson: unknown[];

  @IsOptional()
  @IsObject()
  themeJson?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  visibilityRulesJson?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  publishNow?: boolean;

  @IsOptional()
  @IsDateString()
  scheduledFor?: string;
}

export class UpsertAdCampaignDto {
  @IsOptional()
  @IsString()
  campaignId?: string | null;

  @IsOptional()
  @IsEnum(['INTERNAL', 'THIRD_PARTY'])
  sourceType?: string;

  @IsOptional()
  @IsEnum(['IMAGE', 'GIF', 'WEBP', 'MP4', 'NATIVE_CARD', 'HORIZONTAL_BANNER', 'COMPACT_CARD', 'FULL_WIDTH'])
  format?: string;

  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  ctaLabel?: string;

  @IsOptional()
  @IsEnum(['IMAGE', 'GIF', 'WEBP', 'VIDEO', 'NATIVE'])
  creativeType?: string;

  @IsOptional()
  @IsString()
  creativeUrl?: string;

  @IsOptional()
  @IsString()
  fallbackImageUrl?: string;

  @IsOptional()
  @IsEnum(['INTERNAL', 'URL', 'REMOTE_PAGE'])
  destinationType?: string;

  @IsOptional()
  @IsString()
  destinationTarget?: string;

  @IsOptional()
  @IsArray()
  targetScreensJson?: string[];

  @IsOptional()
  @IsArray()
  targetPlansJson?: string[];

  @IsOptional()
  @IsArray()
  targetCategoriesJson?: string[];

  @IsOptional()
  @IsArray()
  targetCitiesJson?: string[];

  @IsOptional()
  @IsInt()
  priority?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  frequencyCap?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  perUserLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  cooldownSeconds?: number;

  @IsOptional()
  @IsBoolean()
  repeatAfterScroll?: boolean;

  @IsOptional()
  @IsBoolean()
  dismissible?: boolean;

  @IsOptional()
  @IsBoolean()
  rememberDismissed?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxTotalImpressions?: number | null;

  @IsOptional()
  @IsEnum(['A', 'B'])
  abVariant?: string;

  @IsOptional()
  @IsEnum(['DRAFT', 'ACTIVE', 'PAUSED', 'SCHEDULED', 'ARCHIVED'])
  status?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;
}

export class UpsertAdPlacementDto {
  @IsString()
  slotKey: string;

  @IsString()
  screenKey: string;

  @IsOptional()
  @IsEnum(['TOP', 'INLINE', 'BOTTOM'])
  position?: string;

  @IsOptional()
  @IsInt()
  displayOrder?: number;

  @IsOptional()
  @IsInt()
  widthDp?: number;

  @IsOptional()
  @IsInt()
  heightDp?: number;

  @IsOptional()
  @IsInt()
  frequencySeconds?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxImpressions?: number | null;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsArray()
  targetSegmentsJson?: string[];

  @IsOptional()
  @IsString()
  backgroundHex?: string;

  @IsOptional()
  @IsString()
  borderHex?: string;

  @IsOptional()
  @IsInt()
  borderRadius?: number;

  @IsOptional()
  @IsString()
  campaignId?: string | null;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class UpsertMarketingCampaignDto {
  @IsString()
  @MinLength(2)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(['DRAFT', 'ACTIVE', 'PAUSED', 'SCHEDULED', 'ARCHIVED'])
  status?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsArray()
  targetPlansJson?: string[];

  @IsOptional()
  @IsArray()
  targetLanguagesJson?: string[];

  @IsOptional()
  @IsBoolean()
  abTestingEnabled?: boolean;
}

export class MasterAdSwitchDto {
  @IsBoolean()
  enabled: boolean;
}

export class UpsertDynamicIconDto {
  @IsOptional()
  @IsString()
  assetId?: string | null;

  @IsOptional()
  @IsString()
  mediaUrl?: string;

  @IsOptional()
  @IsEnum(['DEFAULT', 'PNG', 'WEBP', 'GIF'])
  mediaType?: string;

  @IsOptional()
  @IsInt()
  @Min(16)
  @Max(96)
  widthDp?: number;

  @IsOptional()
  @IsInt()
  @Min(16)
  @Max(96)
  heightDp?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.25)
  @Max(3.0)
  animationSpeed?: number;

  @IsOptional()
  @IsEnum(['CONTAIN', 'COVER', 'CIRCLE'])
  displayMode?: string;

  @IsOptional()
  @IsBoolean()
  animationEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  sizeBytes?: number;

  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateDynamicIconDto {
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{2,60}$/, { message: 'iconKey must be lowercase alphanumeric/underscore (3-61 chars).' })
  iconKey: string;

  @IsString()
  @MinLength(2)
  label: string;

  @IsEnum(['BOTTOM_NAV', 'QUICK_ACTION', 'HEADER', 'MORE_MODULE'])
  groupName: string;

  @IsOptional()
  @IsString()
  defaultIconName?: string;

  @IsOptional()
  @IsInt()
  @Min(20)
  @Max(96)
  widthDp?: number;

  @IsOptional()
  @IsInt()
  @Min(20)
  @Max(96)
  heightDp?: number;

  @IsOptional()
  @IsEnum(['CONTAIN', 'COVER', 'CIRCLE'])
  displayMode?: string;
}

export class ToggleGlobalIconAnimDto {
  @IsBoolean()
  enabled: boolean;
}

export class UpsertThemeDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsEnum(['LIGHT', 'DARK', 'SYSTEM'])
  mode?: string;

  @IsObject()
  tokensJson: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  publishNow?: boolean;

  @IsOptional()
  @IsDateString()
  scheduledFor?: string;
}

export class UpsertCmsDto {
  @IsString()
  slug: string;

  @IsEnum(['LEGAL', 'HELP', 'FAQ', 'TUTORIAL', 'ONBOARDING', 'PROMO'])
  category: string;

  @IsEnum(['en', 'hi', 'mr'])
  language: string;

  @IsString()
  title: string;

  @IsString()
  bodyMarkdown: string;

  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}

export class UpsertAdminNotificationDto {
  @IsString()
  title: string;

  @IsString()
  body: string;

  @IsOptional()
  @IsEnum(['IN_APP', 'PUSH', 'ANNOUNCEMENT'])
  channel?: string;

  @IsOptional()
  @IsEnum(['NORMAL', 'HIGH', 'URGENT'])
  priority?: string;

  @IsOptional()
  @IsEnum(['MARKETING', 'ALERTS', 'UPDATES', 'BILLING'])
  category?: string;

  @IsOptional()
  @IsString()
  language?: string;

  @IsOptional()
  @IsString()
  ctaTarget?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsString()
  iconName?: string;

  @IsOptional()
  @IsArray()
  actionsJson?: Array<{ label: string; destination: string }>;

  @IsOptional()
  @IsObject()
  translationsJson?: Record<string, { title?: string; body?: string }>;

  @IsOptional()
  @IsString()
  segmentId?: string;

  @IsOptional()
  @IsString()
  templateId?: string;

  @IsOptional()
  @IsEnum(['ABSOLUTE', 'USER_LOCAL_TIME', 'RECURRING'])
  scheduleMode?: string;

  @IsOptional()
  @IsString()
  localSendTime?: string;

  @IsOptional()
  @IsEnum(['NONE', 'DAILY', 'WEEKLY_MON', 'WEEKLY_FRI', 'MONTHLY'])
  recurrenceRule?: string;

  @IsOptional()
  @IsEnum(['SERVER', 'USER_LOCAL'])
  timezoneStrategy?: string;

  @IsOptional()
  @IsBoolean()
  respectQuietHours?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(23)
  quietStartHour?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(23)
  quietEndHour?: number;

  @IsOptional()
  @IsBoolean()
  abEnabled?: boolean;

  @IsOptional()
  @IsString()
  abVariantBTitle?: string;

  @IsOptional()
  @IsString()
  abVariantBBody?: string;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(90)
  abSplitPercent?: number;

  @IsOptional()
  @IsBoolean()
  syncInApp?: boolean;

  @IsOptional()
  @IsString()
  triggeredByEvent?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(300)
  holdSeconds?: number;

  @IsOptional()
  @IsBoolean()
  submitForApproval?: boolean;

  @IsOptional()
  @IsObject()
  targetSegmentJson?: Record<string, unknown>;

  @IsOptional()
  @IsDateString()
  scheduledFor?: string;

  @IsOptional()
  @IsBoolean()
  publishNow?: boolean;
}

export class UpsertNotificationSegmentDto {
  @IsString()
  @MinLength(2)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsObject()
  rulesJson: Record<string, unknown>;
}

export class PreviewSegmentDto {
  @IsObject()
  rulesJson: Record<string, unknown>;

  @IsOptional()
  @IsString()
  category?: string;
}

export class UpsertNotificationTemplateDto {
  @IsString()
  @MinLength(2)
  name: string;

  @IsOptional()
  @IsEnum(['MARKETING', 'ALERTS', 'UPDATES', 'BILLING'])
  category?: string;

  @IsOptional()
  @IsString()
  language?: string;

  @IsString()
  titleTemplate: string;

  @IsString()
  bodyTemplate: string;

  @IsOptional()
  @IsString()
  ctaTarget?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsArray()
  actionsJson?: Array<{ label: string; destination: string }>;

  @IsOptional()
  @IsObject()
  translationsJson?: Record<string, { title?: string; body?: string }>;
}

export class TestPushDto {
  @IsString()
  title: string;

  @IsString()
  body: string;

  @IsOptional()
  @IsString()
  priority?: string;

  @IsOptional()
  @IsString()
  language?: string;

  @IsOptional()
  @IsString()
  ctaTarget?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsArray()
  actionsJson?: Array<{ label: string; destination: string }>;

  @IsOptional()
  @IsString()
  targetEmail?: string;
}

export class UpdateRateSettingsDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  maxPerHour?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxCampaignsPerHour?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(23)
  quietStartHour?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(23)
  quietEndHour?: number;

  @IsOptional()
  @IsBoolean()
  requireApprovalForUrgent?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(300)
  undoHoldSeconds?: number;
}

export class RejectNotificationDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

export class UpsertSubscriptionPlanDto {
  @IsEnum(['FREE', 'STARTER', 'PRO', 'PREMIUM_AI', 'ENTERPRISE'])
  code: string;

  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsNumber()
  @Min(0)
  monthlyPrice: number;

  @IsNumber()
  @Min(0)
  yearlyPrice: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  trialDays?: number;

  @IsArray()
  featuresJson: string[];

  @IsObject()
  limitsJson: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpsertRbacRoleDto {
  @IsString()
  code: string;

  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsArray()
  permissions: string[];
}

export class AssignRbacDto {
  @IsString()
  userId: string;

  @IsString()
  roleId: string;
}

export class AdminPresignMediaDto {
  @IsEnum(['NOTIFICATION_IMAGE', 'LOGO', 'BANNER', 'AD_CREATIVE', 'BACKGROUND', 'ICON', 'VIDEO', 'DOC'])
  category: string;

  @IsString()
  @MinLength(1)
  fileName: string;

  @IsString()
  contentType: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(25 * 1024 * 1024)
  sizeBytes?: number;
}

export class UploadBase64MediaDto {
  @IsEnum(['NOTIFICATION_IMAGE', 'LOGO', 'BANNER', 'AD_CREATIVE', 'BACKGROUND', 'ICON', 'VIDEO'])
  category: string;

  @IsString()
  @MinLength(1)
  fileName: string;

  @IsEnum(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4'])
  contentType: string;

  @IsString()
  @MinLength(16)
  base64Data: string;

  @IsOptional()
  @IsInt()
  widthPx?: number;

  @IsOptional()
  @IsInt()
  heightPx?: number;

  @IsOptional()
  @IsInt()
  durationMs?: number;

  @IsOptional()
  @IsArray()
  tags?: string[];
}

export class RenameMediaDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  title?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  fileName?: string;
}

export class ValidateImageUrlDto {
  @IsString()
  @MinLength(8)
  url: string;
}

export class ConfirmMediaDto {
  @IsString()
  key: string;

  @IsString()
  fileName: string;

  @IsString()
  category: string;

  @IsString()
  contentType: string;

  @IsOptional()
  @IsInt()
  sizeBytes?: number;

  @IsOptional()
  @IsInt()
  widthPx?: number;

  @IsOptional()
  @IsInt()
  heightPx?: number;

  @IsOptional()
  @IsInt()
  durationMs?: number;

  @IsOptional()
  @IsString()
  sha256?: string;

  @IsOptional()
  @IsArray()
  tags?: string[];
}

export class EmergencyKillSwitchDto {
  @IsBoolean()
  enabled: boolean;

  @IsOptional()
  @IsString()
  message?: string;
}

export class AdminCreateShopDto {
  @IsString()
  ownerEmailOrPhone: string;

  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  businessType?: string;

  @IsOptional()
  @IsString()
  city?: string;
}

export class AdminAssignStaffDto {
  @IsString()
  businessId: string;

  @IsString()
  userEmailOrPhone: string;

  @IsEnum(['OWNER', 'MANAGER', 'ACCOUNTANT', 'CASHIER', 'STAFF'])
  role: string;
}

export class AdminUpdateUserProfileDto {
  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;
}

@Injectable()
export class AdminControlService {
  private readonly bucket: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly remoteConfig: RemoteConfigService,
    private readonly signer: S3Signer,
    private readonly pushService: PushNotificationsService,
  ) {
    this.bucket = (config.get<string>('S3_BUCKET') ?? '').trim();
  }

  private async logAction(
    actorId: string,
    action: string,
    entityType: string,
    entityId?: string,
    before?: unknown,
    after?: unknown,
  ) {
    const mappedAction = action.startsWith('DELETE') || action.startsWith('REVOKE')
      ? 'DELETE'
      : action.startsWith('CREATE') || action.startsWith('UPLOAD')
        ? 'CREATE'
        : 'UPDATE';
    const afterObj =
      after && typeof after === 'object' && !Array.isArray(after)
        ? { ...(redactSensitive(after) as Record<string, unknown>), adminAction: action }
        : { value: redactSensitive(after ?? null), adminAction: action };
    await this.prisma.auditLog.create({
      data: {
        userId: actorId,
        action: mappedAction,
        entityType,
        entityId,
        before: before !== undefined ? (redactSensitive(before) as never) : undefined,
        after: afterObj as never,
      },
    });
  }

  async analytics(days = 30) {
    const now = new Date();
    const since = new Date(now.getTime() - Math.max(1, days) * 86_400_000);
    const [
      usersTotal,
      usersActive,
      newRegistrations,
      shopsTotal,
      shopsActive,
      staffCount,
      subStats,
      salesAgg,
      adsAgg,
      bannersAgg,
      syncFailed,
      syncTotal,
      ticketsOpen,
      versionDist,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { status: 'ACTIVE' } }),
      this.prisma.user.count({ where: { createdAt: { gte: since } } }),
      this.prisma.business.count(),
      this.prisma.business.count({ where: { isActive: true } }),
      this.prisma.businessMember.count({ where: { role: { not: 'OWNER' }, isActive: true } }),
      this.prisma.subscription.groupBy({ by: ['status', 'plan'], _count: true }),
      this.prisma.sale.aggregate({
        where: { createdAt: { gte: since }, status: { not: 'CANCELLED' } },
        _sum: { total: true },
        _count: true,
      }),
      this.prisma.adCampaign.aggregate({
        _sum: { impressions: true, clicks: true, conversions: true },
      }),
      this.prisma.notificationBanner.aggregate({
        _sum: { impressions: true, clicks: true },
      }),
      this.prisma.syncOperation.count({ where: { status: 'FAILED' } }),
      this.prisma.syncOperation.count(),
      this.prisma.supportTicket.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
      this.prisma.errorDiagnostic.groupBy({
        by: ['appVersion'],
        _count: true,
        orderBy: { _count: { appVersion: 'desc' } },
        take: 15,
      }),
    ]);

    const [recentSales, recentUsers, recentBusinesses, paymentBreakdown] = await Promise.all([
      this.prisma.sale.findMany({
        where: { createdAt: { gte: since }, status: { not: 'CANCELLED' } },
        select: { createdAt: true, total: true, taxTotal: true },
      }),
      this.prisma.user.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true },
      }),
      this.prisma.business.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true },
      }),
      this.prisma.payment.groupBy({
        by: ['method'],
        where: { paidAt: { gte: since }, direction: 'IN' },
        _sum: { amount: true },
        _count: true,
      }),
    ]);

    const buckets = new Map<string, { date: string; salesTotal: number; taxTotal: number; billCount: number; newUsers: number; newShops: number }>();
    const clampedDays = Math.min(90, Math.max(1, days));
    for (let i = clampedDays - 1; i >= 0; i -= 1) {
      const d = new Date(now.getTime() - i * 86_400_000).toISOString().slice(0, 10);
      buckets.set(d, { date: d, salesTotal: 0, taxTotal: 0, billCount: 0, newUsers: 0, newShops: 0 });
    }
    for (const s of recentSales) {
      const d = s.createdAt.toISOString().slice(0, 10);
      const b = buckets.get(d);
      if (b) {
        b.salesTotal = Number((b.salesTotal + Number(s.total)).toFixed(2));
        b.taxTotal = Number((b.taxTotal + Number(s.taxTotal)).toFixed(2));
        b.billCount += 1;
      }
    }
    for (const u of recentUsers) {
      const b = buckets.get(u.createdAt.toISOString().slice(0, 10));
      if (b) b.newUsers += 1;
    }
    for (const bz of recentBusinesses) {
      const b = buckets.get(bz.createdAt.toISOString().slice(0, 10));
      if (b) b.newShops += 1;
    }

    const adImp = adsAgg._sum.impressions ?? 0;
    const adClicks = adsAgg._sum.clicks ?? 0;
    const banImp = bannersAgg._sum.impressions ?? 0;
    const banClicks = bannersAgg._sum.clicks ?? 0;

    return {
      periodDays: days,
      users: { total: usersTotal, active: usersActive, newRegistrations },
      shops: { total: shopsTotal, active: shopsActive, staffCount },
      sales: { periodTotal: Number(salesAgg._sum.total ?? 0), periodCount: salesAgg._count },
      subscriptions: subStats,
      dailySeries: Array.from(buckets.values()),
      paymentMethods: paymentBreakdown.map((p) => ({
        method: p.method,
        amount: Number(p._sum?.amount ?? 0),
        count: p._count,
      })),
      ads: {
        impressions: adImp,
        clicks: adClicks,
        conversions: adsAgg._sum.conversions ?? 0,
        ctrPercent: adImp > 0 ? Number(((adClicks / adImp) * 100).toFixed(2)) : 0,
      },
      banners: {
        impressions: banImp,
        clicks: banClicks,
        ctrPercent: banImp > 0 ? Number(((banClicks / banImp) * 100).toFixed(2)) : 0,
      },
      sync: { totalOps: syncTotal, failedOps: syncFailed },
      ticketsOpen,
      versionDiagnosticsDistribution: versionDist,
    };
  }

  async exportCsv(entity: string) {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    if (entity === 'users') {
      const rows = await this.prisma.user.findMany({ take: 5000, orderBy: { createdAt: 'desc' } });
      const lines = ['id,email,phone,displayName,status,isSuperAdmin,createdAt'];
      for (const r of rows) {
        lines.push([r.id, r.email, r.phone, r.displayName, r.status, r.isSuperAdmin, r.createdAt.toISOString()].map(esc).join(','));
      }
      return lines.join('\n');
    }
    if (entity === 'businesses') {
      const rows = await this.prisma.business.findMany({ take: 5000, orderBy: { createdAt: 'desc' } });
      const lines = ['id,name,businessType,city,ownerMobile,isActive,createdAt'];
      for (const r of rows) {
        lines.push([r.id, r.name, r.businessType, r.city, r.ownerMobile, r.isActive, r.createdAt.toISOString()].map(esc).join(','));
      }
      return lines.join('\n');
    }
    if (entity === 'sales') {
      const rows = await this.prisma.sale.findMany({
        take: 5000,
        orderBy: { createdAt: 'desc' },
        include: { business: { select: { name: true, gstin: true } } },
      });
      const lines = ['invoiceNumber,businessName,gstin,subtotal,taxTotal,discount,total,paidAmount,status,createdAt'];
      for (const r of rows) {
        lines.push([r.invoiceNumber, r.business?.name ?? '', r.business?.gstin ?? '', r.subtotal, r.taxTotal, r.discountTotal, r.total, r.paidAmount, r.status, r.createdAt.toISOString()].map(esc).join(','));
      }
      return lines.join('\n');
    }
    if (entity === 'ads') {
      const rows = await this.prisma.adCampaign.findMany({ orderBy: { priority: 'asc' } });
      const lines = ['id,title,abVariant,status,creativeType,impressions,clicks,conversions,ctrPercent,cvrPercent,priority'];
      for (const r of rows) {
        const ctrPct = r.impressions > 0 ? ((r.clicks / r.impressions) * 100).toFixed(2) : '0.00';
        const cvrPct = r.clicks > 0 ? ((r.conversions / r.clicks) * 100).toFixed(2) : '0.00';
        lines.push([r.id, r.title, r.abVariant, r.status, r.creativeType, r.impressions, r.clicks, r.conversions, ctrPct, cvrPct, r.priority].map(esc).join(','));
      }
      return lines.join('\n');
    }
    if (entity === 'banners') {
      const rows = await this.prisma.notificationBanner.findMany({ orderBy: { createdAt: 'desc' } });
      const lines = ['id,title,type,placement,language,isActive,impressions,clicks'];
      for (const r of rows) {
        lines.push([r.id, r.title, r.type, r.placement, r.language, r.isActive, r.impressions, r.clicks].map(esc).join(','));
      }
      return lines.join('\n');
    }
    if (entity === 'audit-logs') {
      const rows = await this.prisma.auditLog.findMany({ take: 5000, orderBy: { createdAt: 'desc' } });
      const lines = ['id,userId,action,entityType,entityId,createdAt'];
      for (const r of rows) {
        lines.push([r.id, r.userId, r.action, r.entityType, r.entityId, r.createdAt.toISOString()].map(esc).join(','));
      }
      return lines.join('\n');
    }
    throw new BadRequestException('Unsupported export entity');
  }

  // ---------------- Remote Config & UI Builder ----------------
  async listRemoteConfigs() {
    await this.remoteConfig.ensureSeedDefaults();
    await this.remoteConfig.promoteScheduled();
    const revisions = await this.prisma.remoteConfigRevision.findMany({ orderBy: { version: 'desc' }, take: 50 });
    const currentPublished = revisions.find((r) => r.status === 'PUBLISHED') ?? null;
    return { revisions, currentPublished, defaultConfig: DEFAULT_REMOTE_CONFIG };
  }

  async saveRemoteDraft(actorId: string, dto: SaveRemoteDraftDto) {
    this.remoteConfig.validateRemoteConfigJson(dto.configJson);
    const latest = await this.prisma.remoteConfigRevision.findFirst({ orderBy: { version: 'desc' } });
    const nextVersion = (latest?.version ?? 0) + 1;
    const status = dto.publishNow ? 'PUBLISHED' : dto.scheduledFor ? 'SCHEDULED' : 'DRAFT';

    const created = await this.prisma.$transaction(async (tx) => {
      if (status === 'PUBLISHED') {
        await tx.remoteConfigRevision.updateMany({ where: { status: 'PUBLISHED' }, data: { status: 'ARCHIVED' } });
      }
      return tx.remoteConfigRevision.create({
        data: {
          version: nextVersion,
          status,
          note: dto.note ?? `Revision v${nextVersion}`,
          minAppVersion: dto.minAppVersion ?? '8.0.0',
          configJson: dto.configJson as never,
          scheduledFor: dto.scheduledFor ? new Date(dto.scheduledFor) : null,
          publishedAt: status === 'PUBLISHED' ? new Date() : null,
          publishedByUserId: status === 'PUBLISHED' ? actorId : null,
        },
      });
    });

    await this.logAction(actorId, status === 'PUBLISHED' ? 'PUBLISH_REMOTE_CONFIG' : 'SAVE_REMOTE_DRAFT', 'RemoteConfigRevision', created.id, null, { version: nextVersion, status });
    this.remoteConfig.invalidateCache();
    return created;
  }

  async publishRevision(actorId: string, id: string) {
    const rev = await this.prisma.remoteConfigRevision.findUnique({ where: { id } });
    if (!rev) throw new NotFoundException('Revision not found');
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.remoteConfigRevision.updateMany({ where: { status: 'PUBLISHED' }, data: { status: 'ARCHIVED' } });
      return tx.remoteConfigRevision.update({
        where: { id },
        data: { status: 'PUBLISHED', publishedAt: new Date(), publishedByUserId: actorId, scheduledFor: null },
      });
    });
    await this.logAction(actorId, 'PUBLISH_REMOTE_CONFIG', 'RemoteConfigRevision', id, null, { version: rev.version });
    this.remoteConfig.invalidateCache();
    return updated;
  }

  async rollbackRevision(actorId: string, targetId: string) {
    const target = await this.prisma.remoteConfigRevision.findUnique({ where: { id: targetId } });
    if (!target) throw new NotFoundException('Target revision not found');
    return this.saveRemoteDraft(actorId, {
      configJson: target.configJson as Record<string, unknown>,
      note: `Rollback to v${target.version}`,
      minAppVersion: target.minAppVersion,
      publishNow: true,
    });
  }

  async setEmergencyKillSwitch(actorId: string, dto: EmergencyKillSwitchDto) {
    await this.remoteConfig.ensureSeedDefaults();
    const active = await this.prisma.remoteConfigRevision.findFirst({ where: { status: 'PUBLISHED' }, orderBy: { version: 'desc' } });
    const baseCfg = (active?.configJson as Record<string, unknown>) ?? {};
    return this.saveRemoteDraft(actorId, {
      configJson: {
        ...baseCfg,
        globalKillSwitch: dto.enabled,
        killSwitchMessage: dto.message ?? (baseCfg.killSwitchMessage || 'Maintenance mode enabled'),
      },
      note: dto.enabled ? 'Emergency Kill Switch ENABLED' : 'Emergency Kill Switch DISABLED',
      publishNow: true,
    });
  }

  // ---------------- Dynamic Pages ----------------
  listPages() {
    return this.prisma.dynamicPage.findMany({ orderBy: { updatedAt: 'desc' } });
  }

  async upsertPage(actorId: string, dto: UpsertPageDto, id?: string) {
    this.remoteConfig.validateSections(dto.sectionsJson);
    const slug = dto.slug.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
    const status = dto.publishNow ? 'PUBLISHED' : dto.scheduledFor ? 'SCHEDULED' : 'DRAFT';
    const data = {
      slug,
      title: dto.title.trim(),
      subtitle: dto.subtitle ?? '',
      pageType: dto.pageType ?? 'CUSTOM',
      language: dto.language ?? 'ALL',
      iconName: dto.iconName ?? 'article',
      showInQuickActions: dto.showInQuickActions ?? false,
      showInMore: dto.showInMore ?? true,
      sectionsJson: dto.sectionsJson as never,
      themeJson: (dto.themeJson ?? {}) as never,
      visibilityRulesJson: (dto.visibilityRulesJson ?? {}) as never,
      status,
      scheduledFor: dto.scheduledFor ? new Date(dto.scheduledFor) : null,
      ...(status === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
    };

    const page = id
      ? await this.prisma.dynamicPage.update({ where: { id }, data: { ...data, version: { increment: 1 } } })
      : await this.prisma.dynamicPage.create({ data });

    await this.logAction(actorId, id ? 'UPDATE_PAGE' : 'CREATE_PAGE', 'DynamicPage', page.id, null, { slug, status });
    this.remoteConfig.invalidateCache();
    return page;
  }

  async duplicatePage(actorId: string, id: string) {
    const src = await this.prisma.dynamicPage.findUnique({ where: { id } });
    if (!src) throw new NotFoundException('Page not found');
    const copy = await this.prisma.dynamicPage.create({
      data: {
        slug: `${src.slug}-copy-${Date.now().toString().slice(-4)}`,
        title: `${src.title} (Copy)`,
        subtitle: src.subtitle,
        pageType: src.pageType,
        language: src.language,
        iconName: src.iconName,
        showInQuickActions: false,
        showInMore: src.showInMore,
        sectionsJson: src.sectionsJson as never,
        themeJson: src.themeJson as never,
        visibilityRulesJson: src.visibilityRulesJson as never,
        status: 'DRAFT',
      },
    });
    await this.logAction(actorId, 'DUPLICATE_PAGE', 'DynamicPage', copy.id, { sourceId: id });
    return copy;
  }

  async deletePage(actorId: string, id: string) {
    await this.prisma.dynamicPage.delete({ where: { id } });
    await this.logAction(actorId, 'DELETE_PAGE', 'DynamicPage', id);
    this.remoteConfig.invalidateCache();
    return { deleted: true };
  }

  // ---------------- Ads & Placements ----------------
  listAds() {
    return this.prisma.adCampaign.findMany({
      include: { placements: true },
      orderBy: [{ priority: 'asc' }, { updatedAt: 'desc' }],
    });
  }

  async getAdAbAnalytics() {
    const rows = await this.prisma.adCampaign.findMany();
    const summarize = (variant: 'A' | 'B') => {
      const items = rows.filter((r) => (r.abVariant || 'A').toUpperCase() === variant);
      const impressions = items.reduce((s, r) => s + r.impressions, 0);
      const clicks = items.reduce((s, r) => s + r.clicks, 0);
      const conversions = items.reduce((s, r) => s + r.conversions, 0);
      return {
        variant,
        campaigns: items.length,
        impressions,
        clicks,
        conversions,
        ctrPercent: impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0,
        cvrPercent: clicks > 0 ? Number(((conversions / clicks) * 100).toFixed(2)) : 0,
      };
    };
    return { variantA: summarize('A'), variantB: summarize('B') };
  }

  async upsertAd(actorId: string, dto: UpsertAdCampaignDto, id?: string) {
    if (dto.destinationType === 'URL' || dto.destinationType === 'INTERNAL' || dto.destinationType === 'REMOTE_PAGE') {
      this.remoteConfig.validateDestination(dto.destinationTarget);
    }
    if (dto.creativeUrl && dto.creativeUrl.trim() && !dto.creativeUrl.trim().startsWith('https://')) {
      throw new BadRequestException('Ad creativeUrl must use HTTPS.');
    }
    if (dto.fallbackImageUrl && dto.fallbackImageUrl.trim() && !dto.fallbackImageUrl.trim().startsWith('https://')) {
      throw new BadRequestException('Ad fallbackImageUrl must use HTTPS.');
    }
    const data = {
      campaignId: dto.campaignId !== undefined ? (dto.campaignId || null) : undefined,
      sourceType: dto.sourceType ?? 'INTERNAL',
      format: dto.format ?? 'NATIVE_CARD',
      title: dto.title.trim(),
      description: dto.description ?? '',
      ctaLabel: dto.ctaLabel ?? 'Learn More',
      creativeType: dto.creativeType ?? 'IMAGE',
      creativeUrl: dto.creativeUrl ?? '',
      fallbackImageUrl: dto.fallbackImageUrl?.trim() || null,
      destinationType: dto.destinationType ?? 'INTERNAL',
      destinationTarget: dto.destinationTarget ?? '',
      targetScreensJson: (dto.targetScreensJson ?? ['home']) as never,
      targetPlansJson: (dto.targetPlansJson ?? []) as never,
      targetCategoriesJson: (dto.targetCategoriesJson ?? []) as never,
      targetCitiesJson: (dto.targetCitiesJson ?? []) as never,
      priority: dto.priority ?? 10,
      frequencyCap: dto.frequencyCap ?? 5,
      perUserLimit: dto.perUserLimit ?? 20,
      cooldownSeconds: dto.cooldownSeconds ?? 0,
      repeatAfterScroll: dto.repeatAfterScroll ?? false,
      dismissible: dto.dismissible ?? true,
      rememberDismissed: dto.rememberDismissed ?? true,
      maxTotalImpressions: dto.maxTotalImpressions ?? null,
      abVariant: dto.abVariant ?? 'A',
      status: dto.status ?? 'ACTIVE',
      startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
      endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
    };
    const ad = id
      ? await this.prisma.adCampaign.update({ where: { id }, data })
      : await this.prisma.adCampaign.create({ data });
    await this.logAction(actorId, id ? 'UPDATE_AD' : 'CREATE_AD', 'AdCampaign', ad.id, null, { title: ad.title, status: ad.status });
    this.remoteConfig.invalidateCache();
    return ad;
  }

  async deleteAd(actorId: string, id: string) {
    await this.prisma.adCampaign.delete({ where: { id } });
    await this.logAction(actorId, 'DELETE_AD', 'AdCampaign', id);
    this.remoteConfig.invalidateCache();
    return { deleted: true };
  }

  listPlacements() {
    return this.prisma.adPlacement.findMany({ include: { campaign: true }, orderBy: [{ displayOrder: 'asc' }, { slotKey: 'asc' }] });
  }

  async upsertPlacement(actorId: string, dto: UpsertAdPlacementDto) {
    const cleanScreen = dto.screenKey.trim().toLowerCase();
    if (DISALLOWED_AD_SCREENS.includes(cleanScreen as never)) {
      throw new BadRequestException(`Ads are prohibited on protected transaction/security screen: ${cleanScreen}`);
    }
    const placement = await this.prisma.adPlacement.upsert({
      where: { slotKey: dto.slotKey.trim() },
      update: {
        screenKey: cleanScreen,
        position: dto.position ?? 'TOP',
        displayOrder: dto.displayOrder ?? 10,
        widthDp: dto.widthDp ?? 360,
        heightDp: dto.heightDp ?? 112,
        frequencySeconds: dto.frequencySeconds ?? 30,
        maxImpressions: dto.maxImpressions ?? null,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        targetSegmentsJson: (dto.targetSegmentsJson ?? []) as never,
        backgroundHex: dto.backgroundHex?.trim() ?? '',
        borderHex: dto.borderHex?.trim() ?? '',
        borderRadius: dto.borderRadius ?? 18,
        campaignId: dto.campaignId || null,
        enabled: dto.enabled ?? true,
      },
      create: {
        slotKey: dto.slotKey.trim(),
        screenKey: cleanScreen,
        position: dto.position ?? 'TOP',
        displayOrder: dto.displayOrder ?? 10,
        widthDp: dto.widthDp ?? 360,
        heightDp: dto.heightDp ?? 112,
        frequencySeconds: dto.frequencySeconds ?? 30,
        maxImpressions: dto.maxImpressions ?? null,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        targetSegmentsJson: (dto.targetSegmentsJson ?? []) as never,
        backgroundHex: dto.backgroundHex?.trim() ?? '',
        borderHex: dto.borderHex?.trim() ?? '',
        borderRadius: dto.borderRadius ?? 18,
        campaignId: dto.campaignId || null,
        enabled: dto.enabled ?? true,
      },
    });
    await this.logAction(actorId, 'UPSERT_AD_PLACEMENT', 'AdPlacement', placement.id, null, { slotKey: placement.slotKey, screenKey: cleanScreen });
    this.remoteConfig.invalidateCache();
    return placement;
  }

  async deletePlacement(actorId: string, id: string) {
    await this.prisma.adPlacement.delete({ where: { id } });
    await this.logAction(actorId, 'DELETE_AD_PLACEMENT', 'AdPlacement', id);
    this.remoteConfig.invalidateCache();
    return { deleted: true };
  }

  async getMasterAdSwitch() {
    await this.remoteConfig.ensureSeedDefaults();
    const flag = await this.prisma.featureFlag.findUnique({ where: { featureId: 'ads_system' } });
    return { enabled: flag?.enabled !== false };
  }

  async setMasterAdSwitch(actorId: string, enabled: boolean) {
    await this.remoteConfig.ensureSeedDefaults();
    const res = await this.prisma.featureFlag.upsert({
      where: { featureId: 'ads_system' },
      update: { enabled, status: enabled ? 'AVAILABLE' : 'DISABLED' },
      create: {
        featureId: 'ads_system',
        featureName: 'Sponsored Placements',
        category: 'GROWTH',
        enabled,
        status: enabled ? 'AVAILABLE' : 'DISABLED',
      },
    });
    await this.logAction(actorId, 'MASTER_AD_SWITCH', 'FeatureFlag', 'ads_system', null, { enabled });
    this.remoteConfig.invalidateCache();
    return { enabled: res.enabled };
  }

  // ---------------- Marketing Campaigns ----------------
  async listCampaigns() {
    await this.remoteConfig.promoteScheduled();
    const [campaigns, banners, ads] = await Promise.all([
      this.prisma.marketingCampaign.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prisma.notificationBanner.findMany({ select: { id: true, title: true, campaignId: true, impressions: true, clicks: true, isActive: true } }),
      this.prisma.adCampaign.findMany({ select: { id: true, title: true, campaignId: true, impressions: true, clicks: true, conversions: true, status: true } }),
    ]);
    return campaigns.map((c) => {
      const cb = banners.filter((b) => b.campaignId === c.id);
      const ca = ads.filter((a) => a.campaignId === c.id);
      return {
        ...c,
        bannersCount: cb.length,
        adsCount: ca.length,
        totalImpressions: cb.reduce((s, x) => s + x.impressions, 0) + ca.reduce((s, x) => s + x.impressions, 0),
        totalClicks: cb.reduce((s, x) => s + x.clicks, 0) + ca.reduce((s, x) => s + x.clicks, 0),
        banners: cb,
        ads: ca,
      };
    });
  }

  async upsertCampaign(actorId: string, dto: UpsertMarketingCampaignDto, id?: string) {
    const data = {
      name: dto.name.trim(),
      description: dto.description ?? '',
      status: dto.status ?? 'ACTIVE',
      startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
      endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
      targetPlansJson: (dto.targetPlansJson ?? []) as never,
      targetLanguagesJson: (dto.targetLanguagesJson ?? []) as never,
      abTestingEnabled: dto.abTestingEnabled ?? false,
    };
    const row = id
      ? await this.prisma.marketingCampaign.update({ where: { id }, data })
      : await this.prisma.marketingCampaign.create({ data });
    await this.logAction(actorId, id ? 'UPDATE_CAMPAIGN' : 'CREATE_CAMPAIGN', 'MarketingCampaign', row.id, null, { name: row.name, status: row.status });
    this.remoteConfig.invalidateCache();
    return row;
  }

  async setCampaignStatus(actorId: string, id: string, status: string) {
    const row = await this.prisma.marketingCampaign.update({ where: { id }, data: { status } });
    await this.logAction(actorId, 'STATUS_CAMPAIGN', 'MarketingCampaign', id, null, { status });
    this.remoteConfig.invalidateCache();
    return row;
  }

  async deleteCampaign(actorId: string, id: string) {
    await this.prisma.$transaction([
      this.prisma.notificationBanner.updateMany({ where: { campaignId: id }, data: { campaignId: null } }),
      this.prisma.adCampaign.updateMany({ where: { campaignId: id }, data: { campaignId: null } }),
      this.prisma.marketingCampaign.delete({ where: { id } }),
    ]);
    await this.logAction(actorId, 'DELETE_CAMPAIGN', 'MarketingCampaign', id);
    this.remoteConfig.invalidateCache();
    return { deleted: true };
  }

  // ---------------- Dynamic GIF Icon Manager ----------------
  async listDynamicIcons() {
    await this.remoteConfig.ensureSeedDefaults();
    const [icons, pubRev] = await Promise.all([
      this.prisma.dynamicIconConfig.findMany({ orderBy: [{ groupName: 'asc' }, { iconKey: 'asc' }] }),
      this.prisma.remoteConfigRevision.findFirst({ where: { status: 'PUBLISHED' }, orderBy: { version: 'desc' } }),
    ]);
    const cfg = (pubRev?.configJson as Record<string, unknown> | undefined) ?? DEFAULT_REMOTE_CONFIG;
    return {
      globalAnimatedIconsEnabled: cfg.globalAnimatedIconsEnabled !== false,
      icons,
    };
  }

  async createDynamicIcon(actorId: string, dto: CreateDynamicIconDto) {
    await this.remoteConfig.ensureSeedDefaults();
    const key = dto.iconKey.trim().toLowerCase();
    const existing = await this.prisma.dynamicIconConfig.findUnique({ where: { iconKey: key } });
    if (existing) throw new ConflictException(`Icon slot already exists: ${key}`);
    const defaultDp =
      dto.groupName === 'QUICK_ACTION' ? 56 : dto.groupName === 'MORE_MODULE' ? 40 : dto.groupName === 'HEADER' ? 32 : 28;
    const created = await this.prisma.dynamicIconConfig.create({
      data: {
        iconKey: key,
        label: dto.label.trim(),
        groupName: dto.groupName,
        defaultIconName: (dto.defaultIconName ?? 'auto_awesome').trim(),
        mediaType: 'DEFAULT',
        mediaUrl: '',
        widthDp: dto.widthDp ?? defaultDp,
        heightDp: dto.heightDp ?? defaultDp,
        displayMode: dto.displayMode ?? 'CONTAIN',
        animationEnabled: true,
        isActive: true,
      },
    });
    await this.logAction(actorId, 'CREATE_DYNAMIC_ICON', 'DynamicIconConfig', key, null, {
      groupName: created.groupName,
      widthDp: created.widthDp,
      heightDp: created.heightDp,
    });
    this.remoteConfig.invalidateCache();
    return created;
  }

  async upsertDynamicIcon(actorId: string, iconKey: string, dto: UpsertDynamicIconDto) {
    await this.remoteConfig.ensureSeedDefaults();
    const existing = await this.prisma.dynamicIconConfig.findUnique({ where: { iconKey } });
    if (!existing) throw new NotFoundException(`Unknown iconKey: ${iconKey}`);
    if (dto.mediaUrl && dto.mediaUrl.trim() && !dto.mediaUrl.trim().startsWith('https://')) {
      throw new BadRequestException('Dynamic icon mediaUrl must use HTTPS.');
    }
    const nextVersion = existing.version + 1;
    const nextMediaUrl = dto.mediaUrl !== undefined ? dto.mediaUrl.trim() : existing.mediaUrl;
    const nextMediaType = dto.mediaType ?? (nextMediaUrl ? existing.mediaType : 'DEFAULT');
    const updated = await this.prisma.$transaction(async (tx) => {
      const icon = await tx.dynamicIconConfig.update({
        where: { iconKey },
        data: {
          assetId: dto.assetId !== undefined ? dto.assetId : existing.assetId,
          mediaUrl: nextMediaUrl,
          mediaType: nextMediaType,
          widthDp: dto.widthDp ?? existing.widthDp,
          heightDp: dto.heightDp ?? existing.heightDp,
          animationSpeed: dto.animationSpeed ?? existing.animationSpeed,
          displayMode: dto.displayMode ?? existing.displayMode,
          animationEnabled: dto.animationEnabled ?? existing.animationEnabled,
          isActive: dto.isActive ?? existing.isActive,
          sizeBytes: dto.sizeBytes ?? existing.sizeBytes,
          version: nextVersion,
        },
      });
      await tx.dynamicIconRevision.create({
        data: {
          iconKey,
          version: nextVersion,
          mediaUrl: icon.mediaUrl,
          mediaType: icon.mediaType,
          widthDp: icon.widthDp,
          heightDp: icon.heightDp,
          animationSpeed: icon.animationSpeed,
          displayMode: icon.displayMode,
          animationEnabled: icon.animationEnabled,
          changedByUserId: actorId,
          note: dto.note ?? `Updated icon v${nextVersion}`,
        },
      });
      return icon;
    });
    await this.logAction(actorId, 'UPSERT_DYNAMIC_ICON', 'DynamicIconConfig', iconKey, null, {
      mediaType: updated.mediaType,
      version: nextVersion,
      animationEnabled: updated.animationEnabled,
    });
    this.remoteConfig.invalidateCache();
    return updated;
  }

  async restoreDynamicIcon(actorId: string, iconKey: string) {
    const existing = await this.prisma.dynamicIconConfig.findUnique({ where: { iconKey } });
    if (!existing) throw new NotFoundException(`Unknown iconKey: ${iconKey}`);
    const nextVersion = existing.version + 1;
    const restored = await this.prisma.$transaction(async (tx) => {
      const icon = await tx.dynamicIconConfig.update({
        where: { iconKey },
        data: {
          assetId: null,
          mediaUrl: '',
          mediaType: 'DEFAULT',
          animationEnabled: true,
          isActive: true,
          sizeBytes: 0,
          version: nextVersion,
        },
      });
      await tx.dynamicIconRevision.create({
        data: {
          iconKey,
          version: nextVersion,
          mediaUrl: '',
          mediaType: 'DEFAULT',
          widthDp: icon.widthDp,
          heightDp: icon.heightDp,
          animationSpeed: icon.animationSpeed,
          displayMode: icon.displayMode,
          animationEnabled: true,
          changedByUserId: actorId,
          note: 'Restored original app icon',
        },
      });
      return icon;
    });
    await this.logAction(actorId, 'RESTORE_DYNAMIC_ICON', 'DynamicIconConfig', iconKey);
    this.remoteConfig.invalidateCache();
    return restored;
  }

  listDynamicIconHistory(iconKey: string) {
    return this.prisma.dynamicIconRevision.findMany({
      where: { iconKey },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
  }

  async setGlobalAnimatedIcons(actorId: string, enabled: boolean) {
    await this.remoteConfig.ensureSeedDefaults();
    const pub = await this.prisma.remoteConfigRevision.findFirst({ where: { status: 'PUBLISHED' }, orderBy: { version: 'desc' } });
    const maxRow = await this.prisma.remoteConfigRevision.findFirst({ orderBy: { version: 'desc' } });
    const baseCfg = ((pub?.configJson as Record<string, unknown> | undefined) ?? DEFAULT_REMOTE_CONFIG);
    const nextCfg = { ...baseCfg, globalAnimatedIconsEnabled: enabled };
    const nextVer = (maxRow?.version ?? 0) + 1;
    await this.prisma.$transaction([
      this.prisma.remoteConfigRevision.updateMany({ where: { status: 'PUBLISHED' }, data: { status: 'ARCHIVED' } }),
      this.prisma.remoteConfigRevision.create({
        data: {
          version: nextVer,
          status: 'PUBLISHED',
          note: `Global animated icons ${enabled ? 'enabled' : 'disabled'}`,
          configJson: nextCfg as never,
          publishedAt: new Date(),
          publishedByUserId: actorId,
        },
      }),
    ]);
    await this.logAction(actorId, 'GLOBAL_ANIMATED_ICONS', 'RemoteConfigRevision', String(nextVer), null, { enabled });
    this.remoteConfig.invalidateCache();
    return { globalAnimatedIconsEnabled: enabled };
  }

  // ---------------- Date-Range Media Analytics (Today / 7d / 30d / Custom) ----------------
  async getMediaAnalytics(from?: string, to?: string) {
    const today = new Date().toISOString().slice(0, 10);
    const fromKey = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10);
    const toKey = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : today;

    const [stats, banners, ads, placements, campaigns] = await Promise.all([
      this.prisma.remoteMediaDailyStat.findMany({
        where: { dayKey: { gte: fromKey, lte: toKey } },
        orderBy: { dayKey: 'asc' },
      }),
      this.prisma.notificationBanner.findMany({ select: { id: true, title: true, placement: true, mediaType: true, impressions: true, clicks: true, mediaErrors: true } }),
      this.prisma.adCampaign.findMany({ select: { id: true, title: true, format: true, sourceType: true, impressions: true, clicks: true, conversions: true, dismissals: true, mediaErrors: true } }),
      this.prisma.adPlacement.findMany({ select: { slotKey: true, screenKey: true, position: true, enabled: true } }),
      this.prisma.marketingCampaign.findMany({ select: { id: true, name: true, status: true } }),
    ]);

    const bannerMap = new Map(banners.map((b) => [b.id, b]));
    const adMap = new Map(ads.map((a) => [a.id, a]));
    const campMap = new Map(campaigns.map((c) => [c.id, c]));

    const byDay = new Map<string, { dayKey: string; bannerImpressions: number; bannerClicks: number; adImpressions: number; adClicks: number; mediaErrors: number }>();
    const perTarget = new Map<string, { kind: string; targetId: string; title: string; placementKey: string; impressions: number; uniqueApprox: number; clicks: number; conversions: number; dismissals: number; mediaErrors: number }>();

    let totalBannerImp = 0;
    let totalBannerClicks = 0;
    let totalAdImp = 0;
    let totalAdClicks = 0;
    let totalMediaErrors = 0;
    let totalIconErrors = 0;

    for (const row of stats) {
      const d = byDay.get(row.dayKey) ?? { dayKey: row.dayKey, bannerImpressions: 0, bannerClicks: 0, adImpressions: 0, adClicks: 0, mediaErrors: 0 };
      if (row.kind === 'banner') {
        d.bannerImpressions += row.impressions;
        d.bannerClicks += row.clicks;
        totalBannerImp += row.impressions;
        totalBannerClicks += row.clicks;
      } else if (row.kind === 'ad') {
        d.adImpressions += row.impressions;
        d.adClicks += row.clicks;
        totalAdImp += row.impressions;
        totalAdClicks += row.clicks;
      } else if (row.kind === 'icon') {
        totalIconErrors += row.mediaErrors;
      }
      d.mediaErrors += row.mediaErrors;
      totalMediaErrors += row.mediaErrors;
      byDay.set(row.dayKey, d);

      const tKey = `${row.kind}:${row.targetId}:${row.placementKey}`;
      const label = row.kind === 'banner'
        ? (bannerMap.get(row.targetId)?.title ?? row.targetId)
        : row.kind === 'ad'
          ? (adMap.get(row.targetId)?.title ?? row.targetId)
          : row.targetId;
      const cur = perTarget.get(tKey) ?? {
        kind: row.kind,
        targetId: row.targetId,
        title: label,
        placementKey: row.placementKey,
        impressions: 0,
        uniqueApprox: 0,
        clicks: 0,
        conversions: 0,
        dismissals: 0,
        mediaErrors: 0,
      };
      cur.impressions += row.impressions;
      cur.uniqueApprox += row.uniqueApprox;
      cur.clicks += row.clicks;
      cur.conversions += row.conversions;
      cur.dismissals += row.dismissals;
      cur.mediaErrors += row.mediaErrors;
      perTarget.set(tKey, cur);
    }

    const perCampaign = campaigns.map((c) => {
      const cStats = stats.filter((s) => s.campaignId === c.id);
      const imp = cStats.reduce((s, r) => s + r.impressions, 0);
      const clk = cStats.reduce((s, r) => s + r.clicks, 0);
      const err = cStats.reduce((s, r) => s + r.mediaErrors, 0);
      return { id: c.id, name: c.name, status: c.status, impressions: imp, clicks: clk, ctrPercent: imp > 0 ? Number(((clk / imp) * 100).toFixed(2)) : 0, mediaErrors: err };
    });

    return {
      range: { from: fromKey, to: toKey },
      summary: {
        bannerImpressions: totalBannerImp,
        bannerClicks: totalBannerClicks,
        bannerCtrPercent: totalBannerImp > 0 ? Number(((totalBannerClicks / totalBannerImp) * 100).toFixed(2)) : 0,
        adImpressions: totalAdImp,
        adClicks: totalAdClicks,
        adCtrPercent: totalAdImp > 0 ? Number(((totalAdClicks / totalAdImp) * 100).toFixed(2)) : 0,
        mediaErrors: totalMediaErrors,
        iconErrors: totalIconErrors,
      },
      dailySeries: Array.from(byDay.values()),
      breakdown: Array.from(perTarget.values()).sort((a, b) => b.impressions - a.impressions),
      campaigns: perCampaign,
      placementsCount: placements.length,
      lifetimeTotals: {
        banners,
        ads,
      },
      campaignLookupCount: campMap.size,
    };
  }

  // ---------------- Theme Studio ----------------
  async listThemes() {
    await this.remoteConfig.ensureSeedDefaults();
    return this.prisma.themePreset.findMany({ orderBy: { updatedAt: 'desc' } });
  }

  async upsertTheme(actorId: string, dto: UpsertThemeDto, id?: string) {
    const status = dto.publishNow ? 'PUBLISHED' : dto.scheduledFor ? 'SCHEDULED' : 'DRAFT';
    const theme = await this.prisma.$transaction(async (tx) => {
      if (status === 'PUBLISHED') {
        await tx.themePreset.updateMany({ where: { status: 'PUBLISHED' }, data: { status: 'ARCHIVED' } });
      }
      const data = {
        name: dto.name.trim(),
        mode: dto.mode ?? 'LIGHT',
        status,
        tokensJson: dto.tokensJson as never,
        scheduledFor: dto.scheduledFor ? new Date(dto.scheduledFor) : null,
        ...(status === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
      };
      return id
        ? tx.themePreset.update({ where: { id }, data })
        : tx.themePreset.create({ data });
    });
    await this.logAction(actorId, 'UPSERT_THEME', 'ThemePreset', theme.id, null, { name: theme.name, status });
    this.remoteConfig.invalidateCache();
    return theme;
  }

  async publishTheme(actorId: string, id: string) {
    const theme = await this.prisma.themePreset.findUnique({ where: { id } });
    if (!theme) throw new NotFoundException('Theme not found');
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.themePreset.updateMany({ where: { status: 'PUBLISHED' }, data: { status: 'ARCHIVED' } });
      return tx.themePreset.update({ where: { id }, data: { status: 'PUBLISHED', publishedAt: new Date(), scheduledFor: null } });
    });
    await this.logAction(actorId, 'PUBLISH_THEME', 'ThemePreset', id, null, { name: theme.name });
    this.remoteConfig.invalidateCache();
    return updated;
  }

  async duplicateTheme(actorId: string, id: string) {
    const src = await this.prisma.themePreset.findUnique({ where: { id } });
    if (!src) throw new NotFoundException('Theme not found');
    return this.prisma.themePreset.create({
      data: { name: `${src.name} (Copy)`, mode: src.mode, status: 'DRAFT', tokensJson: src.tokensJson as never },
    });
  }

  async deleteTheme(actorId: string, id: string) {
    const t = await this.prisma.themePreset.findUnique({ where: { id } });
    if (t?.status === 'PUBLISHED') throw new BadRequestException('Cannot delete active published theme. Publish another first.');
    await this.prisma.themePreset.delete({ where: { id } });
    await this.logAction(actorId, 'DELETE_THEME', 'ThemePreset', id);
    return { deleted: true };
  }

  // ---------------- CMS, Notifications, Plans, RBAC ----------------
  async listCms() {
    await this.remoteConfig.ensureSeedDefaults();
    return this.prisma.cmsArticle.findMany({ orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }] });
  }

  async upsertCms(actorId: string, dto: UpsertCmsDto) {
    const slug = dto.slug.trim().toLowerCase();
    const article = await this.prisma.cmsArticle.upsert({
      where: { slug_language: { slug, language: dto.language } },
      update: {
        category: dto.category,
        title: dto.title.trim(),
        bodyMarkdown: dto.bodyMarkdown,
        sortOrder: dto.sortOrder ?? 10,
        isPublished: dto.isPublished ?? true,
      },
      create: {
        slug,
        category: dto.category,
        language: dto.language,
        title: dto.title.trim(),
        bodyMarkdown: dto.bodyMarkdown,
        sortOrder: dto.sortOrder ?? 10,
        isPublished: dto.isPublished ?? true,
      },
    });
    await this.logAction(actorId, 'UPSERT_CMS', 'CmsArticle', article.id, null, { slug, language: dto.language });
    this.remoteConfig.invalidateCache();
    return article;
  }

  async deleteCms(actorId: string, id: string) {
    await this.prisma.cmsArticle.delete({ where: { id } });
    await this.logAction(actorId, 'DELETE_CMS', 'CmsArticle', id);
    this.remoteConfig.invalidateCache();
    return { deleted: true };
  }

  listNotifications() {
    return this.prisma.adminNotification.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  }

  private validateActions(actions?: Array<{ label: string; destination: string }>) {
    if (!actions) return;
    if (actions.length > 2) {
      throw new BadRequestException('At most 2 action buttons are supported per notification.');
    }
    for (const a of actions) {
      if (!a.label?.trim()) throw new BadRequestException('Action button label cannot be empty.');
      this.remoteConfig.validateDestination(a.destination);
    }
  }

  async upsertNotification(actorId: string, dto: UpsertAdminNotificationDto, id?: string, canApprove = true) {
    this.remoteConfig.validateDestination(dto.ctaTarget);
    this.validateActions(dto.actionsJson);
    if (dto.imageUrl && dto.imageUrl.trim() && !dto.imageUrl.trim().startsWith('https://')) {
      throw new BadRequestException('Notification imageUrl must use HTTPS');
    }

    const rateSettings = await this.pushService.getRateSettings();
    const channel = dto.channel ?? 'IN_APP';
    const priority = dto.priority ?? 'NORMAL';
    const category = dto.category ?? 'MARKETING';

    let segmentRules: Record<string, unknown> = { ...(dto.targetSegmentJson ?? {}) };
    if (dto.segmentId) {
      const seg = await this.prisma.notificationSegment.findUnique({ where: { id: dto.segmentId } });
      if (!seg) throw new NotFoundException('Selected segment not found');
      segmentRules = { ...(seg.rulesJson as Record<string, unknown>), ...segmentRules };
    }

    const needsApproval =
      channel === 'PUSH' &&
      (dto.submitForApproval === true || (!canApprove && priority === 'URGENT' && rateSettings.requireApprovalForUrgent));

    const holdSec = dto.holdSeconds ?? 0;
    const isHoldDispatch = channel === 'PUSH' && dto.publishNow && !needsApproval && holdSec > 0;
    const isImmediatePush = channel === 'PUSH' && dto.publishNow && !needsApproval && holdSec <= 0;

    let status: string;
    if (needsApproval && (dto.publishNow || dto.submitForApproval)) {
      status = 'PENDING_APPROVAL';
    } else if (isHoldDispatch) {
      status = 'HOLD';
    } else if (isImmediatePush) {
      status = 'DRAFT';
    } else if (channel !== 'PUSH' && dto.publishNow) {
      status = 'PUBLISHED';
    } else if (dto.scheduledFor || (dto.scheduleMode === 'USER_LOCAL_TIME' && dto.localSendTime)) {
      status = 'SCHEDULED';
    } else {
      status = 'DRAFT';
    }

    const data = {
      title: dto.title.trim(),
      body: dto.body.trim(),
      channel,
      priority,
      category,
      language: dto.language ?? 'ALL',
      ctaTarget: dto.ctaTarget || null,
      imageUrl: dto.imageUrl?.trim() || null,
      iconName: dto.iconName?.trim() || null,
      actionsJson: (dto.actionsJson ?? null) as never,
      translationsJson: (dto.translationsJson ?? null) as never,
      segmentId: dto.segmentId || null,
      templateId: dto.templateId || null,
      targetSegmentJson: segmentRules as never,
      scheduleMode: dto.scheduleMode ?? 'ABSOLUTE',
      localSendTime: dto.localSendTime || null,
      recurrenceRule: dto.recurrenceRule ?? 'NONE',
      timezoneStrategy: dto.timezoneStrategy ?? (dto.scheduleMode === 'USER_LOCAL_TIME' ? 'USER_LOCAL' : 'SERVER'),
      respectQuietHours: dto.respectQuietHours ?? true,
      quietStartHour: dto.quietStartHour ?? rateSettings.quietStartHour,
      quietEndHour: dto.quietEndHour ?? rateSettings.quietEndHour,
      abEnabled: dto.abEnabled ?? false,
      abVariantBTitle: dto.abVariantBTitle?.trim() || null,
      abVariantBBody: dto.abVariantBBody?.trim() || null,
      abSplitPercent: dto.abSplitPercent ?? 50,
      syncInApp: dto.syncInApp ?? false,
      triggeredByEvent: dto.triggeredByEvent ?? 'NONE',
      approvalStatus: needsApproval ? 'PENDING_APPROVAL' : 'APPROVED',
      approvedByUserId: needsApproval ? null : actorId,
      approvedAt: needsApproval ? null : new Date(),
      holdUntil: isHoldDispatch ? new Date(Date.now() + holdSec * 1000) : null,
      status,
      scheduledFor: dto.scheduledFor
        ? new Date(dto.scheduledFor)
        : dto.scheduleMode === 'USER_LOCAL_TIME' && !dto.publishNow
          ? new Date()
          : null,
      createdByUserId: actorId,
      ...(channel !== 'PUSH' && status === 'PUBLISHED'
        ? { publishedAt: new Date(), sentCount: await this.prisma.user.count({ where: { status: 'ACTIVE' } }) }
        : {}),
    };

    const n = id
      ? await this.prisma.adminNotification.update({ where: { id }, data })
      : await this.prisma.adminNotification.create({ data });

    if (isImmediatePush) {
      const dispatchSummary = await this.pushService.dispatchNotification(n.id, { actorId });
      const fresh = await this.prisma.adminNotification.findUnique({ where: { id: n.id } });
      this.remoteConfig.invalidateCache();
      return { ...(fresh ?? n), dispatchSummary };
    }

    await this.logAction(actorId, 'UPSERT_NOTIFICATION', 'AdminNotification', n.id, null, {
      title: n.title,
      channel,
      category,
      status,
      approvalStatus: n.approvalStatus,
    });
    this.remoteConfig.invalidateCache();
    return n;
  }

  async publishNotification(actorId: string, id: string, canApprove = true) {
    const existing = await this.prisma.adminNotification.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Notification not found');
    const rateSettings = await this.pushService.getRateSettings();
    if (existing.channel === 'PUSH') {
      if (existing.approvalStatus === 'PENDING_APPROVAL' || (!canApprove && existing.priority === 'URGENT' && rateSettings.requireApprovalForUrgent)) {
        await this.prisma.adminNotification.update({
          where: { id },
          data: { approvalStatus: 'PENDING_APPROVAL', status: 'PENDING_APPROVAL' },
        });
        throw new ForbiddenException('URGENT push requires Super Admin approval before dispatch.');
      }
      const dispatchSummary = await this.pushService.dispatchNotification(id, { actorId });
      const fresh = await this.prisma.adminNotification.findUnique({ where: { id } });
      this.remoteConfig.invalidateCache();
      return { ...(fresh ?? existing), dispatchSummary };
    }
    const activeUsers = await this.prisma.user.count({ where: { status: 'ACTIVE' } });
    const n = await this.prisma.adminNotification.update({
      where: { id },
      data: { status: 'PUBLISHED', publishedAt: new Date(), sentCount: activeUsers },
    });
    await this.logAction(actorId, 'PUBLISH_NOTIFICATION', 'AdminNotification', id, null, { sentCount: activeUsers });
    this.remoteConfig.invalidateCache();
    return n;
  }

  async approveNotification(actorId: string, id: string, dispatchNow = true) {
    const existing = await this.prisma.adminNotification.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Notification not found');
    await this.prisma.adminNotification.update({
      where: { id },
      data: {
        approvalStatus: 'APPROVED',
        approvedByUserId: actorId,
        approvedAt: new Date(),
        rejectionReason: null,
        status: existing.channel === 'PUSH' ? 'DRAFT' : existing.status,
      },
    });
    await this.logAction(actorId, 'APPROVE_NOTIFICATION', 'AdminNotification', id, null, { dispatchNow });
    if (dispatchNow && existing.channel === 'PUSH') {
      const dispatchSummary = await this.pushService.dispatchNotification(id, { actorId });
      const fresh = await this.prisma.adminNotification.findUnique({ where: { id } });
      return { ...(fresh ?? existing), dispatchSummary };
    }
    return this.prisma.adminNotification.findUnique({ where: { id } });
  }

  async rejectNotification(actorId: string, id: string, reason = '') {
    const existing = await this.prisma.adminNotification.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Notification not found');
    const updated = await this.prisma.adminNotification.update({
      where: { id },
      data: {
        approvalStatus: 'REJECTED',
        status: 'REJECTED',
        rejectionReason: reason.trim(),
        approvedByUserId: actorId,
        approvedAt: new Date(),
      },
    });
    await this.logAction(actorId, 'REJECT_NOTIFICATION', 'AdminNotification', id, null, { reason });
    return updated;
  }

  async cancelNotificationHold(actorId: string, id: string) {
    const res = await this.prisma.adminNotification.updateMany({
      where: { id, status: { in: ['HOLD', 'SCHEDULED', 'PENDING_APPROVAL'] } },
      data: { status: 'CANCELLED', holdUntil: null },
    });
    if (res.count === 0) throw new BadRequestException('Campaign already dispatched or not cancellable.');
    await this.logAction(actorId, 'CANCEL_NOTIFICATION', 'AdminNotification', id);
    return { cancelled: true, id };
  }

  listSegments() {
    return this.prisma.notificationSegment.findMany({ orderBy: { updatedAt: 'desc' } });
  }

  async upsertSegment(actorId: string, dto: UpsertNotificationSegmentDto, id?: string) {
    const seg = id
      ? await this.prisma.notificationSegment.update({
          where: { id },
          data: { name: dto.name.trim(), description: (dto.description ?? '').trim(), rulesJson: dto.rulesJson as never },
        })
      : await this.prisma.notificationSegment.create({
          data: {
            name: dto.name.trim(),
            description: (dto.description ?? '').trim(),
            rulesJson: dto.rulesJson as never,
            createdByUserId: actorId,
          },
        });
    await this.logAction(actorId, 'UPSERT_SEGMENT', 'NotificationSegment', seg.id, null, { name: seg.name });
    return seg;
  }

  async deleteSegment(actorId: string, id: string) {
    await this.prisma.notificationSegment.delete({ where: { id } });
    await this.logAction(actorId, 'DELETE_SEGMENT', 'NotificationSegment', id);
    return { deleted: true };
  }

  async previewSegmentReach(dto: PreviewSegmentDto) {
    const res = await this.pushService.resolveSegmentDevices(dto.rulesJson as never, dto.category ?? 'MARKETING');
    return {
      eligibleUsers: res.eligibleUsers,
      eligibleDevices: res.eligibleDevices,
      optedOutExcluded: res.optedOutExcluded,
      byLanguage: res.byLanguage,
      byPlatform: res.byPlatform,
      byCity: res.byCity,
    };
  }

  listTemplates() {
    return this.prisma.notificationTemplate.findMany({ orderBy: { updatedAt: 'desc' } });
  }

  async upsertTemplate(actorId: string, dto: UpsertNotificationTemplateDto, id?: string) {
    this.remoteConfig.validateDestination(dto.ctaTarget);
    this.validateActions(dto.actionsJson);
    const tpl = id
      ? await this.prisma.notificationTemplate.update({
          where: { id },
          data: {
            name: dto.name.trim(),
            category: dto.category ?? 'MARKETING',
            language: dto.language ?? 'ALL',
            titleTemplate: dto.titleTemplate.trim(),
            bodyTemplate: dto.bodyTemplate.trim(),
            ctaTarget: dto.ctaTarget || null,
            imageUrl: dto.imageUrl?.trim() || null,
            actionsJson: (dto.actionsJson ?? null) as never,
            translationsJson: (dto.translationsJson ?? null) as never,
          },
        })
      : await this.prisma.notificationTemplate.create({
          data: {
            name: dto.name.trim(),
            category: dto.category ?? 'MARKETING',
            language: dto.language ?? 'ALL',
            titleTemplate: dto.titleTemplate.trim(),
            bodyTemplate: dto.bodyTemplate.trim(),
            ctaTarget: dto.ctaTarget || null,
            imageUrl: dto.imageUrl?.trim() || null,
            actionsJson: (dto.actionsJson ?? null) as never,
            translationsJson: (dto.translationsJson ?? null) as never,
            createdByUserId: actorId,
          },
        });
    await this.logAction(actorId, 'UPSERT_TEMPLATE', 'NotificationTemplate', tpl.id, null, { name: tpl.name });
    return tpl;
  }

  async deleteTemplate(actorId: string, id: string) {
    await this.prisma.notificationTemplate.delete({ where: { id } });
    await this.logAction(actorId, 'DELETE_TEMPLATE', 'NotificationTemplate', id);
    return { deleted: true };
  }

  getPushRateSettings() {
    return this.pushService.getRateSettings();
  }

  updatePushRateSettings(actorId: string, dto: UpdateRateSettingsDto) {
    return this.pushService.updateRateSettings(actorId, dto);
  }

  sendTestPush(actorId: string, dto: TestPushDto) {
    this.remoteConfig.validateDestination(dto.ctaTarget);
    this.validateActions(dto.actionsJson);
    return this.pushService.sendTestPush(actorId, dto);
  }

  notificationAnalytics(id: string) {
    return this.pushService.notificationAnalytics(id);
  }

  exportNotificationDeliveriesCsv(id: string) {
    return this.pushService.exportDeliveriesCsv(id);
  }

  listNotificationDeliveries(id: string) {
    return this.pushService.listDeliveries(id);
  }

  async retryFailedPush(actorId: string, id: string) {
    const dispatchSummary = await this.pushService.dispatchNotification(id, { retryFailedOnly: true, actorId });
    const fresh = await this.prisma.adminNotification.findUnique({ where: { id } });
    return { ...(fresh ?? {}), dispatchSummary };
  }

  devicesSummary() {
    return this.pushService.devicesSummary();
  }

  async deleteNotification(actorId: string, id: string) {
    await this.prisma.adminNotification.delete({ where: { id } });
    await this.logAction(actorId, 'DELETE_NOTIFICATION', 'AdminNotification', id);
    this.remoteConfig.invalidateCache();
    return { deleted: true };
  }

  async listPlans() {
    await this.remoteConfig.ensureSeedDefaults();
    return this.prisma.subscriptionPlanConfig.findMany({ orderBy: { monthlyPrice: 'asc' } });
  }

  async upsertPlan(actorId: string, dto: UpsertSubscriptionPlanDto) {
    const plan = await this.prisma.subscriptionPlanConfig.upsert({
      where: { code: dto.code },
      update: {
        name: dto.name,
        description: dto.description ?? '',
        monthlyPrice: dto.monthlyPrice,
        yearlyPrice: dto.yearlyPrice,
        trialDays: dto.trialDays ?? 14,
        featuresJson: dto.featuresJson as never,
        limitsJson: dto.limitsJson as never,
        isActive: dto.isActive ?? true,
      },
      create: {
        code: dto.code,
        name: dto.name,
        description: dto.description ?? '',
        monthlyPrice: dto.monthlyPrice,
        yearlyPrice: dto.yearlyPrice,
        trialDays: dto.trialDays ?? 14,
        featuresJson: dto.featuresJson as never,
        limitsJson: dto.limitsJson as never,
        isActive: dto.isActive ?? true,
      },
    });
    await this.logAction(actorId, 'UPSERT_PLAN', 'SubscriptionPlanConfig', plan.id, null, { code: dto.code });
    return plan;
  }

  async ensureDefaultRbacRoles() {
    for (const r of SYSTEM_ADMIN_ROLES) {
      await this.prisma.adminRoleDefinition.upsert({
        where: { code: r.code },
        update: {},
        create: {
          code: r.code,
          name: r.name,
          description: r.description,
          permissionsJson: [...r.permissions],
          isSystem: true,
        },
      });
    }
  }

  async listRbac() {
    await this.ensureDefaultRbacRoles();
    const [roles, assignments] = await Promise.all([
      this.prisma.adminRoleDefinition.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.adminRoleAssignment.findMany({ include: { role: true } }),
    ]);
    return { roles, assignments, availablePermissions: ALL_GRANULAR_PERMISSIONS };
  }

  async upsertRbacRole(actorId: string, dto: UpsertRbacRoleDto) {
    const code = dto.code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const role = await this.prisma.adminRoleDefinition.upsert({
      where: { code },
      update: { name: dto.name, description: dto.description ?? '', permissionsJson: dto.permissions },
      create: { code, name: dto.name, description: dto.description ?? '', permissionsJson: dto.permissions, isSystem: false },
    });
    await this.logAction(actorId, 'UPSERT_RBAC_ROLE', 'AdminRoleDefinition', role.id, null, { code });
    return role;
  }

  async assignRbacRole(actorId: string, dto: AssignRbacDto) {
    const rec = await this.prisma.adminRoleAssignment.upsert({
      where: { userId_roleId: { userId: dto.userId, roleId: dto.roleId } },
      update: {},
      create: { userId: dto.userId, roleId: dto.roleId },
    });
    await this.logAction(actorId, 'ASSIGN_RBAC_ROLE', 'AdminRoleAssignment', rec.id, null, dto);
    return rec;
  }

  // ---------------- User, Shop, Staff, Security & Backup Controls ----------------
  async updateUserProfile(actorId: string, userId: string, dto: AdminUpdateUserProfileDto) {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.displayName !== undefined ? { displayName: dto.displayName.trim() } : {}),
        ...(dto.firstName !== undefined ? { firstName: dto.firstName.trim() } : {}),
        ...(dto.lastName !== undefined ? { lastName: dto.lastName.trim() } : {}),
      },
      select: { id: true, email: true, phone: true, displayName: true, firstName: true, lastName: true, status: true },
    });
    await this.logAction(actorId, 'ADMIN_UPDATE_USER_PROFILE', 'User', userId, null, dto);
    return updated;
  }

  async revokeUserSessions(actorId: string, userId: string) {
    const res = await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.logAction(actorId, 'REVOKE_USER_SESSIONS', 'User', userId, null, { count: res.count });
    return { revokedCount: res.count };
  }

  async createBusinessAdmin(actorId: string, dto: AdminCreateShopDto) {
    const id = dto.ownerEmailOrPhone.trim();
    const owner = await this.prisma.user.findFirst({
      where: { OR: [{ email: id.toLowerCase() }, { phone: id }] },
    });
    if (!owner) throw new NotFoundException('Owner user not found');
    const biz = await this.prisma.$transaction(async (tx) => {
      const b = await tx.business.create({
        data: {
          name: dto.name.trim(),
          ownerUserId: owner.id,
          businessType: dto.businessType ?? 'grocery_kirana',
          city: dto.city,
        },
      });
      await tx.businessMember.create({ data: { businessId: b.id, userId: owner.id, role: 'OWNER' } });
      await tx.businessSetting.create({ data: { businessId: b.id } });
      return b;
    });
    await this.logAction(actorId, 'ADMIN_CREATE_SHOP', 'Business', biz.id, null, { name: biz.name, ownerId: owner.id });
    return biz;
  }

  async assignStaffMember(actorId: string, dto: AdminAssignStaffDto) {
    const id = dto.userEmailOrPhone.trim();
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ email: id.toLowerCase() }, { phone: id }] },
    });
    if (!user) throw new NotFoundException('Staff user not found');
    const m = await this.prisma.businessMember.upsert({
      where: { businessId_userId: { businessId: dto.businessId, userId: user.id } },
      update: { role: dto.role as never, isActive: true },
      create: { businessId: dto.businessId, userId: user.id, role: dto.role as never },
    });
    await this.logAction(actorId, 'ADMIN_ASSIGN_STAFF', 'BusinessMember', m.id, null, dto);
    return m;
  }

  async toggleStaffActive(actorId: string, memberId: string, isActive: boolean) {
    const m = await this.prisma.businessMember.update({
      where: { id: memberId },
      data: { isActive },
    });
    await this.logAction(actorId, 'ADMIN_TOGGLE_STAFF', 'BusinessMember', memberId, null, { isActive });
    return m;
  }

  async securitySummary() {
    const [activeSessions, recentLogins, auditLogs] = await Promise.all([
      this.prisma.refreshToken.findMany({
        where: { revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true, userId: true, ip: true, userAgent: true, createdAt: true, expiresAt: true, user: { select: { email: true, displayName: true, isSuperAdmin: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.auditLog.findMany({
        where: { action: 'LOGIN' },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    return {
      activeSessions,
      recentLogins,
      auditLogs: auditLogs.map((a) => ({
        ...a,
        before: redactSensitive(a.before),
        after: redactSensitive(a.after),
      })),
      webhookSecurity: {
        razorpaySecretConfigured: Boolean(this.config.get('RAZORPAY_WEBHOOK_SECRET')),
        whatsappSecretConfigured: Boolean(this.config.get('WHATSAPP_APP_SECRET')),
        firebaseProjectIdConfigured: Boolean(this.config.get('FIREBASE_PROJECT_ID')),
      },
    };
  }

  async revokeSessionById(actorId: string, sessionId: string) {
    await this.prisma.refreshToken.updateMany({ where: { id: sessionId }, data: { revokedAt: new Date() } });
    await this.logAction(actorId, 'REVOKE_SESSION', 'RefreshToken', sessionId);
    return { revoked: true };
  }

  async backupsStatus() {
    const [mediaBackups, dbStats, syncCount] = await Promise.all([
      this.prisma.mediaAsset.findMany({ where: { category: { in: ['DOC', 'BACKUP'] } }, orderBy: { createdAt: 'desc' }, take: 20 }),
      Promise.all([
        this.prisma.business.count(),
        this.prisma.sale.count(),
        this.prisma.customer.count(),
        this.prisma.product.count(),
      ]),
      this.prisma.syncOperation.count(),
    ]);
    return {
      provider: 'AWS RDS PostgreSQL (Encrypted gp3, Automated Daily Snapshots)',
      s3BucketConfigured: Boolean(this.bucket),
      mediaBackupAssets: mediaBackups,
      recordCounts: {
        businesses: dbStats[0],
        sales: dbStats[1],
        customers: dbStats[2],
        products: dbStats[3],
        syncOperations: syncCount,
      },
      checkedAt: new Date().toISOString(),
    };
  }

  // ---------------- Admin Media Library (Private S3 + Safe Public HTTPS Proxy) ----------------
  private buildPublicMediaUrl(id: string, fileName: string, category: string, reqHost?: string): string {
    if (!['NOTIFICATION_IMAGE', 'BANNER', 'AD_CREATIVE', 'LOGO', 'BACKGROUND', 'ICON', 'VIDEO'].includes(category)) {
      return '';
    }
    const configured = (this.config.get<string>('PUBLIC_API_BASE_URL') ?? '').trim().replace(/\/+$/, '');
    const nodeEnv = (this.config.get<string>('NODE_ENV') ?? 'development').toLowerCase();
    const apiBase =
      configured ||
      (nodeEnv === 'production'
        ? 'https://dukan-sathi-api.ds-worker-proxy.workers.dev/api/v1'
        : reqHost && !reqHost.includes('127.0.0.1') && !reqHost.includes('localhost')
          ? `https://${reqHost}/api/v1`
          : `http://${reqHost || '127.0.0.1:3000'}/api/v1`);
    const extMatch = fileName.toLowerCase().match(/\.(jpg|jpeg|png|webp|gif|mp4)$/);
    const ext = extMatch ? `.${extMatch[1]}` : '.png';
    return `${apiBase}/public/media/${id}${ext}`;
  }

  private assertMediaMagicBytes(buf: Buffer, contentType: string) {
    if (buf.length < 12) throw new BadRequestException('Media file is corrupted or too small.');
    const maxBytes = contentType === 'video/mp4' ? 25 * 1024 * 1024 : 10 * 1024 * 1024;
    if (buf.length > maxBytes) {
      throw new BadRequestException(`File exceeds maximum upload limit (${Math.round(maxBytes / (1024 * 1024))} MB).`);
    }
    if (contentType === 'image/jpeg') {
      if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
        throw new BadRequestException('File bytes do not match JPEG format.');
      }
    } else if (contentType === 'image/png') {
      if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
        throw new BadRequestException('File bytes do not match PNG format.');
      }
    } else if (contentType === 'image/webp') {
      if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
        throw new BadRequestException('File bytes do not match WEBP format.');
      }
    } else if (contentType === 'image/gif') {
      const hdr = buf.toString('ascii', 0, 6);
      if (hdr !== 'GIF87a' && hdr !== 'GIF89a') {
        throw new BadRequestException('File bytes do not match GIF format.');
      }
    } else if (contentType === 'video/mp4') {
      const box = buf.toString('ascii', 4, 8);
      if (box !== 'ftyp') {
        throw new BadRequestException('File bytes do not match MP4 container format.');
      }
    }
  }

  private async findAssetUsagesMap() {
    const [banners, ads, icons, notifs] = await Promise.all([
      this.prisma.notificationBanner.findMany({ select: { id: true, title: true, imageUrl: true, fallbackImageUrl: true } }),
      this.prisma.adCampaign.findMany({ select: { id: true, title: true, creativeUrl: true, fallbackImageUrl: true } }),
      this.prisma.dynamicIconConfig.findMany({ select: { iconKey: true, label: true, assetId: true, mediaUrl: true } }),
      this.prisma.adminNotification.findMany({ select: { id: true, title: true, imageUrl: true }, take: 200 }),
    ]);
    return (assetId: string): string[] => {
      const used: string[] = [];
      for (const b of banners) {
        if ((b.imageUrl && b.imageUrl.includes(assetId)) || (b.fallbackImageUrl && b.fallbackImageUrl.includes(assetId))) {
          used.push(`Banner: ${b.title}`);
        }
      }
      for (const a of ads) {
        if ((a.creativeUrl && a.creativeUrl.includes(assetId)) || (a.fallbackImageUrl && a.fallbackImageUrl.includes(assetId))) {
          used.push(`Ad: ${a.title}`);
        }
      }
      for (const ic of icons) {
        if (ic.assetId === assetId || (ic.mediaUrl && ic.mediaUrl.includes(assetId))) {
          used.push(`Icon: ${ic.label}`);
        }
      }
      for (const n of notifs) {
        if (n.imageUrl && n.imageUrl.includes(assetId)) {
          used.push(`Push: ${n.title}`);
        }
      }
      return used;
    };
  }

  async listMedia(category?: string, reqHost?: string) {
    const [rows, getUsedBy] = await Promise.all([
      this.prisma.mediaAsset.findMany({
        where: category ? { category } : {},
        orderBy: { createdAt: 'desc' },
        take: 250,
      }),
      this.findAssetUsagesMap(),
    ]);
    return rows.map((r) => {
      const usedBy = getUsedBy(r.id);
      return {
        ...r,
        publicUrl: this.buildPublicMediaUrl(r.id, r.fileName, r.category, reqHost),
        usageCount: usedBy.length,
        usedBy,
      };
    });
  }

  async presignAdminMediaUpload(dto: AdminPresignMediaDto) {
    if (!this.bucket) {
      throw new ServiceUnavailableException('AWS S3 storage is not configured (set S3_BUCKET).');
    }
    const clean = dto.fileName.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
    if (!clean) throw new BadRequestException('Invalid fileName');
    const key = `admin-media/${dto.category.toLowerCase()}/${Date.now()}_${clean}`;
    const uploadUrl = await this.signer.getUploadUrl(this.bucket, key, dto.contentType);
    return { bucket: this.bucket, key, uploadUrl, expiresInSeconds: 300 };
  }

  async confirmMediaUpload(actorId: string, dto: ConfirmMediaDto, reqHost?: string) {
    const duplicate = dto.sha256
      ? await this.prisma.mediaAsset.findFirst({ where: { sha256: dto.sha256 } })
      : null;
    const asset = await this.prisma.mediaAsset.create({
      data: {
        key: dto.key,
        bucket: this.bucket || 'local',
        fileName: dto.fileName,
        title: dto.fileName,
        category: dto.category,
        contentType: dto.contentType,
        sizeBytes: dto.sizeBytes ?? 0,
        widthPx: dto.widthPx ?? null,
        heightPx: dto.heightPx ?? null,
        durationMs: dto.durationMs ?? null,
        sha256: dto.sha256 ?? '',
        tagsJson: (dto.tags ?? []) as never,
        uploadedByUserId: actorId,
      },
    });
    const publicUrl = this.buildPublicMediaUrl(asset.id, asset.fileName, asset.category, reqHost);
    const downloadUrl = this.bucket ? await this.signer.getDownloadUrl(this.bucket, dto.key) : '';
    await this.logAction(actorId, 'UPLOAD_MEDIA_ASSET', 'MediaAsset', asset.id, null, { key: dto.key, category: dto.category });
    return {
      ...asset,
      publicUrl,
      downloadUrl,
      duplicateWarning: duplicate ? `Identical file already exists (${duplicate.fileName}). Saved cleanly without removing existing.` : null,
    };
  }

  async uploadBase64Media(actorId: string, dto: UploadBase64MediaDto, reqHost?: string) {
    if (!this.bucket) {
      throw new ServiceUnavailableException('AWS S3 storage is not configured (set S3_BUCKET).');
    }
    const stripped = dto.base64Data.includes(',') ? dto.base64Data.split(',').pop() ?? '' : dto.base64Data;
    const buf = Buffer.from(stripped.trim(), 'base64');
    this.assertMediaMagicBytes(buf, dto.contentType);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const duplicate = await this.prisma.mediaAsset.findFirst({ where: { sha256 } });

    const clean = dto.fileName.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '') || 'media.bin';
    const key = `admin-media/${dto.category.toLowerCase()}/${Date.now()}_${clean}`;
    await this.signer.putObjectBytes(this.bucket, key, buf, dto.contentType);

    const asset = await this.prisma.mediaAsset.create({
      data: {
        key,
        bucket: this.bucket,
        fileName: clean,
        title: clean,
        category: dto.category,
        contentType: dto.contentType,
        sizeBytes: buf.length,
        widthPx: dto.widthPx ?? null,
        heightPx: dto.heightPx ?? null,
        durationMs: dto.durationMs ?? null,
        sha256,
        tagsJson: (dto.tags ?? []) as never,
        uploadedByUserId: actorId,
      },
    });
    const publicUrl = this.buildPublicMediaUrl(asset.id, asset.fileName, asset.category, reqHost);
    const downloadUrl = await this.signer.getDownloadUrl(this.bucket, key);
    await this.logAction(actorId, 'UPLOAD_MEDIA_ASSET', 'MediaAsset', asset.id, null, {
      key,
      category: dto.category,
      sizeBytes: buf.length,
    });
    return {
      ...asset,
      publicUrl,
      downloadUrl,
      duplicateWarning: duplicate ? `Identical file already exists (${duplicate.fileName}).` : null,
    };
  }

  async renameMedia(actorId: string, id: string, dto: RenameMediaDto) {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException('Media asset not found');
    const updated = await this.prisma.mediaAsset.update({
      where: { id },
      data: {
        ...(dto.title ? { title: dto.title.trim() } : {}),
        ...(dto.fileName ? { fileName: dto.fileName.trim().replace(/[^A-Za-z0-9._-]/g, '_') } : {}),
      },
    });
    await this.logAction(actorId, 'RENAME_MEDIA_ASSET', 'MediaAsset', id, null, { title: updated.title, fileName: updated.fileName });
    return updated;
  }

  async replaceMediaBase64(actorId: string, id: string, dto: UploadBase64MediaDto, reqHost?: string) {
    if (!this.bucket) throw new ServiceUnavailableException('AWS S3 storage is not configured (set S3_BUCKET).');
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException('Media asset not found');
    const stripped = dto.base64Data.includes(',') ? dto.base64Data.split(',').pop() ?? '' : dto.base64Data;
    const buf = Buffer.from(stripped.trim(), 'base64');
    this.assertMediaMagicBytes(buf, dto.contentType);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

    await this.signer.putObjectBytes(this.bucket, asset.key, buf, dto.contentType);
    const updated = await this.prisma.mediaAsset.update({
      where: { id },
      data: {
        fileName: dto.fileName.replace(/[^A-Za-z0-9._-]/g, '_') || asset.fileName,
        contentType: dto.contentType,
        sizeBytes: buf.length,
        widthPx: dto.widthPx ?? asset.widthPx,
        heightPx: dto.heightPx ?? asset.heightPx,
        durationMs: dto.durationMs ?? asset.durationMs,
        sha256,
      },
    });
    this.remoteConfig.invalidateCache();
    await this.logAction(actorId, 'REPLACE_MEDIA_ASSET', 'MediaAsset', id, null, { sizeBytes: buf.length });
    return {
      ...updated,
      publicUrl: this.buildPublicMediaUrl(updated.id, updated.fileName, updated.category, reqHost),
    };
  }

  async validateNotificationImageUrl(rawUrl: string) {
    const clean = (rawUrl ?? '').trim();
    if (!clean) {
      return { valid: false, reachable: false, error: 'Image URL is empty.' };
    }
    let parsed: URL;
    try {
      parsed = new URL(clean);
    } catch {
      return { valid: false, reachable: false, error: 'Invalid URL format.' };
    }
    if (parsed.protocol !== 'https:') {
      return { valid: false, reachable: false, error: 'Image URL must use HTTPS for Android FCM and Play Services.' };
    }
    if (/^(localhost|127\.0\.0\.1|10\.|192\.168\.)/i.test(parsed.hostname)) {
      return { valid: false, reachable: false, error: 'Localhost/private IP URLs cannot be fetched by FCM or Android devices.' };
    }

    try {
      const resp = await fetch(clean, { method: 'GET', signal: AbortSignal.timeout(5000) });
      const ct = (resp.headers.get('content-type') ?? '').toLowerCase();
      if (!resp.ok) {
        return { valid: true, reachable: false, error: `Server returned HTTP ${resp.status} when fetching image.` };
      }
      if (!ct.startsWith('image/')) {
        return { valid: true, reachable: false, error: `URL returned "${ct || 'unknown'}" instead of an image MIME type.` };
      }
      const lenHeader = Number(resp.headers.get('content-length') ?? 0);
      const buf = lenHeader > 0 ? null : Buffer.from(await resp.arrayBuffer());
      const sizeBytes = lenHeader > 0 ? lenHeader : (buf?.length ?? 0);
      return {
        valid: true,
        reachable: true,
        contentType: ct,
        sizeBytes,
        fcmSizeWarning: sizeBytes > 1024 * 1024 ? 'Image exceeds 1 MB; Android FCM recommends <= 1 MB for reliable delivery.' : null,
      };
    } catch (err) {
      return {
        valid: true,
        reachable: false,
        error: `Image could not be fetched from server: ${err instanceof Error ? err.message : 'Timeout/Network error'}`,
      };
    }
  }

  async presignAdminMediaDownload(id: string) {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException('Media asset not found');
    const downloadUrl = this.bucket ? await this.signer.getDownloadUrl(this.bucket, asset.key) : '';
    return { ...asset, downloadUrl };
  }

  async deleteMedia(actorId: string, id: string) {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException('Media asset not found');
    const getUsedBy = await this.findAssetUsagesMap();
    const usedBy = getUsedBy(id);
    if (usedBy.length > 0) {
      throw new ConflictException(`Cannot delete asset in use by: ${usedBy.slice(0, 3).join(', ')}`);
    }
    if (this.bucket && asset.bucket === this.bucket) {
      try {
        await this.signer.deleteObject(this.bucket, asset.key);
      } catch (_) {}
    }
    await this.prisma.mediaAsset.delete({ where: { id } });
    await this.logAction(actorId, 'DELETE_MEDIA_ASSET', 'MediaAsset', id, { key: asset.key });
    return { deleted: true };
  }
}

@Controller('admin')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
export class AdminControlController {
  constructor(private readonly svc: AdminControlService) {}

  @Get('analytics')
  analytics(@Query('days') days?: string) {
    return this.svc.analytics(days ? Number(days) : 30);
  }

  @Get('export/:entity')
  async exportCsv(@Param('entity') entity: string, @Res() res: { setHeader: (k: string, v: string) => void; send: (b: string) => void }) {
    const csv = await this.svc.exportCsv(entity);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="dukan-saathi-${entity}.csv"`);
    res.send(csv);
  }

  // Remote UI Builder & Navigation
  @Get('remote-config')
  listConfigs() {
    return this.svc.listRemoteConfigs();
  }

  @Post('remote-config/draft')
  saveDraft(@CurrentUser() actor: AuthenticatedUser, @Body() dto: SaveRemoteDraftDto) {
    return this.svc.saveRemoteDraft(actor.userId, dto);
  }

  @Post('remote-config/publish/:id')
  publishRevision(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.publishRevision(actor.userId, id);
  }

  @Post('remote-config/rollback/:id')
  rollbackRevision(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.rollbackRevision(actor.userId, id);
  }

  @Post('features/emergency-kill-switch')
  killSwitch(@CurrentUser() actor: AuthenticatedUser, @Body() dto: EmergencyKillSwitchDto) {
    return this.svc.setEmergencyKillSwitch(actor.userId, dto);
  }

  // Dynamic Pages
  @Get('pages')
  pages() {
    return this.svc.listPages();
  }

  @Post('pages')
  createPage(@CurrentUser() actor: AuthenticatedUser, @Body() dto: UpsertPageDto) {
    return this.svc.upsertPage(actor.userId, dto);
  }

  @Put('pages/:id')
  updatePage(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpsertPageDto) {
    return this.svc.upsertPage(actor.userId, dto, id);
  }

  @Post('pages/:id/duplicate')
  duplicatePage(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.duplicatePage(actor.userId, id);
  }

  @Delete('pages/:id')
  deletePage(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.deletePage(actor.userId, id);
  }

  // Ads & Placements
  @Get('ads')
  ads() {
    return this.svc.listAds();
  }

  @Get('ads/ab-analytics')
  adAbAnalytics() {
    return this.svc.getAdAbAnalytics();
  }

  @Post('ads')
  createAd(@CurrentUser() actor: AuthenticatedUser, @Body() dto: UpsertAdCampaignDto) {
    return this.svc.upsertAd(actor.userId, dto);
  }

  @Put('ads/:id')
  updateAd(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpsertAdCampaignDto) {
    return this.svc.upsertAd(actor.userId, dto, id);
  }

  @Delete('ads/:id')
  deleteAd(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.deleteAd(actor.userId, id);
  }

  @Get('ad-placements')
  placements() {
    return this.svc.listPlacements();
  }

  @Post('ad-placements')
  upsertPlacement(@CurrentUser() actor: AuthenticatedUser, @Body() dto: UpsertAdPlacementDto) {
    return this.svc.upsertPlacement(actor.userId, dto);
  }

  @Delete('ad-placements/:id')
  deletePlacement(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.deletePlacement(actor.userId, id);
  }

  @Get('ads/master-switch')
  masterAdSwitch() {
    return this.svc.getMasterAdSwitch();
  }

  @Post('ads/master-switch')
  setMasterAdSwitch(@CurrentUser() actor: AuthenticatedUser, @Body() dto: MasterAdSwitchDto) {
    return this.svc.setMasterAdSwitch(actor.userId, dto.enabled);
  }

  // Marketing Campaigns
  @Get('campaigns')
  campaigns() {
    return this.svc.listCampaigns();
  }

  @Post('campaigns')
  createCampaign(@CurrentUser() actor: AuthenticatedUser, @Body() dto: UpsertMarketingCampaignDto) {
    return this.svc.upsertCampaign(actor.userId, dto);
  }

  @Put('campaigns/:id')
  updateCampaign(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpsertMarketingCampaignDto) {
    return this.svc.upsertCampaign(actor.userId, dto, id);
  }

  @Patch('campaigns/:id/status')
  campaignStatus(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Query('status') status: string) {
    return this.svc.setCampaignStatus(actor.userId, id, status || 'ACTIVE');
  }

  @Delete('campaigns/:id')
  deleteCampaign(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.deleteCampaign(actor.userId, id);
  }

  // Dynamic GIF Icon Manager
  @Get('icons')
  dynamicIcons() {
    return this.svc.listDynamicIcons();
  }

  @Post('icons')
  createDynamicIcon(@CurrentUser() actor: AuthenticatedUser, @Body() dto: CreateDynamicIconDto) {
    return this.svc.createDynamicIcon(actor.userId, dto);
  }

  @Post('icons/global-animation')
  setGlobalIconAnimation(@CurrentUser() actor: AuthenticatedUser, @Body() dto: ToggleGlobalIconAnimDto) {
    return this.svc.setGlobalAnimatedIcons(actor.userId, dto.enabled);
  }

  @Put('icons/:iconKey')
  upsertDynamicIcon(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('iconKey') iconKey: string,
    @Body() dto: UpsertDynamicIconDto,
  ) {
    return this.svc.upsertDynamicIcon(actor.userId, iconKey, dto);
  }

  @Post('icons/:iconKey/restore')
  restoreDynamicIcon(@CurrentUser() actor: AuthenticatedUser, @Param('iconKey') iconKey: string) {
    return this.svc.restoreDynamicIcon(actor.userId, iconKey);
  }

  @Get('icons/:iconKey/history')
  dynamicIconHistory(@Param('iconKey') iconKey: string) {
    return this.svc.listDynamicIconHistory(iconKey);
  }

  @Get('media-analytics')
  mediaAnalytics(@Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.getMediaAnalytics(from, to);
  }

  // Themes
  @Get('themes')
  themes() {
    return this.svc.listThemes();
  }

  @Post('themes')
  createTheme(@CurrentUser() actor: AuthenticatedUser, @Body() dto: UpsertThemeDto) {
    return this.svc.upsertTheme(actor.userId, dto);
  }

  @Put('themes/:id')
  updateTheme(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpsertThemeDto) {
    return this.svc.upsertTheme(actor.userId, dto, id);
  }

  @Post('themes/:id/publish')
  publishTheme(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.publishTheme(actor.userId, id);
  }

  @Post('themes/:id/duplicate')
  duplicateTheme(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.duplicateTheme(actor.userId, id);
  }

  @Delete('themes/:id')
  deleteTheme(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.deleteTheme(actor.userId, id);
  }

  // CMS
  @Get('cms')
  cms() {
    return this.svc.listCms();
  }

  @Post('cms')
  upsertCms(@CurrentUser() actor: AuthenticatedUser, @Body() dto: UpsertCmsDto) {
    return this.svc.upsertCms(actor.userId, dto);
  }

  @Delete('cms/:id')
  deleteCms(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.deleteCms(actor.userId, id);
  }

  // Notifications, Segments, Templates, Safeguards & Analytics
  @Get('notifications')
  notifications() {
    return this.svc.listNotifications();
  }

  @Get('notifications/devices/summary')
  devicesSummary() {
    return this.svc.devicesSummary();
  }

  @Get('notifications/segments')
  segments() {
    return this.svc.listSegments();
  }

  @Post('notifications/segments')
  createSegment(@CurrentUser() actor: AuthenticatedUser, @Body() dto: UpsertNotificationSegmentDto) {
    return this.svc.upsertSegment(actor.userId, dto);
  }

  @Put('notifications/segments/:id')
  updateSegment(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpsertNotificationSegmentDto) {
    return this.svc.upsertSegment(actor.userId, dto, id);
  }

  @Delete('notifications/segments/:id')
  deleteSegment(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.deleteSegment(actor.userId, id);
  }

  @Post('notifications/segments/preview')
  previewSegment(@Body() dto: PreviewSegmentDto) {
    return this.svc.previewSegmentReach(dto);
  }

  @Get('notifications/templates')
  templates() {
    return this.svc.listTemplates();
  }

  @Post('notifications/templates')
  createTemplate(@CurrentUser() actor: AuthenticatedUser, @Body() dto: UpsertNotificationTemplateDto) {
    return this.svc.upsertTemplate(actor.userId, dto);
  }

  @Delete('notifications/templates/:id')
  deleteTemplate(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.deleteTemplate(actor.userId, id);
  }

  @Get('notifications/settings')
  pushSettings() {
    return this.svc.getPushRateSettings();
  }

  @Put('notifications/settings')
  updatePushSettings(@CurrentUser() actor: AuthenticatedUser, @Body() dto: UpdateRateSettingsDto) {
    return this.svc.updatePushRateSettings(actor.userId, dto);
  }

  @Post('notifications/test-send')
  testSendPush(@CurrentUser() actor: AuthenticatedUser, @Body() dto: TestPushDto) {
    return this.svc.sendTestPush(actor.userId, dto);
  }

  @Post('notifications/validate-image')
  validateNotificationImage(@Body() dto: ValidateImageUrlDto) {
    return this.svc.validateNotificationImageUrl(dto.url);
  }

  @Post('notifications')
  createNotification(
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: { adminCanApprovePush?: boolean },
    @Body() dto: UpsertAdminNotificationDto,
  ) {
    return this.svc.upsertNotification(actor.userId, dto, undefined, req.adminCanApprovePush !== false);
  }

  @Put('notifications/:id')
  updateNotification(
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: { adminCanApprovePush?: boolean },
    @Param('id') id: string,
    @Body() dto: UpsertAdminNotificationDto,
  ) {
    return this.svc.upsertNotification(actor.userId, dto, id, req.adminCanApprovePush !== false);
  }

  @Post('notifications/:id/publish')
  publishNotification(
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: { adminCanApprovePush?: boolean },
    @Param('id') id: string,
  ) {
    return this.svc.publishNotification(actor.userId, id, req.adminCanApprovePush !== false);
  }

  @Post('notifications/:id/approve')
  approveNotification(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Query('dispatch') dispatch?: string) {
    return this.svc.approveNotification(actor.userId, id, dispatch !== 'false');
  }

  @Post('notifications/:id/reject')
  rejectNotification(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: RejectNotificationDto) {
    return this.svc.rejectNotification(actor.userId, id, dto?.reason ?? '');
  }

  @Post('notifications/:id/cancel')
  cancelNotificationHold(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.cancelNotificationHold(actor.userId, id);
  }

  @Delete('notifications/:id')
  deleteNotification(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.deleteNotification(actor.userId, id);
  }

  @Get('notifications/:id/deliveries')
  notificationDeliveries(@Param('id') id: string) {
    return this.svc.listNotificationDeliveries(id);
  }

  @Get('notifications/:id/analytics')
  notificationAnalytics(@Param('id') id: string) {
    return this.svc.notificationAnalytics(id);
  }

  @Get('notifications/:id/export.csv')
  async exportNotificationCsv(
    @Param('id') id: string,
    @Res() res: { setHeader: (k: string, v: string) => void; send: (b: string) => void },
  ) {
    const csv = await this.svc.exportNotificationDeliveriesCsv(id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="notification_${id}_deliveries.csv"`);
    res.send(csv);
  }

  @Post('notifications/:id/retry')
  retryNotification(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.retryFailedPush(actor.userId, id);
  }

  // Subscription Plans & RBAC
  @Get('plans')
  plans() {
    return this.svc.listPlans();
  }

  @Post('plans')
  upsertPlan(@CurrentUser() actor: AuthenticatedUser, @Body() dto: UpsertSubscriptionPlanDto) {
    return this.svc.upsertPlan(actor.userId, dto);
  }

  @Get('rbac')
  rbac() {
    return this.svc.listRbac();
  }

  @Post('rbac/roles')
  upsertRole(@CurrentUser() actor: AuthenticatedUser, @Body() dto: UpsertRbacRoleDto) {
    return this.svc.upsertRbacRole(actor.userId, dto);
  }

  @Post('rbac/assign')
  assignRole(@CurrentUser() actor: AuthenticatedUser, @Body() dto: AssignRbacDto) {
    return this.svc.assignRbacRole(actor.userId, dto);
  }

  // Users, Shops, Staff, Security & Backups
  @Patch('users/:id/profile')
  updateUserProfile(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: AdminUpdateUserProfileDto) {
    return this.svc.updateUserProfile(actor.userId, id, dto);
  }

  @Post('users/:id/revoke-sessions')
  revokeUserSessions(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.revokeUserSessions(actor.userId, id);
  }

  @Post('businesses')
  createShop(@CurrentUser() actor: AuthenticatedUser, @Body() dto: AdminCreateShopDto) {
    return this.svc.createBusinessAdmin(actor.userId, dto);
  }

  @Post('staff')
  assignStaff(@CurrentUser() actor: AuthenticatedUser, @Body() dto: AdminAssignStaffDto) {
    return this.svc.assignStaffMember(actor.userId, dto);
  }

  @Patch('staff/:id/status')
  toggleStaff(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Query('active') active: string) {
    return this.svc.toggleStaffActive(actor.userId, id, active === 'true');
  }

  @Get('security/summary')
  securitySummary() {
    return this.svc.securitySummary();
  }

  @Post('security/sessions/:id/revoke')
  revokeSession(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.revokeSessionById(actor.userId, id);
  }

  @Get('backups/status')
  backupsStatus() {
    return this.svc.backupsStatus();
  }

  // Admin Media Library (S3)
  @Get('media')
  listMedia(@Query('category') category?: string, @Req() req?: { headers?: Record<string, string> }) {
    return this.svc.listMedia(category, req?.headers?.host);
  }

  @Post('media/presign-upload')
  presignUpload(@Body() dto: AdminPresignMediaDto) {
    return this.svc.presignAdminMediaUpload(dto);
  }

  @Post('media/upload-base64')
  uploadBase64(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: UploadBase64MediaDto,
    @Req() req?: { headers?: Record<string, string> },
  ) {
    return this.svc.uploadBase64Media(actor.userId, dto, req?.headers?.host);
  }

  @Post('media/confirm')
  confirmMedia(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: ConfirmMediaDto,
    @Req() req?: { headers?: Record<string, string> },
  ) {
    return this.svc.confirmMediaUpload(actor.userId, dto, req?.headers?.host);
  }

  @Post('media/:id/presign-download')
  presignDownload(@Param('id') id: string) {
    return this.svc.presignAdminMediaDownload(id);
  }

  @Patch('media/:id')
  renameMedia(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string, @Body() dto: RenameMediaDto) {
    return this.svc.renameMedia(actor.userId, id, dto);
  }

  @Post('media/:id/replace-base64')
  replaceMediaBase64(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UploadBase64MediaDto,
    @Req() req?: { headers?: Record<string, string> },
  ) {
    return this.svc.replaceMediaBase64(actor.userId, id, dto, req?.headers?.host);
  }

  @Delete('media/:id')
  deleteMedia(@CurrentUser() actor: AuthenticatedUser, @Param('id') id: string) {
    return this.svc.deleteMedia(actor.userId, id);
  }
}

@Module({
  imports: [RemoteConfigModule, MediaModule, NotificationsModule],
  controllers: [AdminControlController],
  providers: [AdminControlService, SuperAdminGuard],
  exports: [AdminControlService],
})
export class AdminControlModule {}
