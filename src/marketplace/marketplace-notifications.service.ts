import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';
import { FcmSender } from '../notifications/notifications.module';

function interpolateTemplate(tpl: string, vars: Record<string, string | number>): string {
  let out = tpl;
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(`{{${k}}}`).join(String(v ?? ''));
  }
  return out;
}

@Injectable()
export class MarketplaceNotificationsService {
  private readonly logger = new Logger(MarketplaceNotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fcmSender: FcmSender,
  ) {}

  async emitEvent(params: {
    eventKey: string;
    userId: string;
    auctionId?: string;
    adId?: string;
    ctaTarget?: string;
    vars: Record<string, string | number>;
    bypassThrottle?: boolean;
  }): Promise<{ dispatched: boolean; reason?: string; notificationId?: string }> {
    const rule = await this.prisma.adNotificationRule.findUnique({ where: { eventKey: params.eventKey } });
    if (!rule || !rule.enabled) {
      return { dispatched: false, reason: 'RULE_DISABLED' };
    }

    const user = await this.prisma.user.findUnique({ where: { id: params.userId } });
    if (!user || user.status !== 'ACTIVE') {
      return { dispatched: false, reason: 'INACTIVE_USER' };
    }

    const auctionKey = params.auctionId ?? 'GLOBAL';
    if (!params.bypassThrottle && rule.cooldownSec > 0) {
      const throttle = await this.prisma.adNotificationThrottle.findUnique({
        where: { userId_auctionId_eventKey: { userId: params.userId, auctionId: auctionKey, eventKey: params.eventKey } },
      });
      if (throttle && Date.now() - throttle.lastSentAt.getTime() < rule.cooldownSec * 1000) {
        return { dispatched: false, reason: 'THROTTLED' };
      }
    }

    await this.prisma.adNotificationThrottle.upsert({
      where: { userId_auctionId_eventKey: { userId: params.userId, auctionId: auctionKey, eventKey: params.eventKey } },
      create: { userId: params.userId, auctionId: auctionKey, eventKey: params.eventKey, lastSentAt: new Date() },
      update: { lastSentAt: new Date() },
    });

    const devices = await this.prisma.devicePushToken.findMany({
      where: { userId: params.userId, isActive: true },
    });
    const lang = (devices[0]?.language ?? 'en').toLowerCase();

    const rawTitle = lang === 'hi' ? rule.titleHi : lang === 'mr' ? rule.titleMr : rule.titleEn;
    const rawBody = lang === 'hi' ? rule.bodyHi : lang === 'mr' ? rule.bodyMr : rule.bodyEn;
    const title = interpolateTemplate(rawTitle, params.vars);
    const body = interpolateTemplate(rawBody, params.vars);
    const ctaTarget =
      params.ctaTarget ??
      (params.auctionId ? `/marketplace/auction/${params.auctionId}` : params.adId ? `/marketplace/ad/${params.adId}` : '/marketplace');

    const notif = await this.prisma.adminNotification.create({
      data: {
        title,
        body,
        channel: 'PUSH',
        priority: params.eventKey === 'OUTBID' || params.eventKey === 'WINNER_CONFIRMED' ? 'HIGH' : 'NORMAL',
        category: 'MARKETING',
        language: lang,
        ctaTarget,
        targetSegmentJson: { userIds: [params.userId], eventKey: params.eventKey, auctionId: params.auctionId ?? null },
        syncInApp: true,
        triggeredByEvent: params.eventKey,
        status: 'PUBLISHED',
        approvalStatus: 'APPROVED',
        publishedAt: new Date(),
        sentCount: 0,
      },
    });

    let sentCount = 0;
    let failedCount = 0;
    if (devices.length > 0 && this.fcmSender.isReady() && user.notifyAlerts !== false) {
      try {
        const res = await this.fcmSender.sendPersonalizedBatch(
          devices.map((d) => ({
            token: d.token,
            notificationId: notif.id,
            title,
            body,
            priority: notif.priority,
            language: lang,
            channel: 'PUSH',
            ctaTarget,
            syncInApp: true,
          })),
        );
        for (let i = 0; i < res.length; i++) {
          const r = res[i];
          const dev = devices[i];
          if (r.success) sentCount++;
          else failedCount++;
          await this.prisma.notificationDeliveryLog.create({
            data: {
              notificationId: notif.id,
              userId: params.userId,
              deviceTokenId: dev.id,
              tokenMasked: dev.tokenMasked,
              status: r.success ? 'SENT' : 'FAILED',
              renderedTitle: title,
              renderedBody: body,
              providerMessageId: r.messageId ?? '',
              errorCode: r.errorCode ?? '',
              errorMessage: r.errorMessage ?? '',
              attemptCount: 1,
              deliveredAt: r.success ? new Date() : undefined,
            },
          });
        }
      } catch (err) {
        this.logger.warn(`Marketplace notification FCM error (${params.eventKey}): ${(err as Error).message}`);
      }
    }

    await this.prisma.adminNotification.update({
      where: { id: notif.id },
      data: { sentCount, failureCount: failedCount, deliveredCount: sentCount },
    });

    return { dispatched: true, notificationId: notif.id };
  }

  async dispatchTargetedManual(params: {
    actorId: string;
    title: string;
    body: string;
    userId?: string;
    auctionId?: string;
    ctaTarget?: string;
  }) {
    let targetUserIds: string[] = [];
    if (params.userId) {
      targetUserIds = [params.userId];
    } else if (params.auctionId) {
      const ads = await this.prisma.marketplaceAd.findMany({
        where: { auctionId: params.auctionId },
        select: { ownerUserId: true },
        distinct: ['ownerUserId'],
      });
      targetUserIds = ads.map((a) => a.ownerUserId);
    }

    const ctaTarget = params.ctaTarget ?? (params.auctionId ? `/marketplace/auction/${params.auctionId}` : '/marketplace');
    const createdIds: string[] = [];
    for (const uid of targetUserIds) {
      const devices = await this.prisma.devicePushToken.findMany({ where: { userId: uid, isActive: true } });
      const notif = await this.prisma.adminNotification.create({
        data: {
          title: params.title,
          body: params.body,
          channel: 'PUSH',
          priority: 'HIGH',
          category: 'MARKETING',
          language: 'ALL',
          ctaTarget,
          targetSegmentJson: { userIds: [uid], auctionId: params.auctionId ?? null },
          syncInApp: true,
          triggeredByEvent: 'MARKETPLACE_MANUAL',
          status: 'PUBLISHED',
          approvalStatus: 'APPROVED',
          createdByUserId: params.actorId,
          publishedAt: new Date(),
        },
      });
      createdIds.push(notif.id);
      if (devices.length > 0 && this.fcmSender.isReady()) {
        try {
          const res = await this.fcmSender.sendPersonalizedBatch(
            devices.map((d) => ({
              token: d.token,
              notificationId: notif.id,
              title: params.title,
              body: params.body,
              priority: 'HIGH',
              language: d.language ?? 'en',
              channel: 'PUSH',
              ctaTarget,
              syncInApp: true,
            })),
          );
          const sentCount = res.filter((x) => x.success).length;
          await this.prisma.adminNotification.update({
            where: { id: notif.id },
            data: { sentCount, failureCount: res.length - sentCount, deliveredCount: sentCount },
          });
        } catch (err) {
          this.logger.warn(`Targeted notification FCM error: ${(err as Error).message}`);
        }
      }
    }
    return { sentToUsers: targetUserIds.length, notificationIds: createdIds };
  }
}
