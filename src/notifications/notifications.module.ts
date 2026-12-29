import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { getMessaging, MulticastMessage } from 'firebase-admin/messaging';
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
}

export abstract class FcmSender {
  abstract isReady(): boolean;
  abstract sendMulticast(tokens: string[], payload: FcmDispatchPayload): Promise<FcmSendItem[]>;
}

@Injectable()
export class FirebaseAdminFcmSender extends FcmSender {
  constructor(private readonly firebase: FirebaseService) {
    super();
  }

  isReady(): boolean {
    return this.firebase.hasAdminCredential;
  }

  async sendMulticast(tokens: string[], payload: FcmDispatchPayload): Promise<FcmSendItem[]> {
    const app = this.firebase.getApp();
    if (!app || !this.firebase.hasAdminCredential) {
      throw new ServiceUnavailableException(
        'Firebase Admin SDK messaging credentials are not configured on backend.',
      );
    }
    const isHigh = payload.priority === 'URGENT' || payload.priority === 'HIGH';
    const msg: MulticastMessage = {
      tokens,
      notification: {
        title: payload.title,
        body: payload.body,
      },
      data: {
        notificationId: payload.notificationId,
        channel: payload.channel,
        priority: payload.priority,
        language: payload.language,
        ctaTarget: payload.ctaTarget ?? '/notifications',
        click_action: 'FLUTTER_NOTIFICATION_CLICK',
      },
      android: {
        priority: isHigh ? 'high' : 'normal',
        notification: {
          channelId: 'dukan_sathi_high_importance',
          sound: 'default',
          clickAction: 'FLUTTER_NOTIFICATION_CLICK',
        },
      },
    };
    const res = await getMessaging(app).sendEachForMulticast(msg);
    return res.responses.map((r, idx) => ({
      token: tokens[idx],
      success: r.success,
      messageId: r.messageId,
      errorCode: r.error?.code,
      errorMessage: r.error?.message,
    }));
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
}

export class UnregisterDeviceDto {
  @IsString()
  @MinLength(20)
  token: string;
}

export interface PushDispatchSummary {
  notificationId: string;
  status: string;
  eligibleDevices: number;
  attemptedDevices: number;
  sentCount: number;
  failureCount: number;
  deactivatedTokens: number;
  skippedDuplicateDevices: number;
  lastError: string;
}

@Injectable()
export class PushNotificationsService {
  private readonly logger = new Logger(PushNotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: FcmSender,
  ) {}

  async registerDevice(actor: AuthenticatedUser, dto: RegisterDeviceDto) {
    const cleanToken = dto.token.trim();
    const masked = maskPushToken(cleanToken);
    let verifiedBusinessId: string | null = null;
    if (actor.businessId) {
      const m = await this.prisma.businessMember.findUnique({
        where: { businessId_userId: { businessId: actor.businessId, userId: actor.userId } },
        select: { isActive: true },
      });
      if (m?.isActive) verifiedBusinessId = actor.businessId;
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
        isActive: true,
      },
      select: {
        id: true,
        platform: true,
        tokenMasked: true,
        deviceName: true,
        appVersion: true,
        language: true,
        isActive: true,
        lastSeenAt: true,
      },
    });
    this.logger.log(`Registered FCM token ${masked} for user=${actor.userId}`);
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
        lastSeenAt: true,
      },
      orderBy: { lastSeenAt: 'desc' },
      take: 20,
    });
  }

  private async resolveEligibleDevices(notif: {
    language: string;
    targetSegmentJson: unknown;
  }) {
    const seg = (notif.targetSegmentJson ?? {}) as Record<string, unknown>;
    const targetLang = (notif.language || 'ALL').trim().toLowerCase();
    const targetPlan = String(seg.plan ?? 'ALL').trim().toUpperCase();
    const targetRole = String(seg.role ?? 'ALL').trim().toUpperCase();
    const rawUserIds = Array.isArray(seg.userIds) ? seg.userIds.map((x) => String(x)) : [];
    const targetEmail = typeof seg.userEmail === 'string' ? seg.userEmail.trim().toLowerCase() : '';

    const candidates = await this.prisma.devicePushToken.findMany({
      where: {
        isActive: true,
        user: { status: 'ACTIVE' },
        ...(targetLang !== 'all' ? { language: targetLang } : {}),
        ...(rawUserIds.length > 0 ? { userId: { in: rawUserIds } } : {}),
        ...(targetEmail ? { user: { email: targetEmail, status: 'ACTIVE' } } : {}),
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            memberships: {
              where: { isActive: true, business: { isActive: true } },
              select: {
                role: true,
                business: {
                  select: {
                    subscriptions: {
                      where: { status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } },
                      orderBy: { createdAt: 'desc' },
                      take: 1,
                      select: { plan: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    return candidates.filter((dev) => {
      const mems = dev.user.memberships;
      if (targetRole !== 'ALL') {
        if (!mems.some((m) => m.role === targetRole)) return false;
      }
      if (targetPlan !== 'ALL') {
        const userPlans = mems.map((m) => m.business.subscriptions[0]?.plan ?? 'FREE');
        const effectivePlanMatch =
          userPlans.length === 0 ? targetPlan === 'FREE' : userPlans.some((p) => p === targetPlan);
        if (!effectivePlanMatch) return false;
      }
      return true;
    });
  }

  private async sendWithRetry(
    tokens: string[],
    payload: FcmDispatchPayload,
  ): Promise<Map<string, { item: FcmSendItem; attempts: number }>> {
    const outcomes = new Map<string, { item: FcmSendItem; attempts: number }>();
    let pending = [...tokens];
    const delays = [0, 150, 350];

    for (let attempt = 0; attempt < delays.length && pending.length > 0; attempt++) {
      if (delays[attempt] > 0) {
        await new Promise((r) => setTimeout(r, delays[attempt]));
      }
      const res = await this.sender.sendMulticast(pending, payload);
      const nextRetry: string[] = [];
      for (const item of res) {
        outcomes.set(item.token, { item, attempts: attempt + 1 });
        if (!item.success && item.errorCode && TRANSIENT_FCM_ERRORS.has(item.errorCode)) {
          nextRetry.push(item.token);
        }
      }
      pending = nextRetry;
    }
    return outcomes;
  }

  async dispatchNotification(
    notificationId: string,
    opts: { retryFailedOnly?: boolean; actorId?: string } = {},
  ): Promise<PushDispatchSummary> {
    const notif = await this.prisma.adminNotification.findUnique({ where: { id: notificationId } });
    if (!notif) throw new NotFoundException('Notification not found');
    if (notif.channel !== 'PUSH') {
      throw new BadRequestException('Only PUSH channel notifications dispatch through FCM');
    }

    const seg = (notif.targetSegmentJson ?? {}) as Record<string, unknown>;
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
          sentCount: notif.sentCount,
          failureCount: notif.failureCount,
          deactivatedTokens: 0,
          skippedDuplicateDevices: 0,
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

    const eligible = await this.resolveEligibleDevices(notif);
    const alreadySentLogs = await this.prisma.notificationDeliveryLog.findMany({
      where: { notificationId: notif.id, status: 'SENT' },
      select: { deviceTokenId: true },
    });
    const sentSet = new Set(alreadySentLogs.map((l) => l.deviceTokenId));

    const toSend = eligible.filter((d) => !sentSet.has(d.id));
    const skippedDuplicates = eligible.length - toSend.length;

    let sentNow = 0;
    let failedNow = 0;
    let deactivatedNow = 0;
    let lastError = '';

    const payload: FcmDispatchPayload = {
      notificationId: notif.id,
      title: notif.title,
      body: notif.body,
      priority: notif.priority,
      language: notif.language,
      channel: notif.channel,
      ctaTarget: notif.ctaTarget ?? '/notifications',
    };

    try {
      for (let i = 0; i < toSend.length; i += 500) {
        const chunk = toSend.slice(i, i + 500);
        const outcomes = await this.sendWithRetry(
          chunk.map((c) => c.token),
          payload,
        );

        for (const dev of chunk) {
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
              providerMessageId: item?.messageId ?? '',
              errorCode: item?.errorCode ?? '',
              errorMessage: (item?.errorMessage ?? '').slice(0, 400),
              attemptCount: { increment: attempts },
            },
            create: {
              notificationId: notif.id,
              userId: dev.userId,
              deviceTokenId: dev.id,
              tokenMasked: dev.tokenMasked,
              status: logStatus,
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
      this.prisma.notificationDeliveryLog.count({ where: { notificationId: notif.id, status: 'SENT' } }),
      this.prisma.notificationDeliveryLog.count({
        where: { notificationId: notif.id, status: { in: ['FAILED', 'INVALID_TOKEN'] } },
      }),
    ]);

    const finalStatus =
      toSend.length === 0 && eligible.length === 0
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
            attemptedDevices: toSend.length,
            sentCount: totalSent,
            failureCount: totalFailed,
            deactivatedTokens: deactivatedNow,
            status: finalStatus,
          },
        },
      });
    }

    return {
      notificationId: notif.id,
      status: finalStatus,
      eligibleDevices: eligible.length,
      attemptedDevices: toSend.length,
      sentCount: totalSent,
      failureCount: totalFailed,
      deactivatedTokens: deactivatedNow,
      skippedDuplicateDevices: skippedDuplicates,
      lastError,
    };
  }

  async processScheduledPushes() {
    const now = new Date();
    const due = await this.prisma.adminNotification.findMany({
      where: { channel: 'PUSH', status: 'SCHEDULED', scheduledFor: { lte: now } },
      orderBy: { scheduledFor: 'asc' },
      take: 20,
    });
    const results: PushDispatchSummary[] = [];
    for (const item of due) {
      // Atomic compare-and-set prevents concurrent instances from dispatching duplicates
      const claimed = await this.prisma.adminNotification.updateMany({
        where: { id: item.id, status: 'SCHEDULED' },
        data: { status: 'SENDING' },
      });
      if (claimed.count === 0) continue;
      try {
        results.push(await this.dispatchNotification(item.id));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Scheduled push dispatch failed';
        this.logger.warn(`Scheduled push ${item.id} failed: ${msg}`);
      }
    }
    return results;
  }

  async listDeliveries(notificationId: string) {
    return this.prisma.notificationDeliveryLog.findMany({
      where: { notificationId },
      include: {
        deviceToken: { select: { platform: true, deviceName: true, language: true, isActive: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });
  }

  async devicesSummary() {
    const [activeTotal, inactiveTotal, byPlatform] = await Promise.all([
      this.prisma.devicePushToken.count({ where: { isActive: true } }),
      this.prisma.devicePushToken.count({ where: { isActive: false } }),
      this.prisma.devicePushToken.groupBy({
        by: ['platform', 'language'],
        where: { isActive: true },
        _count: true,
      }),
    ]);
    return { activeTotal, inactiveTotal, byPlatform };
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
