import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Patch,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { IsBoolean, IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { getMessaging, Message } from 'firebase-admin/messaging';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import { AuthModule } from '../auth/auth.module';
import { FirebaseService } from '../auth/firebase.service';

const PERMANENT_TOKEN_ERRORS = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/mismatched-credential',
]);

const TRANSIENT_FCM_ERRORS = new Set([
  'messaging/internal-error',
  'messaging/server-unavailable',
  'messaging/quota-exceeded',
  'messaging/unknown-error',
  'unavailable',
]);

export function maskPushToken(token: string): string {
  const clean = token.trim();
  if (clean.length <= 10) return '***';
  return `...${clean.slice(-8)}`;
}

export interface PushActionButton {
  label: string;
  destination: string;
}

export interface FcmSendItem {
  token: string;
  success: boolean;
  messageId?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface FcmDispatchPayload {
  notificationId: string;
  title: string;
  body: string;
  priority: string;
  language: string;
  channel: string;
  ctaTarget?: string;
  imageUrl?: string;
  actions?: PushActionButton[];
  abVariant?: string;
  syncInApp?: boolean;
}

export interface FcmPersonalMessage {
  token: string;
  notificationId: string;
  title: string;
  body: string;
  priority: string;
  language: string;
  channel: string;
  ctaTarget?: string;
  imageUrl?: string;
  actions?: PushActionButton[];
  abVariant?: string;
  syncInApp?: boolean;
}

export abstract class FcmSender {
  abstract isReady(): boolean;
  abstract sendMulticast(tokens: string[], payload: FcmDispatchPayload): Promise<FcmSendItem[]>;
  async sendPersonalizedBatch(messages: FcmPersonalMessage[]): Promise<FcmSendItem[]> {
    if (messages.length === 0) return [];
    const first = messages[0];
    return this.sendMulticast(
      messages.map((m) => m.token),
      {
        notificationId: first.notificationId,
        title: first.title,
        body: first.body,
        priority: first.priority,
        language: first.language,
        channel: first.channel,
        ctaTarget: first.ctaTarget,
        imageUrl: first.imageUrl,
        actions: first.actions,
        abVariant: first.abVariant,
        syncInApp: first.syncInApp,
      },
    );
  }
}

@Injectable()
export class FirebaseAdminFcmSender extends FcmSender {
  constructor(private readonly firebase: FirebaseService) {
    super();
  }

  isReady(): boolean {
    return this.firebase.hasAdminCredential;
  }

  private buildMessage(m: FcmPersonalMessage): Message {
    const isHigh = m.priority === 'URGENT' || m.priority === 'HIGH';
    const imageUrl = (m.imageUrl ?? '').trim();
    const actions = Array.isArray(m.actions) ? m.actions.slice(0, 2) : [];
    return {
      token: m.token,
      notification: {
        title: m.title,
        body: m.body,
        ...(imageUrl ? { imageUrl } : {}),
      },
      data: {
        notificationId: m.notificationId,
        title: m.title,
        body: m.body,
        channel: m.channel,
        priority: m.priority,
        language: m.language,
        ctaTarget: m.ctaTarget ?? '/notifications',
        abVariant: m.abVariant ?? 'A',
        syncInApp: m.syncInApp ? 'true' : 'false',
        ...(imageUrl ? { imageUrl } : {}),
        ...(actions.length > 0 ? { actionsJson: JSON.stringify(actions) } : {}),
        click_action: 'FLUTTER_NOTIFICATION_CLICK',
      },
      android: {
        priority: isHigh ? 'high' : 'normal',
        notification: {
          channelId: 'dukan_sathi_high_importance',
          sound: 'default',
          clickAction: 'FLUTTER_NOTIFICATION_CLICK',
          ...(imageUrl ? { imageUrl } : {}),
        },
      },
      ...(imageUrl ? { apns: { payload: { aps: { 'mutable-content': 1 } }, fcmOptions: { imageUrl } } } : {}),
    };
  }

  async sendPersonalizedBatch(messages: FcmPersonalMessage[]): Promise<FcmSendItem[]> {
    const app = this.firebase.getApp();
    if (!app || !this.firebase.hasAdminCredential) {
      throw new ServiceUnavailableException(
        'Firebase Admin SDK messaging credentials are not configured on backend.',
      );
    }
    const fcmMessages = messages.map((m) => this.buildMessage(m));
    const res = await getMessaging(app).sendEach(fcmMessages);
    return res.responses.map((r, idx) => ({
      token: messages[idx].token,
      success: r.success,
      messageId: r.messageId,
      errorCode: r.error?.code,
      errorMessage: r.error?.message,
    }));
  }

  async sendMulticast(tokens: string[], payload: FcmDispatchPayload): Promise<FcmSendItem[]> {
    return this.sendPersonalizedBatch(tokens.map((token) => ({ ...payload, token })));
  }
}

export class RegisterDeviceDto {
  @IsString()
  @MinLength(20)
  token: string;

  @IsOptional()
  @IsEnum(['ANDROID', 'IOS', 'WEB'])
  platform?: 'ANDROID' | 'IOS' | 'WEB';

  @IsOptional()
  @IsString()
  deviceId?: string;

  @IsOptional()
  @IsString()
  deviceName?: string;

  @IsOptional()
  @IsString()
  appVersion?: string;

  @IsOptional()
  @IsString()
  language?: string;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @IsString()
  city?: string;
}

export class UnregisterDeviceDto {
  @IsString()
  @MinLength(20)
  token: string;
}

export class UpdateNotificationPrefsDto {
  @IsOptional()
  @IsBoolean()
  notifyMarketing?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyAlerts?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyUpdates?: boolean;

  @IsOptional()
  @IsBoolean()
  notifyBilling?: boolean;

  @IsOptional()
  @IsString()
  timezone?: string;
}

export class TrackNotificationEventDto {
  @IsString()
  notificationId: string;

  @IsEnum(['DELIVERED', 'OPENED', 'CLICKED', 'CONVERTED', 'IMAGE_RENDERED', 'IMAGE_FAILED'])
  event: 'DELIVERED' | 'OPENED' | 'CLICKED' | 'CONVERTED' | 'IMAGE_RENDERED' | 'IMAGE_FAILED';

  @IsOptional()
  @IsString()
  deviceToken?: string;

  @IsOptional()
  @IsString()
  abVariant?: string;

  @IsOptional()
  @IsString()
  channel?: string;

  @IsOptional()
  @IsString()
  imageError?: string;
}

export interface PushDispatchSummary {
  notificationId: string;
  status: string;
  eligibleDevices: number;
  attemptedDevices: number;
  deferredQuietDevices: number;
  sentCount: number;
  failureCount: number;
  deactivatedTokens: number;
  skippedDuplicateDevices: number;
  optedOutExcluded: number;
  retryAttempts: number;
  lastError: string;
}

export interface SegmentRulesInput {
  plan?: string;
  plans?: string[];
  role?: string;
  language?: string;
  languages?: string[];
  platform?: string;
  platforms?: string[];
  city?: string;
  cities?: string[];
  activityStatus?: string; // ALL | ACTIVE_7D | INACTIVE_7D | INACTIVE_30D | NEW_7D
  userIds?: string[];
  userEmail?: string;
  category?: string;
}

export function sanitizeTimezone(tz?: string | null): string {
  const raw = (tz ?? '').trim();
  if (!raw) return 'Asia/Kolkata';
  try {
    Intl.DateTimeFormat('en-US', { timeZone: raw }).format(new Date());
    return raw;
  } catch {
    return 'Asia/Kolkata';
  }
}

export function getLocalClockParts(tz: string, refDate = new Date()): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const safeTz = sanitizeTimezone(tz);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(refDate);
  const getNum = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: getNum('year'),
    month: getNum('month'),
    day: getNum('day'),
    hour: getNum('hour') % 24,
    minute: getNum('minute'),
  };
}

export function isHourInQuietWindow(hour: number, quietStart: number, quietEnd: number): boolean {
  if (quietStart === quietEnd) return false;
  if (quietStart > quietEnd) {
    return hour >= quietStart || hour < quietEnd;
  }
  return hour >= quietStart && hour < quietEnd;
}

/** Finds next UTC instant at which wall-clock in `tz` equals targetHour:targetMinute. */
export function computeNextWallClockUtc(
  tz: string,
  targetHour: number,
  targetMinute: number,
  refDate = new Date(),
): Date {
  const safeTz = sanitizeTimezone(tz);
  // Step forward in 15-minute increments over max 48h to match wall-clock accurately across DST/half-hour offsets (e.g. IST +05:30).
  const startMs = Math.ceil(refDate.getTime() / 60_000) * 60_000;
  for (let addMin = 0; addMin <= 48 * 60; addMin += 15) {
    const candidate = new Date(startMs + addMin * 60_000);
    const local = getLocalClockParts(safeTz, candidate);
    if (local.hour === targetHour && Math.abs(local.minute - targetMinute) < 15) {
      return candidate;
    }
  }
  return new Date(refDate.getTime() + 8 * 3600_000);
}

export function renderPersonalizationTokens(
  template: string,
  ctx: {
    firstName?: string;
    name?: string;
    shopName?: string;
    city?: string;
    plan?: string;
    lastOrder?: string;
    lastOrderAmount?: string;
    lastOrderDate?: string;
  },
): string {
  const map: Record<string, string> = {
    firstname: ctx.firstName || 'Merchant',
    name: ctx.name || ctx.firstName || 'Merchant',
    shopname: ctx.shopName || 'your shop',
    city: ctx.city || 'your city',
    plan: ctx.plan || 'FREE',
    lastorder: ctx.lastOrder || '₹0',
    lastorderamount: ctx.lastOrderAmount || ctx.lastOrder || '₹0',
    lastorderdate: ctx.lastOrderDate || '',
  };
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (full, key: string) => {
    const val = map[key.toLowerCase()];
    return val !== undefined ? val : full;
  });
}

@Injectable()
export class PushNotificationsService {
  private readonly logger = new Logger(PushNotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: FcmSender,
  ) {}

  async getRateSettings() {
    const existing = await this.prisma.notificationRateSettings.findUnique({ where: { id: 'default' } });
    if (existing) return existing;
    return this.prisma.notificationRateSettings.create({
      data: { id: 'default' },
    });
  }

  async updateRateSettings(
    actorId: string,
    patch: Partial<{
      maxPerHour: number;
      maxCampaignsPerHour: number;
      quietStartHour: number;
      quietEndHour: number;
      requireApprovalForUrgent: boolean;
      undoHoldSeconds: number;
    }>,
  ) {
    await this.getRateSettings();
    const updated = await this.prisma.notificationRateSettings.update({
      where: { id: 'default' },
      data: {
        ...(patch.maxPerHour !== undefined ? { maxPerHour: Math.max(1, patch.maxPerHour) } : {}),
        ...(patch.maxCampaignsPerHour !== undefined ? { maxCampaignsPerHour: Math.max(1, patch.maxCampaignsPerHour) } : {}),
        ...(patch.quietStartHour !== undefined ? { quietStartHour: Math.min(23, Math.max(0, patch.quietStartHour)) } : {}),
        ...(patch.quietEndHour !== undefined ? { quietEndHour: Math.min(23, Math.max(0, patch.quietEndHour)) } : {}),
        ...(patch.requireApprovalForUrgent !== undefined ? { requireApprovalForUrgent: patch.requireApprovalForUrgent } : {}),
        ...(patch.undoHoldSeconds !== undefined ? { undoHoldSeconds: Math.min(300, Math.max(0, patch.undoHoldSeconds)) } : {}),
        updatedByUserId: actorId,
      },
    });
    await this.prisma.auditLog.create({
      data: {
        userId: actorId,
        action: 'UPDATE',
        entityType: 'NotificationRateSettings',
        entityId: 'default',
        after: updated as never,
      },
    });
    return updated;
  }

  async registerDevice(actor: AuthenticatedUser, dto: RegisterDeviceDto) {
    const cleanToken = dto.token.trim();
    const masked = maskPushToken(cleanToken);
    const safeTz = sanitizeTimezone(dto.timezone);
    const cleanCity = (dto.city ?? '').trim().slice(0, 80);
    let verifiedBusinessId: string | null = null;
    let businessCity = cleanCity;

    if (actor.businessId) {
      const m = await this.prisma.businessMember.findUnique({
        where: { businessId_userId: { businessId: actor.businessId, userId: actor.userId } },
        select: { isActive: true, business: { select: { city: true } } },
      });
      if (m?.isActive) {
        verifiedBusinessId = actor.businessId;
        if (!businessCity && m.business?.city) {
          businessCity = m.business.city.trim().slice(0, 80);
        }
      }
    }

    const row = await this.prisma.devicePushToken.upsert({
      where: { token: cleanToken },
      update: {
        userId: actor.userId,
        businessId: verifiedBusinessId,
        tokenMasked: masked,
        platform: dto.platform ?? 'ANDROID',
        deviceId: dto.deviceId?.trim() || null,
        deviceName: (dto.deviceName ?? '').trim().slice(0, 80),
        appVersion: (dto.appVersion ?? '').trim().slice(0, 32),
        language: (dto.language ?? 'en').trim().toLowerCase().slice(0, 10),
        timezone: safeTz,
        city: businessCity,
        isActive: true,
        lastError: '',
        lastSeenAt: new Date(),
      },
      create: {
        userId: actor.userId,
        businessId: verifiedBusinessId,
        token: cleanToken,
        tokenMasked: masked,
        platform: dto.platform ?? 'ANDROID',
        deviceId: dto.deviceId?.trim() || null,
        deviceName: (dto.deviceName ?? '').trim().slice(0, 80),
        appVersion: (dto.appVersion ?? '').trim().slice(0, 32),
        language: (dto.language ?? 'en').trim().toLowerCase().slice(0, 10),
        timezone: safeTz,
        city: businessCity,
        isActive: true,
      },
      select: {
        id: true,
        platform: true,
        tokenMasked: true,
        deviceName: true,
        appVersion: true,
        language: true,
        timezone: true,
        city: true,
        isActive: true,
        lastSeenAt: true,
      },
    });

    await this.prisma.user.update({
      where: { id: actor.userId },
      data: { timezone: safeTz, lastActiveAt: new Date() },
    });

    this.logger.log(`Registered FCM token ${masked} for user=${actor.userId} tz=${safeTz}`);
    return row;
  }

  async unregisterDevice(actor: AuthenticatedUser, token: string) {
    const cleanToken = token.trim();
    const res = await this.prisma.devicePushToken.updateMany({
      where: { token: cleanToken, userId: actor.userId },
      data: { isActive: false },
    });
    return { deactivated: res.count, tokenMasked: maskPushToken(cleanToken) };
  }

  async listMyDevices(userId: string) {
    return this.prisma.devicePushToken.findMany({
      where: { userId, isActive: true },
      select: {
        id: true,
        platform: true,
        tokenMasked: true,
        deviceName: true,
        appVersion: true,
        language: true,
        timezone: true,
        city: true,
        lastSeenAt: true,
      },
      orderBy: { lastSeenAt: 'desc' },
      take: 20,
    });
  }

  async getUserPreferences(userId: string) {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        notifyMarketing: true,
        notifyAlerts: true,
        notifyUpdates: true,
        notifyBilling: true,
        timezone: true,
      },
    });
    if (!u) throw new NotFoundException('User not found');
    return u;
  }

  async updateUserPreferences(userId: string, dto: UpdateNotificationPrefsDto) {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.notifyMarketing !== undefined ? { notifyMarketing: dto.notifyMarketing } : {}),
        ...(dto.notifyAlerts !== undefined ? { notifyAlerts: dto.notifyAlerts } : {}),
        ...(dto.notifyUpdates !== undefined ? { notifyUpdates: dto.notifyUpdates } : {}),
        ...(dto.notifyBilling !== undefined ? { notifyBilling: dto.notifyBilling } : {}),
        ...(dto.timezone !== undefined ? { timezone: sanitizeTimezone(dto.timezone) } : {}),
      },
      select: {
        notifyMarketing: true,
        notifyAlerts: true,
        notifyUpdates: true,
        notifyBilling: true,
        timezone: true,
      },
    });
    if (dto.timezone) {
      await this.prisma.devicePushToken.updateMany({
        where: { userId, isActive: true },
        data: { timezone: sanitizeTimezone(dto.timezone) },
      });
    }
    return updated;
  }

  async recordDeviceEvent(actor: AuthenticatedUser, dto: TrackNotificationEventDto) {
    const notif = await this.prisma.adminNotification.findUnique({
      where: { id: dto.notificationId },
    });
    if (!notif) throw new NotFoundException('Notification not found');

    const now = new Date();
    const deviceWhere = dto.deviceToken
      ? { token: dto.deviceToken.trim(), userId: actor.userId }
      : { userId: actor.userId, isActive: true };
    const dev = await this.prisma.devicePushToken.findFirst({
      where: deviceWhere,
      orderBy: { lastSeenAt: 'desc' },
    });

    await this.prisma.user.update({
      where: { id: actor.userId },
      data: { lastActiveAt: now },
    });

    if (dev) {
      let existing = await this.prisma.notificationDeliveryLog.findUnique({
        where: { notificationId_deviceTokenId: { notificationId: notif.id, deviceTokenId: dev.id } },
      });
      if (!existing) {
        existing = await this.prisma.notificationDeliveryLog.create({
          data: {
            notificationId: notif.id,
            userId: actor.userId,
            deviceTokenId: dev.id,
            tokenMasked: dev.tokenMasked,
            status: dto.event.startsWith('IMAGE_') ? 'DELIVERED' : dto.event,
            abVariant: dto.abVariant === 'B' ? 'B' : 'A',
            channelUsed: dto.channel ?? notif.channel,
            deviceTimezone: dev.timezone,
            imageUrl: notif.imageUrl ?? '',
          },
        });
      }

      const patch: Record<string, unknown> = {};
      let incDelivered = 0;
      let incOpen = 0;
      let incClick = 0;
      let incConv = 0;

      if (dto.event === 'IMAGE_RENDERED') {
        patch.imageStatus = 'RENDERED';
        patch.imageError = '';
        if (!existing.deliveredAt) {
          patch.deliveredAt = now;
          if (existing.status === 'SENT' || existing.status === 'SCHEDULED') patch.status = 'DELIVERED';
          incDelivered = 1;
        }
      } else if (dto.event === 'IMAGE_FAILED') {
        patch.imageStatus = 'FAILED';
        patch.imageError = (dto.imageError ?? 'Device failed to download notification image').slice(0, 300);
        if (!existing.deliveredAt) {
          patch.deliveredAt = now;
          if (existing.status === 'SENT' || existing.status === 'SCHEDULED') patch.status = 'DELIVERED';
          incDelivered = 1;
        }
      } else if (dto.event === 'DELIVERED' && !existing.deliveredAt) {
        patch.deliveredAt = now;
        if (existing.status === 'SENT' || existing.status === 'SCHEDULED') patch.status = 'DELIVERED';
        incDelivered = 1;
      } else if (dto.event === 'OPENED' && !existing.openedAt) {
        if (!existing.deliveredAt) {
          patch.deliveredAt = now;
          incDelivered = 1;
        }
        patch.openedAt = now;
        patch.status = existing.clickedAt ? 'CLICKED' : 'OPENED';
        incOpen = 1;
      } else if (dto.event === 'CLICKED' && !existing.clickedAt) {
        if (!existing.deliveredAt) {
          patch.deliveredAt = now;
          incDelivered = 1;
        }
        if (!existing.openedAt) {
          patch.openedAt = now;
          incOpen = 1;
        }
        patch.clickedAt = now;
        patch.status = 'CLICKED';
        incClick = 1;
      } else if (dto.event === 'CONVERTED' && !existing.convertedAt) {
        patch.convertedAt = now;
        incConv = 1;
      }

      if (Object.keys(patch).length > 0) {
        await this.prisma.notificationDeliveryLog.update({
          where: { id: existing.id },
          data: patch as never,
        });
        await this.prisma.adminNotification.update({
          where: { id: notif.id },
          data: {
            ...(incDelivered ? { deliveredCount: { increment: incDelivered } } : {}),
            ...(incOpen ? { openCount: { increment: incOpen } } : {}),
            ...(incClick ? { clickCount: { increment: incClick } } : {}),
            ...(incConv ? { conversionCount: { increment: incConv } } : {}),
          },
        });
      }
      return { recorded: true, event: dto.event, deliveryLogId: existing.id };
    }

    // Fallback when user interacts in-app without a registered FCM token
    if (dto.event.startsWith('IMAGE_')) {
      return { recorded: true, event: dto.event };
    }
    await this.prisma.adminNotification.update({
      where: { id: notif.id },
      data:
        dto.event === 'OPENED'
          ? { openCount: { increment: 1 } }
          : dto.event === 'CLICKED'
            ? { clickCount: { increment: 1 } }
            : dto.event === 'CONVERTED'
              ? { conversionCount: { increment: 1 } }
              : { deliveredCount: { increment: 1 } },
    });
    return { recorded: true, event: dto.event };
  }

  private isCategoryOptedIn(
    user: { notifyMarketing: boolean; notifyAlerts: boolean; notifyUpdates: boolean; notifyBilling: boolean },
    category: string,
  ): boolean {
    switch ((category || 'MARKETING').toUpperCase()) {
      case 'ALERTS':
        return user.notifyAlerts;
      case 'UPDATES':
        return user.notifyUpdates;
      case 'BILLING':
        return user.notifyBilling;
      default:
        return user.notifyMarketing;
    }
  }

  async resolveSegmentDevices(
    rules: SegmentRulesInput,
    category = 'MARKETING',
    ignoreOptOut = false,
  ) {
    const planFilters = new Set<string>(
      [
        ...(Array.isArray(rules.plans) ? rules.plans : []),
        ...(rules.plan && rules.plan !== 'ALL' ? [rules.plan] : []),
      ]
        .map((p) => String(p).trim().toUpperCase())
        .filter((p) => p && p !== 'ALL'),
    );
    const langFilters = new Set<string>(
      [
        ...(Array.isArray(rules.languages) ? rules.languages : []),
        ...(rules.language && rules.language.toUpperCase() !== 'ALL' ? [rules.language] : []),
      ]
        .map((l) => String(l).trim().toLowerCase())
        .filter((l) => l && l !== 'all'),
    );
    const platformFilters = new Set<string>(
      [
        ...(Array.isArray(rules.platforms) ? rules.platforms : []),
        ...(rules.platform && rules.platform !== 'ALL' ? [rules.platform] : []),
      ]
        .map((p) => String(p).trim().toUpperCase())
        .filter((p) => p && p !== 'ALL'),
    );
    const cityFilters = [
      ...(Array.isArray(rules.cities) ? rules.cities : []),
      ...(rules.city ? rules.city.split(',') : []),
    ]
      .map((c) => c.trim().toLowerCase())
      .filter(Boolean);

    const targetRole = String(rules.role ?? 'ALL').trim().toUpperCase();
    const activity = String(rules.activityStatus ?? 'ALL').trim().toUpperCase();
    const rawUserIds = Array.isArray(rules.userIds) ? rules.userIds.map((x) => String(x)) : [];
    const targetEmail = typeof rules.userEmail === 'string' ? rules.userEmail.trim().toLowerCase() : '';

    const candidates = await this.prisma.devicePushToken.findMany({
      where: {
        isActive: true,
        user: { status: 'ACTIVE' },
        ...(langFilters.size > 0 ? { language: { in: Array.from(langFilters) } } : {}),
        ...(platformFilters.size > 0 ? { platform: { in: Array.from(platformFilters) } } : {}),
        ...(rawUserIds.length > 0 ? { userId: { in: rawUserIds } } : {}),
        ...(targetEmail ? { user: { email: targetEmail, status: 'ACTIVE' } } : {}),
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            displayName: true,
            firstName: true,
            lastName: true,
            timezone: true,
            createdAt: true,
            lastActiveAt: true,
            notifyMarketing: true,
            notifyAlerts: true,
            notifyUpdates: true,
            notifyBilling: true,
            memberships: {
              where: { isActive: true, business: { isActive: true } },
              include: {
                business: {
                  include: {
                    subscriptions: {
                      where: { status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } },
                      orderBy: { createdAt: 'desc' },
                      take: 1,
                      select: { plan: true },
                    },
                    sales: {
                      where: { cancelledAt: null },
                      orderBy: { createdAt: 'desc' },
                      take: 1,
                      select: { total: true, createdAt: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    const nowMs = Date.now();
    const sevenDaysMs = 7 * 86400_000;
    const thirtyDaysMs = 30 * 86400_000;

    let optedOutExcluded = 0;
    const matching = candidates.filter((dev) => {
      const mems = dev.user.memberships;
      if (targetRole !== 'ALL' && !mems.some((m) => m.role === targetRole)) {
        return false;
      }
      if (planFilters.size > 0) {
        const userPlans = mems.map((m) => m.business.subscriptions[0]?.plan ?? 'FREE');
        const matchedPlan =
          userPlans.length === 0 ? planFilters.has('FREE') : userPlans.some((p) => planFilters.has(p));
        if (!matchedPlan) return false;
      }
      if (cityFilters.length > 0) {
        const devCities = [
          dev.city,
          ...mems.map((m) => m.business.city ?? ''),
          ...mems.map((m) => m.business.address ?? ''),
        ]
          .join(' ')
          .toLowerCase();
        if (!cityFilters.some((c) => devCities.includes(c))) return false;
      }
      if (activity !== 'ALL') {
        const lastActMs = dev.user.lastActiveAt.getTime();
        const ageMs = nowMs - dev.user.createdAt.getTime();
        if (activity === 'ACTIVE_7D' && nowMs - lastActMs > sevenDaysMs) return false;
        if (activity === 'INACTIVE_7D' && nowMs - lastActMs < sevenDaysMs) return false;
        if (activity === 'INACTIVE_30D' && nowMs - lastActMs < thirtyDaysMs) return false;
        if (activity === 'NEW_7D' && ageMs > sevenDaysMs) return false;
      }
      if (!ignoreOptOut && !this.isCategoryOptedIn(dev.user, category)) {
        optedOutExcluded++;
        return false;
      }
      return true;
    });

    const userSet = new Set(matching.map((m) => m.userId));
    const byLanguage: Record<string, number> = {};
    const byPlatform: Record<string, number> = {};
    const byCity: Record<string, number> = {};
    for (const d of matching) {
      byLanguage[d.language || 'en'] = (byLanguage[d.language || 'en'] ?? 0) + 1;
      byPlatform[d.platform || 'ANDROID'] = (byPlatform[d.platform || 'ANDROID'] ?? 0) + 1;
      const cityKey = d.city || d.user.memberships[0]?.business.city || 'Unknown';
      byCity[cityKey] = (byCity[cityKey] ?? 0) + 1;
    }

    return {
      eligible: matching,
      eligibleUsers: userSet.size,
      eligibleDevices: matching.length,
      optedOutExcluded,
      byLanguage,
      byPlatform,
      byCity,
    };
  }

  private async checkRateLimitOrThrow(intendedCount: number) {
    const settings = await this.getRateSettings();
    const oneHourAgo = new Date(Date.now() - 3600_000);
    const [hourlySent, hourlyCampaigns] = await Promise.all([
      this.prisma.notificationDeliveryLog.count({
        where: {
          status: { in: ['SENT', 'DELIVERED', 'OPENED', 'CLICKED'] },
          updatedAt: { gte: oneHourAgo },
        },
      }),
      this.prisma.adminNotification.count({
        where: {
          channel: 'PUSH',
          status: { in: ['PUBLISHED', 'SENDING'] },
          publishedAt: { gte: oneHourAgo },
        },
      }),
    ]);

    if (hourlyCampaigns >= settings.maxCampaignsPerHour) {
      throw new BadRequestException(
        `QoS rate limit reached: ${hourlyCampaigns}/${settings.maxCampaignsPerHour} push campaigns sent in the last hour. Wait or adjust QoS limits.`,
      );
    }
    if (hourlySent + intendedCount > settings.maxPerHour) {
      throw new BadRequestException(
        `QoS rate limit exceeded: ${hourlySent} pushes sent in last hour + ${intendedCount} targeted exceeds ${settings.maxPerHour}/hour limit.`,
      );
    }
  }

  private buildPersonalizedMessageForDevice(
    notif: {
      id: string;
      title: string;
      body: string;
      priority: string;
      language: string;
      channel: string;
      ctaTarget: string | null;
      imageUrl: string | null;
      actionsJson: unknown;
      translationsJson: unknown;
      abEnabled: boolean;
      abVariantBTitle: string | null;
      abVariantBBody: string | null;
      abSplitPercent: number;
      syncInApp: boolean;
    },
    dev: Awaited<ReturnType<PushNotificationsService['resolveSegmentDevices']>>['eligible'][number],
    index: number,
  ): { msg: FcmPersonalMessage; abVariant: 'A' | 'B' } {
    const useB = notif.abEnabled && Boolean(notif.abVariantBTitle || notif.abVariantBBody) && ((index % 100) >= notif.abSplitPercent);
    const abVariant: 'A' | 'B' = useB ? 'B' : 'A';

    let baseTitle = useB && notif.abVariantBTitle ? notif.abVariantBTitle : notif.title;
    let baseBody = useB && notif.abVariantBBody ? notif.abVariantBBody : notif.body;

    // Auto-select user's locale translation unless Variant B explicitly overrides for A/B test
    if (!useB && notif.translationsJson && typeof notif.translationsJson === 'object') {
      const trMap = notif.translationsJson as Record<string, { title?: string; body?: string } | undefined>;
      const loc = trMap[dev.language?.toLowerCase() ?? ''];
      if (loc?.title?.trim()) baseTitle = loc.title.trim();
      if (loc?.body?.trim()) baseBody = loc.body.trim();
    }

    const biz = dev.user.memberships[0]?.business;
    const plan = biz?.subscriptions[0]?.plan ?? 'FREE';
    const lastSale = biz?.sales[0];
    const ctx = {
      firstName: dev.user.firstName || (dev.user.displayName ?? '').split(' ')[0] || 'Merchant',
      name: dev.user.displayName || dev.user.firstName || 'Merchant',
      shopName: biz?.name || 'your shop',
      city: dev.city || biz?.city || 'your city',
      plan,
      lastOrder: lastSale ? `₹${Number(lastSale.total)}` : '₹0',
      lastOrderAmount: lastSale ? `₹${Number(lastSale.total)}` : '₹0',
      lastOrderDate: lastSale ? lastSale.createdAt.toISOString().slice(0, 10) : '',
    };

    const actions = Array.isArray(notif.actionsJson)
      ? (notif.actionsJson as PushActionButton[])
          .filter((a) => a && typeof a.label === 'string' && a.label.trim())
          .slice(0, 2)
      : [];

    return {
      abVariant,
      msg: {
        token: dev.token,
        notificationId: notif.id,
        title: renderPersonalizationTokens(baseTitle, ctx),
        body: renderPersonalizationTokens(baseBody, ctx),
        priority: notif.priority,
        language: dev.language || notif.language,
        channel: notif.channel,
        ctaTarget: notif.ctaTarget ?? '/notifications',
        imageUrl: notif.imageUrl ?? undefined,
        actions,
        abVariant,
        syncInApp: notif.syncInApp,
      },
    };
  }

  private async sendWithRetry(messages: FcmPersonalMessage[]): Promise<{
    outcomes: Map<string, { item: FcmSendItem; attempts: number }>;
    extraRetryRounds: number;
  }> {
    const outcomes = new Map<string, { item: FcmSendItem; attempts: number }>();
    let pending = [...messages];
    const delays = [0, 150, 350];
    let extraRetryRounds = 0;

    for (let attempt = 0; attempt < delays.length && pending.length > 0; attempt++) {
      if (delays[attempt] > 0) {
        extraRetryRounds++;
        await new Promise((r) => setTimeout(r, delays[attempt]));
      }
      const res = await this.sender.sendPersonalizedBatch(pending);
      const nextRetry: FcmPersonalMessage[] = [];
      const pendingByToken = new Map(pending.map((m) => [m.token, m]));
      for (const item of res) {
        outcomes.set(item.token, { item, attempts: attempt + 1 });
        if (!item.success && item.errorCode && TRANSIENT_FCM_ERRORS.has(item.errorCode)) {
          const orig = pendingByToken.get(item.token);
          if (orig) nextRetry.push(orig);
        }
      }
      pending = nextRetry;
    }
    return { outcomes, extraRetryRounds };
  }

  async dispatchNotification(
    notificationId: string,
    opts: { retryFailedOnly?: boolean; actorId?: string; bypassRateLimit?: boolean } = {},
  ): Promise<PushDispatchSummary> {
    const notif = await this.prisma.adminNotification.findUnique({ where: { id: notificationId } });
    if (!notif) throw new NotFoundException('Notification not found');
    if (notif.channel !== 'PUSH') {
      throw new BadRequestException('Only PUSH channel notifications dispatch through FCM');
    }
    if (notif.approvalStatus === 'PENDING_APPROVAL') {
      throw new ForbiddenException('Notification requires Super Admin approval before dispatch.');
    }
    if (notif.approvalStatus === 'REJECTED' || notif.status === 'CANCELLED') {
      throw new BadRequestException(`Cannot dispatch notification in state ${notif.approvalStatus}/${notif.status}`);
    }

    const seg = (notif.targetSegmentJson ?? {}) as SegmentRulesInput & { expiresAt?: string };
    if (seg.expiresAt) {
      const exp = new Date(String(seg.expiresAt));
      if (!Number.isNaN(exp.getTime()) && exp < new Date()) {
        await this.prisma.adminNotification.update({
          where: { id: notif.id },
          data: { status: 'ARCHIVED', lastError: 'Notification expired prior to dispatch' },
        });
        return {
          notificationId: notif.id,
          status: 'ARCHIVED',
          eligibleDevices: 0,
          attemptedDevices: 0,
          deferredQuietDevices: 0,
          sentCount: notif.sentCount,
          failureCount: notif.failureCount,
          deactivatedTokens: 0,
          skippedDuplicateDevices: 0,
          optedOutExcluded: 0,
          retryAttempts: notif.retryAttempts,
          lastError: 'Notification expired prior to dispatch',
        };
      }
    }

    if (!this.sender.isReady()) {
      const errMsg = 'Firebase Admin SDK messaging credentials missing on server.';
      await this.prisma.adminNotification.update({
        where: { id: notif.id },
        data: { status: 'FAILED', lastError: errMsg },
      });
      throw new ServiceUnavailableException(errMsg);
    }

    const mergedRules: SegmentRulesInput = {
      ...seg,
      language: seg.language ?? notif.language,
    };
    const { eligible, optedOutExcluded } = await this.resolveSegmentDevices(
      mergedRules,
      notif.category,
    );

    const existingLogs = await this.prisma.notificationDeliveryLog.findMany({
      where: { notificationId: notif.id },
      select: { deviceTokenId: true, status: true },
    });
    const deliveredOrScheduledSet = new Set(
      existingLogs
        .filter((l) => ['SENT', 'DELIVERED', 'OPENED', 'CLICKED', ...(opts.retryFailedOnly ? [] : ['SCHEDULED'])].includes(l.status))
        .map((l) => l.deviceTokenId),
    );

    const candidates = eligible.filter((d) => !deliveredOrScheduledSet.has(d.id));
    const skippedDuplicates = eligible.length - candidates.length;

    if (!opts.bypassRateLimit && !opts.retryFailedOnly) {
      await this.checkRateLimitOrThrow(candidates.length);
    }

    // Quiet Hours & User Local Time deferral check
    const immediateSend: typeof candidates = [];
    let deferredQuietDevices = 0;
    const now = new Date();

    for (let i = 0; i < candidates.length; i++) {
      const dev = candidates[i];
      const tz = sanitizeTimezone(dev.timezone || dev.user.timezone);
      const localClock = getLocalClockParts(tz, now);

      let deferUntil: Date | null = null;
      if (!opts.retryFailedOnly && notif.scheduleMode === 'USER_LOCAL_TIME' && notif.localSendTime) {
        const [hh, mm] = notif.localSendTime.split(':').map((n) => Number(n));
        if (!Number.isNaN(hh) && !Number.isNaN(mm)) {
          // If local hour hasn't reached target time today, schedule to that exact local clock!
          if (localClock.hour !== hh) {
            deferUntil = computeNextWallClockUtc(tz, hh, mm, now);
          }
        }
      }
      if (!opts.retryFailedOnly && !deferUntil && notif.respectQuietHours) {
        if (isHourInQuietWindow(localClock.hour, notif.quietStartHour, notif.quietEndHour)) {
          deferUntil = computeNextWallClockUtc(tz, notif.quietEndHour, 0, now);
        }
      }

      if (deferUntil) {
        deferredQuietDevices++;
        const { msg, abVariant } = this.buildPersonalizedMessageForDevice(notif, dev, i);
        await this.prisma.notificationDeliveryLog.upsert({
          where: { notificationId_deviceTokenId: { notificationId: notif.id, deviceTokenId: dev.id } },
          update: {
            status: 'SCHEDULED',
            abVariant,
            deviceTimezone: tz,
            renderedTitle: msg.title,
            renderedBody: msg.body,
            scheduledDeliveryAt: deferUntil,
          },
          create: {
            notificationId: notif.id,
            userId: dev.userId,
            deviceTokenId: dev.id,
            tokenMasked: dev.tokenMasked,
            status: 'SCHEDULED',
            abVariant,
            deviceTimezone: tz,
            renderedTitle: msg.title,
            renderedBody: msg.body,
            scheduledDeliveryAt: deferUntil,
          },
        });
      } else {
        immediateSend.push(dev);
      }
    }

    let sentNow = 0;
    let failedNow = 0;
    let deactivatedNow = 0;
    let totalRetryRounds = 0;
    let lastError = '';

    try {
      for (let i = 0; i < immediateSend.length; i += 500) {
        const chunk = immediateSend.slice(i, i + 500);
        const built = chunk.map((dev, idx) => this.buildPersonalizedMessageForDevice(notif, dev, i + idx));
        const { outcomes, extraRetryRounds } = await this.sendWithRetry(built.map((b) => b.msg));
        totalRetryRounds += extraRetryRounds;

        for (let idx = 0; idx < chunk.length; idx++) {
          const dev = chunk[idx];
          const { msg, abVariant } = built[idx];
          const out = outcomes.get(dev.token);
          const item = out?.item;
          const attempts = out?.attempts ?? 1;
          const isPermanent = Boolean(item?.errorCode && PERMANENT_TOKEN_ERRORS.has(item.errorCode));
          const logStatus = item?.success ? 'SENT' : isPermanent ? 'INVALID_TOKEN' : 'FAILED';

          if (item?.success) {
            sentNow++;
          } else {
            failedNow++;
            lastError = item?.errorMessage || item?.errorCode || 'FCM delivery failed';
            if (isPermanent) {
              deactivatedNow++;
              await this.prisma.devicePushToken.update({
                where: { id: dev.id },
                data: { isActive: false, lastError: item?.errorCode ?? 'INVALID_TOKEN' },
              });
            }
          }

          await this.prisma.notificationDeliveryLog.upsert({
            where: {
              notificationId_deviceTokenId: { notificationId: notif.id, deviceTokenId: dev.id },
            },
            update: {
              status: logStatus,
              abVariant,
              deviceTimezone: sanitizeTimezone(dev.timezone || dev.user.timezone),
              renderedTitle: msg.title,
              renderedBody: msg.body,
              imageUrl: msg.imageUrl ?? '',
              imageStatus: msg.imageUrl ? (item?.success ? 'FCM_ACCEPTED' : 'FAILED') : 'NONE',
              imageError: msg.imageUrl && !item?.success ? (item?.errorMessage || item?.errorCode || 'FCM rejected message').slice(0, 300) : '',
              providerMessageId: item?.messageId ?? '',
              errorCode: item?.errorCode ?? '',
              errorMessage: (item?.errorMessage ?? '').slice(0, 400),
              scheduledDeliveryAt: null,
              attemptCount: { increment: attempts },
            },
            create: {
              notificationId: notif.id,
              userId: dev.userId,
              deviceTokenId: dev.id,
              tokenMasked: dev.tokenMasked,
              status: logStatus,
              abVariant,
              deviceTimezone: sanitizeTimezone(dev.timezone || dev.user.timezone),
              renderedTitle: msg.title,
              renderedBody: msg.body,
              imageUrl: msg.imageUrl ?? '',
              imageStatus: msg.imageUrl ? (item?.success ? 'FCM_ACCEPTED' : 'FAILED') : 'NONE',
              imageError: msg.imageUrl && !item?.success ? (item?.errorMessage || item?.errorCode || 'FCM rejected message').slice(0, 300) : '',
              providerMessageId: item?.messageId ?? '',
              errorCode: item?.errorCode ?? '',
              errorMessage: (item?.errorMessage ?? '').slice(0, 400),
              attemptCount: attempts,
            },
          });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'FCM batch dispatch error';
      await this.prisma.adminNotification.update({
        where: { id: notif.id },
        data: { status: 'FAILED', lastError: msg.slice(0, 400) },
      });
      throw err;
    }

    const [totalSent, totalFailed] = await Promise.all([
      this.prisma.notificationDeliveryLog.count({
        where: { notificationId: notif.id, status: { in: ['SENT', 'DELIVERED', 'OPENED', 'CLICKED'] } },
      }),
      this.prisma.notificationDeliveryLog.count({
        where: { notificationId: notif.id, status: { in: ['FAILED', 'INVALID_TOKEN'] } },
      }),
    ]);

    const finalStatus =
      immediateSend.length === 0 && deferredQuietDevices > 0
        ? 'SCHEDULED'
        : immediateSend.length === 0 && eligible.length === 0
          ? 'PUBLISHED'
          : totalSent > 0 || failedNow === 0
            ? 'PUBLISHED'
            : 'FAILED';

    await this.prisma.adminNotification.update({
      where: { id: notif.id },
      data: {
        status: finalStatus,
        publishedAt: notif.publishedAt ?? new Date(),
        sentCount: totalSent,
        failureCount: totalFailed,
        retryAttempts: { increment: totalRetryRounds },
        lastError: lastError.slice(0, 400),
      },
    });

    if (opts.actorId) {
      await this.prisma.auditLog.create({
        data: {
          userId: opts.actorId,
          action: 'UPDATE',
          entityType: 'AdminNotification',
          entityId: notif.id,
          after: {
            channel: 'PUSH',
            eligibleDevices: eligible.length,
            attemptedDevices: immediateSend.length,
            deferredQuietDevices,
            sentCount: totalSent,
            failureCount: totalFailed,
            deactivatedTokens: deactivatedNow,
            optedOutExcluded,
            status: finalStatus,
          },
        },
      });
    }

    return {
      notificationId: notif.id,
      status: finalStatus,
      eligibleDevices: eligible.length,
      attemptedDevices: immediateSend.length,
      deferredQuietDevices,
      sentCount: totalSent,
      failureCount: totalFailed,
      deactivatedTokens: deactivatedNow,
      skippedDuplicateDevices: skippedDuplicates,
      optedOutExcluded,
      retryAttempts: totalRetryRounds,
      lastError,
    };
  }

  /** Dispatches a single non-broadcast test push ONLY to the chosen admin/test email's active devices. */
  async sendTestPush(
    actorId: string,
    payload: {
      title: string;
      body: string;
      priority?: string;
      language?: string;
      ctaTarget?: string;
      imageUrl?: string;
      actionsJson?: PushActionButton[];
      targetEmail?: string;
    },
  ) {
    if (!this.sender.isReady()) {
      throw new ServiceUnavailableException('Firebase Admin SDK credentials not configured.');
    }
    const email = (payload.targetEmail ?? '').trim().toLowerCase();
    const targetUser = email
      ? await this.prisma.user.findUnique({ where: { email } })
      : await this.prisma.user.findUnique({ where: { id: actorId } });
    if (!targetUser) throw new NotFoundException('Target test user not found');

    const { eligible } = await this.resolveSegmentDevices({ userIds: [targetUser.id] }, 'ALERTS', true);
    if (eligible.length === 0) {
      return {
        testedDevices: 0,
        sent: 0,
        failed: 0,
        lastError: `No active FCM device token registered for ${targetUser.email ?? targetUser.id}`,
      };
    }

    const fakeNotif = {
      id: `test_${Date.now()}`,
      title: payload.title,
      body: payload.body,
      priority: payload.priority ?? 'HIGH',
      language: payload.language ?? 'en',
      channel: 'PUSH',
      ctaTarget: payload.ctaTarget ?? '/notifications',
      imageUrl: payload.imageUrl ?? null,
      actionsJson: payload.actionsJson ?? null,
      translationsJson: null,
      abEnabled: false,
      abVariantBTitle: null,
      abVariantBBody: null,
      abSplitPercent: 50,
      syncInApp: false,
    };
    const messages = eligible.map((d, idx) => this.buildPersonalizedMessageForDevice(fakeNotif, d, idx).msg);
    const results = await this.sender.sendPersonalizedBatch(messages);
    const sent = results.filter((r) => r.success).length;
    const failed = results.length - sent;
    const err = results.find((r) => !r.success)?.errorMessage ?? results.find((r) => !r.success)?.errorCode ?? '';
    return {
      testedDevices: results.length,
      sent,
      failed,
      targetEmail: targetUser.email,
      previewSample: { title: messages[0].title, body: messages[0].body },
      lastError: err,
    };
  }

  /** Dispatches individual NotificationDeliveryLog entries that were deferred for Quiet Hours or User Local Time. */
  async processDeferredDeviceDeliveries() {
    const now = new Date();
    const dueLogs = await this.prisma.notificationDeliveryLog.findMany({
      where: { status: 'SCHEDULED', scheduledDeliveryAt: { lte: now } },
      include: {
        deviceToken: true,
        notification: true,
      },
      take: 100,
    });
    if (dueLogs.length === 0 || !this.sender.isReady()) return 0;

    let dispatched = 0;
    const notifIds = new Set<string>();
    for (const log of dueLogs) {
      if (!log.deviceToken.isActive || log.notification.status === 'CANCELLED' || log.notification.status === 'ARCHIVED') {
        await this.prisma.notificationDeliveryLog.update({
          where: { id: log.id },
          data: { status: 'FAILED', errorMessage: 'Device inactive or campaign cancelled', scheduledDeliveryAt: null },
        });
        continue;
      }
      notifIds.add(log.notificationId);
      const actions = Array.isArray(log.notification.actionsJson)
        ? (log.notification.actionsJson as unknown as PushActionButton[]).slice(0, 2)
        : [];
      const { outcomes } = await this.sendWithRetry([
        {
          token: log.deviceToken.token,
          notificationId: log.notificationId,
          title: log.renderedTitle || log.notification.title,
          body: log.renderedBody || log.notification.body,
          priority: log.notification.priority,
          language: log.deviceToken.language,
          channel: log.notification.channel,
          ctaTarget: log.notification.ctaTarget ?? '/notifications',
          imageUrl: log.notification.imageUrl ?? undefined,
          actions,
          abVariant: log.abVariant,
          syncInApp: log.notification.syncInApp,
        },
      ]);
      const out = outcomes.get(log.deviceToken.token);
      const item = out?.item;
      const isPerm = Boolean(item?.errorCode && PERMANENT_TOKEN_ERRORS.has(item.errorCode));
      await this.prisma.notificationDeliveryLog.update({
        where: { id: log.id },
        data: {
          status: item?.success ? 'SENT' : isPerm ? 'INVALID_TOKEN' : 'FAILED',
          imageUrl: log.notification.imageUrl ?? '',
          imageStatus: log.notification.imageUrl ? (item?.success ? 'FCM_ACCEPTED' : 'FAILED') : 'NONE',
          imageError:
            log.notification.imageUrl && !item?.success
              ? (item?.errorMessage || item?.errorCode || 'FCM rejected message').slice(0, 300)
              : '',
          providerMessageId: item?.messageId ?? '',
          errorCode: item?.errorCode ?? '',
          errorMessage: (item?.errorMessage ?? '').slice(0, 400),
          scheduledDeliveryAt: null,
          attemptCount: { increment: out?.attempts ?? 1 },
        },
      });
      if (isPerm) {
        await this.prisma.devicePushToken.update({
          where: { id: log.deviceTokenId },
          data: { isActive: false, lastError: item?.errorCode ?? 'INVALID_TOKEN' },
        });
      }
      dispatched++;
    }

    for (const nId of notifIds) {
      const [sentCnt, failCnt] = await Promise.all([
        this.prisma.notificationDeliveryLog.count({
          where: { notificationId: nId, status: { in: ['SENT', 'DELIVERED', 'OPENED', 'CLICKED'] } },
        }),
        this.prisma.notificationDeliveryLog.count({
          where: { notificationId: nId, status: { in: ['FAILED', 'INVALID_TOKEN'] } },
        }),
      ]);
      await this.prisma.adminNotification.update({
        where: { id: nId },
        data: { status: 'PUBLISHED', sentCount: sentCnt, failureCount: failCnt },
      });
    }
    return dispatched;
  }

  async processScheduledPushes() {
    const now = new Date();

    // 1. Promote expired Undo Holds (`HOLD` -> `SCHEDULED`) so they dispatch cleanly!
    await this.prisma.adminNotification.updateMany({
      where: {
        channel: 'PUSH',
        status: 'HOLD',
        approvalStatus: 'APPROVED',
        holdUntil: { lte: now },
      },
      data: { status: 'SCHEDULED', scheduledFor: now, holdUntil: null },
    });

    // 2. Process due `SCHEDULED` campaigns
    const due = await this.prisma.adminNotification.findMany({
      where: {
        channel: 'PUSH',
        status: 'SCHEDULED',
        approvalStatus: 'APPROVED',
        scheduledFor: { lte: now },
      },
      orderBy: { scheduledFor: 'asc' },
      take: 20,
    });
    const results: PushDispatchSummary[] = [];
    for (const item of due) {
      const claimed = await this.prisma.adminNotification.updateMany({
        where: { id: item.id, status: 'SCHEDULED' },
        data: { status: 'SENDING' },
      });
      if (claimed.count === 0) continue;
      try {
        const res = await this.dispatchNotification(item.id);
        results.push(res);

        // If recurring, clone next occurrence automatically
        if (item.recurrenceRule && item.recurrenceRule !== 'NONE') {
          const base = item.scheduledFor ?? now;
          const next = new Date(base);
          if (item.recurrenceRule === 'DAILY') next.setUTCDate(next.getUTCDate() + 1);
          else if (item.recurrenceRule.startsWith('WEEKLY')) next.setUTCDate(next.getUTCDate() + 7);
          else if (item.recurrenceRule === 'MONTHLY') next.setUTCMonth(next.getUTCMonth() + 1);
          else next.setUTCDate(next.getUTCDate() + 1);

          await this.prisma.adminNotification.create({
            data: {
              title: item.title,
              body: item.body,
              channel: item.channel,
              priority: item.priority,
              category: item.category,
              language: item.language,
              ctaTarget: item.ctaTarget,
              imageUrl: item.imageUrl,
              actionsJson: item.actionsJson as never,
              translationsJson: item.translationsJson as never,
              targetSegmentJson: item.targetSegmentJson as never,
              segmentId: item.segmentId,
              templateId: item.templateId,
              scheduleMode: item.scheduleMode,
              localSendTime: item.localSendTime,
              recurrenceRule: item.recurrenceRule,
              timezoneStrategy: item.timezoneStrategy,
              respectQuietHours: item.respectQuietHours,
              quietStartHour: item.quietStartHour,
              quietEndHour: item.quietEndHour,
              abEnabled: item.abEnabled,
              abVariantBTitle: item.abVariantBTitle,
              abVariantBBody: item.abVariantBBody,
              abSplitPercent: item.abSplitPercent,
              syncInApp: item.syncInApp,
              approvalStatus: 'APPROVED',
              approvedByUserId: item.approvedByUserId,
              status: 'SCHEDULED',
              scheduledFor: next,
            },
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Scheduled push dispatch failed';
        this.logger.warn(`Scheduled push ${item.id} failed: ${msg}`);
      }
    }

    // 3. Process deferred local-time & quiet-hour per-device deliveries
    await this.processDeferredDeviceDeliveries();

    return results;
  }

  async listDeliveries(notificationId: string) {
    return this.prisma.notificationDeliveryLog.findMany({
      where: { notificationId },
      include: {
        deviceToken: { select: { platform: true, deviceName: true, language: true, timezone: true, city: true, isActive: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 300,
    });
  }

  async notificationAnalytics(notificationId: string) {
    const notif = await this.prisma.adminNotification.findUnique({ where: { id: notificationId } });
    if (!notif) throw new NotFoundException('Notification not found');

    const logs = await this.prisma.notificationDeliveryLog.findMany({
      where: { notificationId },
      include: { deviceToken: { select: { platform: true } } },
    });

    const statsFor = (subset: typeof logs) => {
      const total = subset.length;
      const sent = subset.filter((l) => ['SENT', 'DELIVERED', 'OPENED', 'CLICKED'].includes(l.status)).length;
      const delivered = subset.filter((l) => l.deliveredAt !== null || ['DELIVERED', 'OPENED', 'CLICKED'].includes(l.status)).length;
      const opened = subset.filter((l) => l.openedAt !== null || ['OPENED', 'CLICKED'].includes(l.status)).length;
      const clicked = subset.filter((l) => l.clickedAt !== null || l.status === 'CLICKED').length;
      const failed = subset.filter((l) => ['FAILED', 'INVALID_TOKEN'].includes(l.status)).length;
      return {
        total,
        sent,
        delivered,
        opened,
        clicked,
        failed,
        openRatePct: sent > 0 ? Number(((opened / sent) * 100).toFixed(1)) : 0,
        ctrPct: sent > 0 ? Number(((clicked / sent) * 100).toFixed(1)) : 0,
      };
    };

    const byPlatform: Record<string, number> = {};
    for (const l of logs) {
      const p = l.deviceToken.platform || 'ANDROID';
      byPlatform[p] = (byPlatform[p] ?? 0) + 1;
    }

    return {
      notification: {
        id: notif.id,
        title: notif.title,
        status: notif.status,
        abEnabled: notif.abEnabled,
        retryAttempts: notif.retryAttempts,
      },
      overall: statsFor(logs),
      variantA: statsFor(logs.filter((l) => l.abVariant !== 'B')),
      variantB: statsFor(logs.filter((l) => l.abVariant === 'B')),
      byPlatform,
    };
  }

  async exportDeliveriesCsv(notificationId: string): Promise<string> {
    const logs = await this.prisma.notificationDeliveryLog.findMany({
      where: { notificationId },
      include: {
        deviceToken: {
          select: {
            platform: true,
            deviceName: true,
            language: true,
            timezone: true,
            city: true,
            user: { select: { email: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = [
      'UserId',
      'Email',
      'TokenMasked',
      'Platform',
      'Language',
      'Timezone',
      'City',
      'Variant',
      'Status',
      'Attempts',
      'DeliveredAt',
      'OpenedAt',
      'ClickedAt',
      'ErrorCode',
    ].join(',');
    const lines = logs.map((l) =>
      [
        esc(l.userId),
        esc(l.deviceToken.user?.email ?? ''),
        esc(l.tokenMasked),
        esc(l.deviceToken.platform),
        esc(l.deviceToken.language),
        esc(l.deviceTimezone || l.deviceToken.timezone),
        esc(l.deviceToken.city),
        esc(l.abVariant),
        esc(l.status),
        esc(l.attemptCount),
        esc(l.deliveredAt?.toISOString() ?? ''),
        esc(l.openedAt?.toISOString() ?? ''),
        esc(l.clickedAt?.toISOString() ?? ''),
        esc(l.errorCode),
      ].join(','),
    );
    return [header, ...lines].join('\n');
  }

  async devicesSummary() {
    const oneHourAgo = new Date(Date.now() - 3600_000);
    const [
      activeTotal,
      inactiveTotal,
      byPlatform,
      optedOutMarketing,
      optedOutAlerts,
      hourlySent,
      hourlyCampaigns,
      rateSettings,
    ] = await Promise.all([
      this.prisma.devicePushToken.count({ where: { isActive: true } }),
      this.prisma.devicePushToken.count({ where: { isActive: false } }),
      this.prisma.devicePushToken.groupBy({
        by: ['platform', 'language'],
        where: { isActive: true },
        _count: true,
      }),
      this.prisma.user.count({ where: { notifyMarketing: false, status: 'ACTIVE' } }),
      this.prisma.user.count({ where: { notifyAlerts: false, status: 'ACTIVE' } }),
      this.prisma.notificationDeliveryLog.count({
        where: { status: { in: ['SENT', 'DELIVERED', 'OPENED', 'CLICKED'] }, updatedAt: { gte: oneHourAgo } },
      }),
      this.prisma.adminNotification.count({
        where: { channel: 'PUSH', status: { in: ['PUBLISHED', 'SENDING'] }, publishedAt: { gte: oneHourAgo } },
      }),
      this.getRateSettings(),
    ]);
    return {
      activeTotal,
      inactiveTotal,
      byPlatform,
      optedOutMarketing,
      optedOutAlerts,
      hourlySent,
      hourlyCampaigns,
      rateSettings,
    };
  }
}

@Injectable()
export class NotificationsSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsSchedulerService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly push: PushNotificationsService) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      void this.push.processScheduledPushes().catch((err) => {
        this.logger.warn(`Scheduled push tick error: ${String(err)}`);
      });
    }, 30_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

@Controller('notifications')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly push: PushNotificationsService) {}

  @Post('devices/register')
  register(@CurrentUser() user: AuthenticatedUser, @Body() dto: RegisterDeviceDto) {
    return this.push.registerDevice(user, dto);
  }

  @Post('devices/unregister')
  unregister(@CurrentUser() user: AuthenticatedUser, @Body() dto: UnregisterDeviceDto) {
    return this.push.unregisterDevice(user, dto.token);
  }

  @Get('devices/mine')
  mine(@CurrentUser() user: AuthenticatedUser) {
    return this.push.listMyDevices(user.userId);
  }

  @Get('preferences')
  getPrefs(@CurrentUser() user: AuthenticatedUser) {
    return this.push.getUserPreferences(user.userId);
  }

  @Patch('preferences')
  updatePrefs(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateNotificationPrefsDto) {
    return this.push.updateUserPreferences(user.userId, dto);
  }

  @Post('events')
  trackEvent(@CurrentUser() user: AuthenticatedUser, @Body() dto: TrackNotificationEventDto) {
    return this.push.recordDeviceEvent(user, dto);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [
    FirebaseAdminFcmSender,
    { provide: FcmSender, useExisting: FirebaseAdminFcmSender },
    PushNotificationsService,
    NotificationsSchedulerService,
  ],
  exports: [PushNotificationsService, FcmSender],
})
export class NotificationsModule {}
