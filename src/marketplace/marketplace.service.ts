import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../common/authenticated-user';
import { AuditService } from '../common/audit/audit.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { S3Signer } from '../media/media.module';
import { RazorpayService } from '../subscriptions/razorpay.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.module';
import {
  DEFAULT_AD_CATEGORIES,
  DEFAULT_AD_MARKETPLACE_CONFIG,
  DEFAULT_AD_NOTIFICATION_RULES,
  INDIA_GEO_SEEDS,
  buildNormalizedGeoKey,
  normalizeGeoSegment,
} from './geo.data';
import {
  AddAuctionSlotsDto,
  AdMediaUploadDto,
  AdminVerifyPaymentDto,
  CreateAdCommentDto,
  CreateAuctionDto,
  CreateGeoLocationDto,
  CreateMarketplaceAdDto,
  InitAdPaymentDto,
  MergeGeoLocationDto,
  ModerateAdDto,
  ModerateCommentDto,
  PlaceBidDto,
  ProcessAdRefundDto,
  RateAdDto,
  ReportAdCommentDto,
  ReportAdDto,
  RequestAdRefundDto,
  ReviewSlotRequestDto,
  SimulateDuplicateConflictDto,
  SubmitSlotRequestDto,
  SubmitUpiPaymentDto,
  TargetAdNotifDto,
  TrackAdEventDto,
  UpdateAdNotifRuleDto,
  UpdateAuctionDto,
  UpdateGeoLocationDto,
  UpdateMarketplaceConfigDto,
  UpdatePaymentGatewayDto,
  UpsertAdCategoryDto,
  VerifyRazorpayAdPaymentDto,
} from './marketplace.dto';
import { MarketplaceNotificationsService } from './marketplace-notifications.service';

const ACTIVE_BIDDING_AD_STATUSES = ['SUBMITTED', 'IN_AUCTION', 'OUT_OF_TOP_50'];

@Injectable()
export class MarketplaceService implements OnModuleInit {
  private readonly logger = new Logger(MarketplaceService.name);
  private seeded = false;
  private readonly s3Bucket: string;
  private readonly publicApiBase: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly razorpay: RazorpayService,
    private readonly s3: S3Signer,
    private readonly notifications: MarketplaceNotificationsService,
    private readonly subscriptions: SubscriptionsService,
  ) {
    this.s3Bucket = (this.config.get<string>('S3_BUCKET') ?? '').trim();
    this.publicApiBase = (this.config.get<string>('PUBLIC_API_BASE_URL') ?? '').trim().replace(/\/+$/, '');
  }

  onModuleInit() {
    this.subscriptions.registerAdWebhook((orderId, paymentId, failed) =>
      this.handleWebhookCaptureForAd(orderId, paymentId, Boolean(failed)),
    );
  }

  async ensureSeeded() {
    if (this.seeded) return;
    const [geoCount, gw, ruleCount, catCount] = await Promise.all([
      this.prisma.geoLocation.count(),
      this.prisma.adPaymentGatewayConfig.findUnique({ where: { id: 'default' } }),
      this.prisma.adNotificationRule.count(),
      this.prisma.adBusinessCategory.count(),
    ]);

    if (geoCount === 0) {
      for (const s of INDIA_GEO_SEEDS) {
        const key = buildNormalizedGeoKey(s.level, s.state, s.district, s.city, s.village);
        await this.prisma.geoLocation.upsert({
          where: { normalizedKey: key },
          create: {
            level: s.level,
            state: s.state,
            district: s.district,
            city: s.city,
            village: s.village ?? null,
            normalizedKey: key,
            defaultSlotCapacity: 50,
            startingBid: s.startingBid ?? 500,
            minBidIncrement: s.minBidIncrement ?? 50,
            villageAuctionsEnabled: false,
            isActive: true,
          },
          update: {},
        });
      }
    }

    if (!gw) {
      await this.prisma.adPaymentGatewayConfig.create({
        data: {
          id: 'default',
          mode: 'BOTH',
          razorpayEnabled: true,
          razorpayKeyId: this.razorpay.publicKeyId ?? null,
          upiEnabled: true,
          upiId: '',
          upiPayeeName: 'Dukan Sathi Marketplace',
          requireUpiScreenshot: true,
          paymentDeadlineHours: 24,
          winnerConfirmHours: 48,
          allowedGeoLevelsJson: ['STATE', 'DISTRICT', 'CITY'],
        },
      });
    }

    if (ruleCount < DEFAULT_AD_NOTIFICATION_RULES.length) {
      for (const r of DEFAULT_AD_NOTIFICATION_RULES) {
        await this.prisma.adNotificationRule.upsert({
          where: { eventKey: r.eventKey },
          create: { ...r, enabled: true },
          update: {},
        });
      }
    }

    if (catCount === 0) {
      for (const c of DEFAULT_AD_CATEGORIES) {
        await this.prisma.adBusinessCategory.upsert({
          where: { kind_nameEn: { kind: c.kind, nameEn: c.nameEn } },
          create: { ...c, isActive: true },
          update: {},
        });
      }
    }

    const mktCfg = await this.prisma.adMarketplaceConfig.findUnique({ where: { id: 'default' } });
    if (!mktCfg) {
      await this.prisma.adMarketplaceConfig.create({
        data: {
          id: 'default',
          pageBuilderJson: DEFAULT_AD_MARKETPLACE_CONFIG.pageBuilderJson as object,
          formSchemaJson: DEFAULT_AD_MARKETPLACE_CONFIG.formSchemaJson as object,
          top5ConfigJson: DEFAULT_AD_MARKETPLACE_CONFIG.top5ConfigJson as object,
          schemaVersion: 1,
        },
      });
    }

    this.seeded = true;
  }

  /**
   * Synchronizes auction deadlines and scheduled/expired ad transitions based on server clock.
   * Client clock is never trusted.
   */
  async syncAuctionTimers(targetAuctionId?: string) {
    const now = new Date();
    const dueStart = await this.prisma.adAuction.findMany({
      where: {
        ...(targetAuctionId ? { id: targetAuctionId } : {}),
        lifecycleStatus: { in: ['SCHEDULED', 'REGISTRATION_OPEN'] },
        startsAt: { lte: now },
        endsAt: { gt: now },
        pausedAt: null,
      },
      select: { id: true },
    });
    if (dueStart.length > 0) {
      await this.prisma.adAuction.updateMany({
        where: { id: { in: dueStart.map((x) => x.id) } },
        data: { lifecycleStatus: 'BIDDING_LIVE' },
      });
    }

    const dueClose = await this.prisma.adAuction.findMany({
      where: {
        ...(targetAuctionId ? { id: targetAuctionId } : {}),
        OR: [
          { lifecycleStatus: { in: ['BIDDING_LIVE', 'AUCTION_CLOSING'] }, endsAt: { lte: now } },
          { lifecycleStatus: 'RESULTS_PROCESSING', resultProcessingEndsAt: { not: null, lte: now } },
        ],
      },
      select: { id: true },
    });
    for (const a of dueClose) {
      await this.finalizeAuctionClosure(a.id, 'SYSTEM_DEADLINE');
    }

    const dueActivate = await this.prisma.marketplaceAd.findMany({
      where: { lifecycleStatus: 'AD_SCHEDULED', publishedAt: { lte: now } },
      select: { id: true, ownerUserId: true, auctionId: true, city: true, title: true, businessName: true },
    });
    for (const ad of dueActivate) {
      await this.prisma.marketplaceAd.update({
        where: { id: ad.id },
        data: { lifecycleStatus: 'AD_LIVE' },
      });
      await this.notifications.emitEvent({
        eventKey: 'AD_LIVE',
        userId: ad.ownerUserId,
        auctionId: ad.auctionId,
        adId: ad.id,
        ctaTarget: `/marketplace/ad/${ad.id}`,
        vars: { city: ad.city, title: ad.title, businessName: ad.businessName },
        bypassThrottle: true,
      });
    }

    const dueExpire = await this.prisma.marketplaceAd.findMany({
      where: { lifecycleStatus: 'AD_LIVE', expiresAt: { not: null, lte: now } },
      select: { id: true, ownerUserId: true, auctionId: true, city: true, title: true, businessName: true },
    });
    for (const ad of dueExpire) {
      await this.prisma.marketplaceAd.update({
        where: { id: ad.id },
        data: { lifecycleStatus: 'AD_EXPIRED' },
      });
      await this.notifications.emitEvent({
        eventKey: 'AD_EXPIRED',
        userId: ad.ownerUserId,
        auctionId: ad.auctionId,
        adId: ad.id,
        vars: { city: ad.city, title: ad.title, businessName: ad.businessName },
        bypassThrottle: true,
      });
    }
  }

  private async recomputeRankingTx(tx: Prisma.TransactionClient, auctionId: string, slotCapacity: number) {
    const ads = await tx.marketplaceAd.findMany({
      where: {
        auctionId,
        highestBidAmount: { not: null },
        lifecycleStatus: {
          in: ['SUBMITTED', 'IN_AUCTION', 'OUT_OF_TOP_50', 'WON_PENDING_PAYMENT', 'PAYMENT_SUBMITTED', 'PAYMENT_VERIFIED', 'ADMIN_APPROVED', 'AD_SCHEDULED', 'AD_LIVE'],
        },
      },
    });

    const bids = await tx.adAuctionBid.findMany({
      where: { auctionId, isValid: true },
      orderBy: [{ amount: 'desc' }, { serverTimestamp: 'asc' }, { serverSequence: 'asc' }],
    });

    const earliestTopBidMeta = new Map<string, { ts: number; seq: number }>();
    for (const b of bids) {
      const ad = ads.find((x) => x.id === b.adId);
      if (!ad || ad.highestBidAmount == null) continue;
      if (Number(b.amount) === Number(ad.highestBidAmount) && !earliestTopBidMeta.has(b.adId)) {
        earliestTopBidMeta.set(b.adId, { ts: b.serverTimestamp.getTime(), seq: b.serverSequence });
      }
    }

    const sorted = [...ads].sort((a, b) => {
      const diff = Number(b.highestBidAmount ?? 0) - Number(a.highestBidAmount ?? 0);
      if (diff !== 0) return diff;
      const ma = earliestTopBidMeta.get(a.id) ?? { ts: a.createdAt.getTime(), seq: 0 };
      const mb = earliestTopBidMeta.get(b.id) ?? { ts: b.createdAt.getTime(), seq: 0 };
      if (ma.ts !== mb.ts) return ma.ts - mb.ts;
      if (ma.seq !== mb.seq) return ma.seq - mb.seq;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });

    const previousState = new Map<string, { rank: number | null; status: string }>();
    for (const ad of ads) {
      previousState.set(ad.id, { rank: ad.currentRank, status: ad.lifecycleStatus });
    }

    const nextState = new Map<string, { rank: number; status: string; ownerUserId: string; businessName: string; city: string; amount: number }>();
    const pendingUpdates: Array<{ id: string; currentRank: number; slotNumber: number | null; lifecycleStatus: string }> = [];
    for (let i = 0; i < sorted.length; i++) {
      const ad = sorted[i];
      const rank = i + 1;
      const inTop = rank <= slotCapacity;
      const targetSlot = inTop ? rank : null;
      let nextStatus = ad.lifecycleStatus;
      if (ACTIVE_BIDDING_AD_STATUSES.includes(ad.lifecycleStatus)) {
        nextStatus = inTop ? 'IN_AUCTION' : 'OUT_OF_TOP_50';
      }
      if (ad.currentRank !== rank || ad.slotNumber !== targetSlot || ad.lifecycleStatus !== nextStatus) {
        pendingUpdates.push({
          id: ad.id,
          currentRank: rank,
          slotNumber: targetSlot,
          lifecycleStatus: nextStatus,
        });
      }
      nextState.set(ad.id, {
        rank,
        status: nextStatus,
        ownerUserId: ad.ownerUserId,
        businessName: ad.businessName,
        city: ad.city,
        amount: Number(ad.highestBidAmount ?? 0),
      });
    }

    if (pendingUpdates.length > 0) {
      await Promise.all(
        pendingUpdates.map((u) =>
          tx.marketplaceAd.update({
            where: { id: u.id },
            data: {
              currentRank: u.currentRank,
              slotNumber: u.slotNumber,
              lifecycleStatus: u.lifecycleStatus,
            },
          }),
        ),
      );
    }

    return { previousState, nextState, sortedIds: sorted.map((s) => s.id) };
  }

  // ---------------- PUBLIC / LOCATION / TOP-5 CAROUSEL ----------------

  async searchGeoLocations(query?: string, level?: string) {
    await this.ensureSeeded();
    const gw = await this.prisma.adPaymentGatewayConfig.findUnique({ where: { id: 'default' } });
    const allowedLevels = Array.isArray(gw?.allowedGeoLevelsJson)
      ? (gw!.allowedGeoLevelsJson as string[]).map((x) => x.toUpperCase())
      : ['STATE', 'DISTRICT', 'CITY'];
    const q = (query ?? '').trim().toLowerCase();
    const normQ = normalizeGeoSegment(query);
    const reqLvl = level ? level.toUpperCase() : undefined;

    const rows = await this.prisma.geoLocation.findMany({
      where: {
        isActive: true,
        mergedIntoId: null,
        level: reqLvl ? reqLvl : { in: allowedLevels },
      },
      orderBy: [{ state: 'asc' }, { district: 'asc' }, { city: 'asc' }, { village: 'asc' }],
      take: 300,
    });

    const mapped = rows.map((r) => ({
      ...r,
      startingBid: Number(r.startingBid),
      minBidIncrement: Number(r.minBidIncrement),
    }));

    if (!q) return { allowedLevels, locations: mapped };
    const filtered = mapped.filter((r) => {
      const hay = `${r.state} ${r.district} ${r.city} ${r.village ?? ''} ${r.normalizedKey}`.toLowerCase();
      return hay.includes(q) || (normQ.length > 0 && r.normalizedKey.includes(normQ));
    });
    return { allowedLevels, locations: filtered };
  }

  async resolveCityLocation(input: { geoLocationId?: string; state?: string; district?: string; city?: string; village?: string }) {
    await this.ensureSeeded();
    if (input.geoLocationId) {
      const found = await this.prisma.geoLocation.findUnique({ where: { id: input.geoLocationId } });
      if (found) return found;
    }
    const cityNorm = normalizeGeoSegment(input.city);
    const stateNorm = normalizeGeoSegment(input.state);
    const districtNorm = normalizeGeoSegment(input.district);
    const villageNorm = normalizeGeoSegment(input.village);

    if (villageNorm) {
      const vRow = await this.prisma.geoLocation.findFirst({
        where: { level: 'VILLAGE', isActive: true, normalizedKey: { contains: villageNorm } },
      });
      if (vRow && vRow.villageAuctionsEnabled) return vRow;
    }

    if (cityNorm) {
      const exactKey = stateNorm && districtNorm ? buildNormalizedGeoKey('CITY', stateNorm, districtNorm, cityNorm) : undefined;
      if (exactKey) {
        const g = await this.prisma.geoLocation.findUnique({ where: { normalizedKey: exactKey } });
        if (g) return g;
      }
      const candidates = await this.prisma.geoLocation.findMany({
        where: { level: 'CITY', isActive: true },
      });
      const hit = candidates.find(
        (c) =>
          normalizeGeoSegment(c.city) === cityNorm &&
          (!stateNorm || normalizeGeoSegment(c.state) === stateNorm),
      );
      if (hit) return hit;
    }

    return null;
  }

  async getCityTop5Carousel(params: { geoLocationId?: string; city?: string; state?: string; district?: string; village?: string }) {
    await this.ensureSeeded();
    await this.syncAuctionTimers();
    const loc = await this.resolveCityLocation(params);
    const normalizedGeoKey = loc?.normalizedKey
      ?? (params.city ? buildNormalizedGeoKey(params.village ? 'VILLAGE' : 'CITY', params.state || '', params.district || params.city, params.city, params.village) : '');

    if (!normalizedGeoKey) {
      return { location: null, normalizedGeoKey: '', winners: [] };
    }

    const now = new Date();
    const winners = await this.prisma.marketplaceAd.findMany({
      where: {
        normalizedGeoKey,
        lifecycleStatus: 'AD_LIVE',
        AND: [
          { OR: [{ publishedAt: null }, { publishedAt: { lte: now } }] },
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        ],
      },
      orderBy: [{ currentRank: 'asc' }, { highestBidAmount: 'desc' }, { publishedAt: 'asc' }],
      take: 5,
    });

    return {
      location: loc,
      normalizedGeoKey,
      winners: winners.map((w, idx) => ({
        ...w,
        placementRank: w.currentRank ?? idx + 1,
        originalPrice: w.originalPrice != null ? Number(w.originalPrice) : null,
        offerPrice: w.offerPrice != null ? Number(w.offerPrice) : null,
        highestBidAmount: w.highestBidAmount != null ? Number(w.highestBidAmount) : null,
      })),
    };
  }

  async getMarketplaceHome(user: AuthenticatedUser, params: { geoLocationId?: string; city?: string; state?: string; district?: string; village?: string }) {
    await this.ensureSeeded();
    await this.syncAuctionTimers();

    const biz = await this.prisma.business.findUnique({ where: { id: user.businessId } });
    // Source of truth is ALWAYS the user's registered Shop Profile location when bound, falling back safely to params if pre-profile
    const effectiveGeoId = biz?.geoLocationId ?? params.geoLocationId ?? undefined;
    const effectiveState = biz?.stateName ?? params.state ?? undefined;
    const effectiveDistrict = biz?.districtName ?? params.district ?? undefined;
    const effectiveCity = biz?.city ?? params.city ?? 'Sangamner';
    const effectiveVillage = biz?.villageName ?? params.village ?? undefined;

    const loc = await this.resolveCityLocation({
      geoLocationId: effectiveGeoId,
      state: effectiveState,
      district: effectiveDistrict,
      city: effectiveCity,
      village: effectiveVillage,
    });

    const normalizedGeoKey = loc?.normalizedKey ?? '';
    const [top5, auctions, categories, gateway, myAdsCount, mktConfig] = await Promise.all([
      normalizedGeoKey ? this.getCityTop5Carousel({ geoLocationId: loc?.id, city: loc?.city }) : Promise.resolve({ winners: [], normalizedGeoKey: '' }),
      normalizedGeoKey
        ? this.prisma.adAuction.findMany({
            where: {
              normalizedGeoKey,
              lifecycleStatus: { in: ['SCHEDULED', 'REGISTRATION_OPEN', 'BIDDING_LIVE', 'AUCTION_CLOSING', 'RESULTS_PROCESSING', 'AUCTION_CLOSED', 'WINNER_VERIFICATION', 'PAYMENT_VERIFICATION'] },
            },
            include: { _count: { select: { ads: true, bids: true } } },
            orderBy: [{ createdAt: 'desc' }],
            take: 10,
          })
        : Promise.resolve([]),
      this.prisma.adBusinessCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.adPaymentGatewayConfig.findUnique({ where: { id: 'default' } }),
      this.prisma.marketplaceAd.count({ where: { businessId: user.businessId } }),
      this.prisma.adMarketplaceConfig.findUnique({ where: { id: 'default' } }),
    ]);

    const feedData = await this.getCityFeed50(
      {
        geoLocationId: loc?.id,
        city: loc?.city ?? effectiveCity,
        state: loc?.state ?? effectiveState,
        district: loc?.district ?? effectiveDistrict,
        auctionId: auctions[0]?.id,
      },
      user.userId,
    );

    return {
      location: loc
        ? { ...loc, startingBid: Number(loc.startingBid), minBidIncrement: Number(loc.minBidIncrement) }
        : null,
      registeredLocation: {
        state: biz?.stateName ?? loc?.state ?? 'Maharashtra',
        district: biz?.districtName ?? loc?.district ?? 'Ahilyanagar',
        city: biz?.city ?? loc?.city ?? 'Sangamner',
        pinCode: biz?.pinCode ?? '',
        geoLocationId: loc?.id ?? biz?.geoLocationId ?? null,
      },
      normalizedGeoKey,
      topWinners: top5.winners,
      feedAds: feedData.feedAds,
      slotsGrid: feedData.slotsGrid,
      slotSummary: feedData.slotSummary,
      activeAuctions: auctions.map((a) => ({
        ...a,
        startingBid: Number(a.startingBid),
        minBidIncrement: Number(a.minBidIncrement),
      })),
      categories,
      myAdsCount,
      builderConfig: mktConfig ?? DEFAULT_AD_MARKETPLACE_CONFIG,
      rulesSummary: {
        termsAndConditions: gateway?.termsAndConditions ?? '',
        refundPolicy: gateway?.refundPolicy ?? '',
        allowedGeoLevels: gateway?.allowedGeoLevelsJson ?? ['STATE', 'DISTRICT', 'CITY'],
        paymentMode: gateway?.mode ?? 'BOTH',
      },
    };
  }

  /**
   * Returns up to 50 complete advertisement cards vertically + real numbered 1..N slot occupancy grid
   * strictly isolated to the resolved normalized city.
   */
  async getCityFeed50(
    params: { geoLocationId?: string; city?: string; state?: string; district?: string; village?: string; auctionId?: string },
    viewerUserId?: string,
  ) {
    await this.ensureSeeded();
    const loc = await this.resolveCityLocation(params);
    const normalizedGeoKey =
      loc?.normalizedKey ??
      (params.city ? buildNormalizedGeoKey('CITY', params.state || '', params.district || params.city, params.city) : '');

    if (!normalizedGeoKey) {
      return {
        normalizedGeoKey: '',
        slotSummary: { totalSlots: 50, occupiedSlots: 0, availableSlots: 50, pendingReservations: 0, totalParticipants: 0, auctionStatus: 'NONE' },
        slotsGrid: Array.from({ length: 50 }, (_, idx) => ({ slotNumber: idx + 1, status: 'AVAILABLE' })),
        feedAds: [],
      };
    }

    const activeAuc = params.auctionId
      ? await this.prisma.adAuction.findUnique({ where: { id: params.auctionId } })
      : await this.prisma.adAuction.findFirst({
          where: { normalizedGeoKey, lifecycleStatus: { not: 'CANCELLED' } },
          orderBy: { createdAt: 'desc' },
        });

    const totalSlots = activeAuc?.slotCapacity ?? loc?.defaultSlotCapacity ?? 50;
    const [reservations, liveAds, participantCount] = await Promise.all([
      activeAuc
        ? this.prisma.adSlotReservation.findMany({
            where: { auctionId: activeAuc.id, status: { not: 'RELEASED' } },
            include: { ad: { select: { id: true, title: true, businessName: true, lifecycleStatus: true, highestBidAmount: true, currentRank: true } } },
            orderBy: { reservedAt: 'asc' },
          })
        : Promise.resolve([]),
      this.prisma.marketplaceAd.findMany({
        where: {
          normalizedGeoKey,
          lifecycleStatus: 'AD_LIVE',
        },
        include: {
          comments: {
            where: { status: 'ACTIVE', parentId: null },
            orderBy: { createdAt: 'desc' },
            take: 3,
          },
          interactions: {
            where: { liked: true },
            select: { userId: true, userName: true, userAvatarUrl: true },
            take: 5,
          },
        },
        orderBy: [{ currentRank: 'asc' }, { highestBidAmount: 'desc' }, { publishedAt: 'asc' }],
        take: totalSlots,
      }),
      activeAuc
        ? this.prisma.marketplaceAd.count({
            where: { auctionId: activeAuc.id, lifecycleStatus: { notIn: ['DRAFT', 'AD_REJECTED'] } },
          })
        : Promise.resolve(0),
    ]);

    const viewerInteractions =
      viewerUserId && liveAds.length > 0
        ? await this.prisma.adSocialInteraction.findMany({
            where: { userId: viewerUserId, adId: { in: liveAds.map((a) => a.id) } },
          })
        : [];
    const viewerMap = new Map(viewerInteractions.map((i) => [i.adId, i]));

    const resBySlot = new Map<number, (typeof reservations)[number]>();
    for (const r of reservations) {
      if (!resBySlot.has(r.slotNumber)) resBySlot.set(r.slotNumber, r);
    }
    const liveBySlot = new Map<number, (typeof liveAds)[number]>();
    for (let idx = 0; idx < liveAds.length; idx++) {
      const ad = liveAds[idx];
      liveBySlot.set(ad.slotNumber ?? ad.currentRank ?? idx + 1, ad);
    }

    let occupiedCount = 0;
    let pendingReservations = 0;
    const slotsGrid = Array.from({ length: totalSlots }, (_, idx) => {
      const slotNum = idx + 1;
      const liveAd = liveBySlot.get(slotNum);
      const res = resBySlot.get(slotNum);
      let status = activeAuc && ['BIDDING_LIVE', 'REGISTRATION_OPEN', 'AUCTION_CLOSING'].includes(activeAuc.lifecycleStatus)
        ? 'BIDDING_ELIGIBLE'
        : 'AVAILABLE';
      let adSummary: Record<string, unknown> | null = null;

      if (res?.status === 'BLOCKED') {
        status = 'TEMPORARILY_BLOCKED';
      } else if (liveAd) {
        status = 'PUBLISHED';
        occupiedCount++;
        adSummary = {
          adId: liveAd.id,
          businessName: liveAd.businessName,
          title: liveAd.title,
          bidAmount: liveAd.highestBidAmount != null ? Number(liveAd.highestBidAmount) : 0,
        };
      } else if (res) {
        if (res.status === 'CONFIRMED') {
          status = 'CONFIRMED';
          occupiedCount++;
        } else if (res.paymentStatus === 'PAID') {
          status = 'AWAITING_ADMIN_APPROVAL';
          occupiedCount++;
        } else if (res.paymentStatus === 'PENDING_VERIFICATION' || res.ad.lifecycleStatus === 'WON_PENDING_PAYMENT') {
          status = 'PAYMENT_PENDING';
          pendingReservations++;
        } else {
          status = 'RESERVED';
          pendingReservations++;
        }
        adSummary = {
          adId: res.adId,
          businessName: res.ad.businessName,
          title: res.ad.title,
          bidAmount: Number(res.bidAmount),
        };
      }

      return {
        slotNumber: slotNum,
        status,
        ad: adSummary,
      };
    });

    return {
      normalizedGeoKey,
      slotSummary: {
        totalSlots,
        occupiedSlots: occupiedCount,
        availableSlots: Math.max(0, totalSlots - occupiedCount - pendingReservations),
        pendingReservations,
        totalParticipants: participantCount,
        auctionStatus: activeAuc?.lifecycleStatus ?? 'NONE',
      },
      slotsGrid,
      feedAds: liveAds.map((a, idx) => {
        const vi = viewerMap.get(a.id);
        return {
          ...a,
          placementRank: a.currentRank ?? idx + 1,
          originalPrice: a.originalPrice != null ? Number(a.originalPrice) : null,
          offerPrice: a.offerPrice != null ? Number(a.offerPrice) : null,
          highestBidAmount: a.highestBidAmount != null ? Number(a.highestBidAmount) : null,
          ratingAvg: Number(a.ratingAvg ?? 0),
          userLiked: vi?.liked ?? false,
          userSaved: vi?.saved ?? false,
          userRating: vi?.rating ?? null,
          likedByAvatars: a.interactions,
        };
      }),
    };
  }

  // ---------------- LIVE AUCTION & ATOMIC BIDDING ----------------

  async getAuctionLive(user: AuthenticatedUser, auctionId: string) {
    await this.ensureSeeded();
    await this.syncAuctionTimers(auctionId);
    const auction = await this.prisma.adAuction.findUnique({
      where: { id: auctionId },
      include: { geoLocation: true },
    });
    if (!auction) throw new NotFoundException('Auction not found');

    const [leaderboardAds, myAds, myBids, allParticipantsCount, reservations] = await Promise.all([
      this.prisma.marketplaceAd.findMany({
        where: {
          auctionId,
          highestBidAmount: { not: null },
          lifecycleStatus: { notIn: ['DRAFT', 'AD_REJECTED', 'AD_SUSPENDED'] },
        },
        orderBy: [{ currentRank: 'asc' }, { highestBidAmount: 'desc' }],
        take: Math.max(auction.slotCapacity + 25, 75),
        select: {
          id: true,
          ownerUserId: true,
          ownerName: true,
          businessId: true,
          businessName: true,
          businessCategory: true,
          title: true,
          offerHeadline: true,
          coverImageUrl: true,
          logoUrl: true,
          city: true,
          currentRank: true,
          slotNumber: true,
          highestBidAmount: true,
          lifecycleStatus: true,
          updatedAt: true,
        },
      }),
      this.prisma.marketplaceAd.findMany({
        where: { auctionId, businessId: user.businessId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.adAuctionBid.findMany({
        where: { auctionId, businessId: user.businessId },
        orderBy: { serverTimestamp: 'desc' },
        take: 40,
      }),
      this.prisma.marketplaceAd.count({
        where: { auctionId, highestBidAmount: { not: null }, lifecycleStatus: { notIn: ['DRAFT', 'AD_REJECTED'] } },
      }),
      this.prisma.adSlotReservation.findMany({
        where: { auctionId, businessId: user.businessId },
      }),
    ]);

    const highestBid = leaderboardAds.length > 0 ? Number(leaderboardAds[0].highestBidAmount ?? 0) : 0;
    const thresholdTop50 =
      leaderboardAds.length >= auction.slotCapacity
        ? Number(leaderboardAds[auction.slotCapacity - 1].highestBidAmount ?? 0)
        : Number(auction.startingBid);

    const remainingMs = Math.max(0, auction.endsAt.getTime() - Date.now());
    const processingRemainingMs = auction.resultProcessingEndsAt
      ? Math.max(0, auction.resultProcessingEndsAt.getTime() - Date.now())
      : 0;
    const ownerIds = [...new Set(leaderboardAds.map((x) => x.ownerUserId))];
    const ownerProfiles = ownerIds.length > 0
      ? await this.prisma.user.findMany({
          where: { id: { in: ownerIds } },
          select: { id: true, displayName: true, avatarUrl: true },
        })
      : [];
    const ownerMap = new Map(ownerProfiles.map((u) => [u.id, u]));

    return {
      auction: {
        ...auction,
        startingBid: Number(auction.startingBid),
        minBidIncrement: Number(auction.minBidIncrement),
        remainingMs,
        processingRemainingMs,
      },
      serverNowIso: new Date().toISOString(),
      highestBid,
      minIncrement: Number(auction.minBidIncrement),
      thresholdTop50,
      totalParticipants: allParticipantsCount,
      leaderboard: leaderboardAds.map((x, idx) => {
        const owner = ownerMap.get(x.ownerUserId);
        return {
          ...x,
          bidderName: owner?.displayName || x.ownerName || x.businessName,
          bidderAvatarUrl: owner?.avatarUrl ?? null,
          bidTimestamp: x.updatedAt,
          rank: x.currentRank ?? idx + 1,
          highestBidAmount: Number(x.highestBidAmount ?? 0),
          isMine: x.businessId === user.businessId,
        };
      }),
      myAds: myAds.map((a) => ({
        ...a,
        highestBidAmount: a.highestBidAmount != null ? Number(a.highestBidAmount) : null,
      })),
      myBids: myBids.map((b) => ({ ...b, amount: Number(b.amount) })),
      myReservations: reservations.map((r) => ({ ...r, bidAmount: Number(r.bidAmount) })),
    };
  }

  async createMarketplaceAd(user: AuthenticatedUser, dto: CreateMarketplaceAdDto) {
    await this.ensureSeeded();
    await this.syncAuctionTimers(dto.auctionId);

    const [auction, geo, gw] = await Promise.all([
      this.prisma.adAuction.findUnique({ where: { id: dto.auctionId } }),
      this.prisma.geoLocation.findUnique({ where: { id: dto.geoLocationId } }),
      this.prisma.adPaymentGatewayConfig.findUnique({ where: { id: 'default' } }),
    ]);
    if (!auction) throw new NotFoundException('Auction not found');
    if (!geo || !geo.isActive) throw new BadRequestException('Selected location is invalid or inactive');

    const allowedLevels = Array.isArray(gw?.allowedGeoLevelsJson)
      ? (gw!.allowedGeoLevelsJson as string[]).map((x) => x.toUpperCase())
      : ['STATE', 'DISTRICT', 'CITY'];
    if (!allowedLevels.includes(geo.level.toUpperCase())) {
      throw new ForbiddenException(`${geo.level}-level auctions are currently disabled by Admin.`);
    }
    if (auction.normalizedGeoKey !== geo.normalizedKey) {
      throw new BadRequestException(`Location mismatch: ad targeting (${geo.normalizedKey}) must match auction (${auction.normalizedGeoKey}).`);
    }
    if (!['REGISTRATION_OPEN', 'BIDDING_LIVE', 'SCHEDULED'].includes(auction.lifecycleStatus)) {
      throw new BadRequestException(`Auction is currently ${auction.lifecycleStatus} and not accepting new ads.`);
    }

    const ad = await this.prisma.marketplaceAd.create({
      data: {
        businessId: user.businessId,
        ownerUserId: user.userId,
        auctionId: auction.id,
        geoLocationId: geo.id,
        geoLevel: auction.geoLevel,
        normalizedGeoKey: auction.normalizedGeoKey,
        state: dto.state.trim(),
        district: dto.district.trim(),
        city: dto.city.trim(),
        village: dto.village?.trim() || null,
        pinCode: dto.pinCode.trim(),
        businessName: dto.businessName.trim(),
        businessCategory: dto.businessCategory.trim(),
        businessSubcategory: dto.businessSubcategory?.trim() ?? '',
        businessDescription: dto.businessDescription.trim(),
        ownerName: dto.ownerName.trim(),
        businessAddress: dto.businessAddress.trim(),
        logoUrl: dto.logoUrl?.trim() || null,
        coverImageUrl: dto.coverImageUrl.trim(),
        bannerImageUrl: dto.bannerImageUrl?.trim() || dto.coverImageUrl.trim(),
        mediaGalleryJson: dto.mediaGallery ?? [],
        videoUrlsJson: dto.videoUrls ?? [],
        gifUrlsJson: dto.gifUrls ?? [],
        videoThumbnailsJson: dto.videoThumbnails ?? [],
        mobile: dto.mobile.trim(),
        whatsappNumber: dto.whatsappNumber.trim(),
        email: dto.email?.trim() || null,
        website: dto.website?.trim() || null,
        mapLink: dto.mapLink?.trim() || null,
        showCallButton: dto.showCallButton ?? true,
        showWhatsappButton: dto.showWhatsappButton ?? true,
        showDirections: dto.showDirections ?? true,
        openingTime: dto.openingTime?.trim() || '09:00',
        closingTime: dto.closingTime?.trim() || '21:00',
        weeklyHoliday: dto.weeklyHoliday?.trim() || 'None',
        isOpenOverride: dto.isOpenOverride ?? 'AUTO',
        title: dto.title.trim(),
        offerTitle: dto.offerTitle?.trim() ?? '',
        offerHeadline: dto.offerHeadline.trim(),
        offerDescription: dto.offerDescription.trim(),
        offerDetailsJson: dto.offerDetails ?? [],
        buyXGetY: dto.buyXGetY?.trim() ?? '',
        productDetails: dto.productDetails?.trim() ?? '',
        originalPrice: dto.originalPrice ?? null,
        offerPrice: dto.offerPrice ?? null,
        discountPercent: dto.discountPercent ?? null,
        offerStartsAt: dto.offerStartsAt ? new Date(dto.offerStartsAt) : null,
        offerExpiresAt: dto.offerExpiresAt ? new Date(dto.offerExpiresAt) : null,
        termsAndConditions: dto.termsAndConditions?.trim() || null,
        formSchemaVersion: dto.formSchemaVersion ?? 1,
        customFieldsJson: (dto.customFields ?? {}) as object,
        lifecycleStatus: dto.saveAsDraft ? 'DRAFT' : 'SUBMITTED',
      },
    });

    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'CREATE',
      entityType: 'MarketplaceAd',
      entityId: ad.id,
      after: { auctionId: auction.id, normalizedGeoKey: auction.normalizedGeoKey, city: ad.city },
    });

    return {
      ...ad,
      originalPrice: ad.originalPrice != null ? Number(ad.originalPrice) : null,
      offerPrice: ad.offerPrice != null ? Number(ad.offerPrice) : null,
    };
  }

  /**
   * Concurrency-safe atomic bid placement using row-level PostgreSQL FOR UPDATE lock
   * on the parent auction row. Ties break by earliest server timestamp & sequence.
   */
  async placeBid(user: AuthenticatedUser, auctionId: string, dto: PlaceBidDto) {
    await this.ensureSeeded();
    await this.syncAuctionTimers(auctionId);

    const amountNum = Number(dto.amount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      throw new BadRequestException('Invalid bid amount');
    }

    const txResult = await this.prisma.$transaction(async (tx) => {
      // Acquire exclusive row lock on the auction row to prevent rank/tie-break race conditions
      await tx.$queryRaw`SELECT id FROM "ad_auctions" WHERE id = ${auctionId} FOR UPDATE`;

      const auction = await tx.adAuction.findUnique({ where: { id: auctionId } });
      if (!auction) throw new NotFoundException('Auction not found');
      if (auction.pausedAt) throw new BadRequestException('Auction is currently paused by Admin.');
      if (auction.lifecycleStatus !== 'BIDDING_LIVE') {
        throw new BadRequestException(`Bidding is not open (status: ${auction.lifecycleStatus}).`);
      }
      const now = new Date();
      if (now < auction.startsAt) throw new BadRequestException('Auction has not started yet.');
      if (now > auction.endsAt) throw new BadRequestException('Auction deadline has already passed.');

      // Idempotency check if same clientRequestId arrives twice
      if (dto.clientRequestId) {
        const dup = await tx.adAuctionBid.findUnique({
          where: { auctionId_clientRequestId: { auctionId, clientRequestId: dto.clientRequestId } },
        });
        if (dup) {
          const adNow = await tx.marketplaceAd.findUnique({ where: { id: dup.adId } });
          return {
            idempotent: true,
            bid: dup,
            ad: adNow,
            previousState: new Map<string, { rank: number | null; status: string }>(),
            nextState: new Map<string, { rank: number; status: string; ownerUserId: string; businessName: string; city: string; amount: number }>(),
            auction,
            extended: false,
            newEndsAt: auction.endsAt,
            previousHighestBid: Number(auction.startingBid),
          };
        }
      }

      const ad = await tx.marketplaceAd.findUnique({ where: { id: dto.adId } });
      if (!ad || ad.auctionId !== auctionId || ad.businessId !== user.businessId) {
        throw new ForbiddenException('Advertisement does not belong to your shop or this auction.');
      }
      if (['AD_REJECTED', 'AD_SUSPENDED'].includes(ad.lifecycleStatus)) {
        throw new BadRequestException('Rejected or suspended ads cannot participate in bidding.');
      }

      const startBid = Number(auction.startingBid);
      const minInc = Number(auction.minBidIncrement);
      const myPrev = ad.highestBidAmount != null ? Number(ad.highestBidAmount) : 0;
      const topBidRow = await tx.adAuctionBid.findFirst({
        where: { auctionId, isValid: true },
        orderBy: [{ amount: 'desc' }, { serverTimestamp: 'asc' }, { serverSequence: 'asc' }],
      });
      const currentServerHighest = topBidRow ? Number(topBidRow.amount) : 0;

      // Reject stale bid if caller explicitly passed expectedHighestBid and server highest moved higher
      if (dto.expectedHighestBid != null && currentServerHighest > dto.expectedHighestBid && amountNum <= currentServerHighest) {
        throw new ConflictException({
          message: `Another advertiser placed a higher bid (₹${currentServerHighest}). Minimum bid to take Rank 1 is ₹${currentServerHighest + minInc}.`,
          latestHighestBid: currentServerHighest,
          minAcceptableBid: currentServerHighest + minInc,
        });
      }

      if (amountNum < startBid) {
        throw new BadRequestException(`Bid must be at least starting bid ₹${startBid}.`);
      }
      if (myPrev > 0 && amountNum < myPrev + minInc) {
        throw new BadRequestException(`To raise your bid, increment by at least ₹${minInc} (minimum ₹${myPrev + minInc}).`);
      }

      const recentBids30s = await tx.adAuctionBid.count({
        where: { auctionId, userId: user.userId, serverTimestamp: { gte: new Date(Date.now() - 30_000) } },
      });
      const countInAuction = await tx.adAuctionBid.count({ where: { auctionId } });
      const suspiciousFlag = recentBids30s >= 5 || (myPrev > 0 && amountNum - myPrev > minInc * 25);

      const bid = await tx.adAuctionBid.create({
        data: {
          auctionId,
          adId: ad.id,
          businessId: user.businessId,
          userId: user.userId,
          amount: amountNum,
          serverSequence: countInAuction + 1,
          serverTimestamp: now,
          clientRequestId: dto.clientRequestId ?? null,
          isValid: true,
          suspiciousFlag,
          suspiciousReason: suspiciousFlag ? (recentBids30s >= 5 ? 'Rapid burst bidding (>=5 bids/30s)' : 'Abnormal jump >25x increment') : null,
        },
      });

      await tx.marketplaceAd.update({
        where: { id: ad.id },
        data: { highestBidAmount: amountNum },
      });

      // Anti-sniping automatic extension when valid bid arrives near closing deadline
      let extended = false;
      let updatedEndsAt = auction.endsAt;
      let updatedAuction = auction;
      if (
        auction.lateBidExtensionTriggerSec > 0 &&
        auction.extensionDurationSec > 0 &&
        auction.extensionsUsed < auction.maxExtensions &&
        auction.endsAt.getTime() - now.getTime() <= auction.lateBidExtensionTriggerSec * 1000
      ) {
        extended = true;
        updatedEndsAt = new Date(auction.endsAt.getTime() + auction.extensionDurationSec * 1000);
        updatedAuction = await tx.adAuction.update({
          where: { id: auctionId },
          data: {
            endsAt: updatedEndsAt,
            extensionsUsed: { increment: 1 },
          },
        });
      }

      const { previousState, nextState } = await this.recomputeRankingTx(tx, auctionId, auction.slotCapacity);
      const myNext = nextState.get(ad.id);
      if (myNext) {
        await tx.adAuctionBid.update({ where: { id: bid.id }, data: { rankAtPlacement: myNext.rank } });
      }
      const updatedAd = await tx.marketplaceAd.findUnique({ where: { id: ad.id } });

      return {
        idempotent: false,
        bid,
        ad: updatedAd,
        previousState,
        nextState,
        auction: updatedAuction,
        extended,
        newEndsAt: updatedEndsAt,
        previousHighestBid: currentServerHighest,
      };
    }, { maxWait: 25000, timeout: 30000 });

    if (!txResult.idempotent) {
      try {
        await this.dispatchPostBidNotifications(
          user.userId,
          dto.adId,
          auctionId,
          txResult.auction.slotCapacity,
          amountNum,
          txResult.previousState,
          txResult.nextState,
        );
        if (txResult.extended) {
          await this.notifications.emitEvent({
            eventKey: 'AUCTION_EXTENDED',
            userId: user.userId,
            auctionId,
            adId: dto.adId,
            vars: {
              city: txResult.ad?.city ?? '',
              businessName: txResult.ad?.businessName ?? '',
              extensionsUsed: txResult.auction.extensionsUsed,
            },
            bypassThrottle: true,
          });
        }
      } catch (err) {
        this.logger.warn(`Post-bid notification error (${auctionId}): ${(err as Error).message}`);
      }
    }

    return {
      rank: txResult.ad?.currentRank ?? null,
      extended: txResult.extended,
      newEndsAt: txResult.newEndsAt,
      extensionsUsed: txResult.auction.extensionsUsed,
      newHighestBid: Math.max(amountNum, txResult.previousHighestBid),
      bid: { ...txResult.bid, amount: Number(txResult.bid.amount) },
      ad: txResult.ad ? { ...txResult.ad, highestBidAmount: Number(txResult.ad.highestBidAmount ?? 0) } : null,
    };
  }

  private async dispatchPostBidNotifications(
    bidderUserId: string,
    bidderAdId: string,
    auctionId: string,
    slotCapacity: number,
    bidAmount: number,
    previousState: Map<string, { rank: number | null; status: string }>,
    nextState: Map<string, { rank: number; status: string; ownerUserId: string; businessName: string; city: string; amount: number }>,
  ) {
    const mine = nextState.get(bidderAdId);
    if (mine) {
      await this.notifications.emitEvent({
        eventKey: 'BID_PLACED',
        userId: bidderUserId,
        auctionId,
        adId: bidderAdId,
        vars: { city: mine.city, rank: mine.rank, amount: bidAmount, businessName: mine.businessName },
        bypassThrottle: true,
      });

      const prevMine = previousState.get(bidderAdId);
      if (mine.rank <= 5 && (prevMine?.rank == null || prevMine.rank > 5)) {
        await this.notifications.emitEvent({
          eventKey: 'REACHED_TOP_5',
          userId: bidderUserId,
          auctionId,
          adId: bidderAdId,
          vars: { city: mine.city, rank: mine.rank, businessName: mine.businessName },
        });
      }
      if (mine.rank <= slotCapacity && (prevMine?.rank == null || prevMine.rank > slotCapacity)) {
        await this.notifications.emitEvent({
          eventKey: 'ENTERED_TOP_50',
          userId: bidderUserId,
          auctionId,
          adId: bidderAdId,
          vars: { city: mine.city, rank: mine.rank, businessName: mine.businessName },
        });
      } else if (prevMine?.rank != null && mine.rank < prevMine.rank) {
        await this.notifications.emitEvent({
          eventKey: 'RANK_UP',
          userId: bidderUserId,
          auctionId,
          adId: bidderAdId,
          vars: { city: mine.city, rank: mine.rank, businessName: mine.businessName },
        });
      }
    }

    // Notify displaced participants cleanly (with cooldown throttling to prevent flooding)
    for (const [adId, next] of nextState.entries()) {
      if (adId === bidderAdId) continue;
      const prev = previousState.get(adId);
      if (!prev?.rank || next.rank <= prev.rank) continue;

      if (prev.rank <= slotCapacity && next.rank > slotCapacity) {
        await this.notifications.emitEvent({
          eventKey: 'OUTSIDE_TOP_50',
          userId: next.ownerUserId,
          auctionId,
          adId,
          vars: { city: next.city, rank: next.rank, businessName: next.businessName },
          bypassThrottle: true,
        });
      } else if (prev.rank <= 10 || next.rank <= 10) {
        await this.notifications.emitEvent({
          eventKey: 'OUTBID',
          userId: next.ownerUserId,
          auctionId,
          adId,
          vars: { city: next.city, rank: next.rank, businessName: next.businessName },
        });
      }
    }
  }

  // ---------------- SLOT REQUESTS & USER LISTINGS ----------------

  async submitSlotRequest(user: AuthenticatedUser, dto: SubmitSlotRequestDto) {
    await this.ensureSeeded();
    const geo = await this.prisma.geoLocation.findUnique({ where: { id: dto.geoLocationId } });
    if (!geo) throw new NotFoundException('Selected city not found');

    return this.prisma.adSlotRequest.create({
      data: {
        geoLocationId: geo.id,
        auctionId: dto.auctionId ?? null,
        businessId: user.businessId,
        userId: user.userId,
        cityName: dto.cityName.trim(),
        businessName: dto.businessName.trim(),
        contactNumber: dto.contactNumber.trim(),
        requestedSlots: dto.requestedSlots,
        reason: dto.reason.trim(),
        status: 'PENDING',
      },
    });
  }

  async getMyMarketplacePortfolio(user: AuthenticatedUser) {
    await this.ensureSeeded();
    await this.syncAuctionTimers();
    const [ads, bids, transactions, refunds, slotRequests] = await Promise.all([
      this.prisma.marketplaceAd.findMany({
        where: { businessId: user.businessId },
        include: { auction: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.adAuctionBid.findMany({
        where: { businessId: user.businessId },
        include: { auction: { select: { title: true, normalizedGeoKey: true } }, ad: { select: { title: true, city: true } } },
        orderBy: { serverTimestamp: 'desc' },
        take: 100,
      }),
      this.prisma.adPaymentTransaction.findMany({
        where: { businessId: user.businessId },
        include: { ad: { select: { title: true, city: true, slotNumber: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.adRefundRequest.findMany({
        where: { businessId: user.businessId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.adSlotRequest.findMany({
        where: { businessId: user.businessId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return {
      ads: ads.map((a) => ({
        ...a,
        originalPrice: a.originalPrice != null ? Number(a.originalPrice) : null,
        offerPrice: a.offerPrice != null ? Number(a.offerPrice) : null,
        highestBidAmount: a.highestBidAmount != null ? Number(a.highestBidAmount) : null,
      })),
      bids: bids.map((b) => ({ ...b, amount: Number(b.amount) })),
      transactions: transactions.map((t) => ({ ...t, amount: Number(t.amount) })),
      refunds: refunds.map((r) => ({ ...r, amount: Number(r.amount) })),
      slotRequests,
    };
  }

  async getPublicAdDetails(adId: string, viewerUserId?: string) {
    await this.syncAuctionTimers();
    const ad = await this.prisma.marketplaceAd.findUnique({
      where: { id: adId },
      include: {
        comments: {
          where: { status: 'ACTIVE' },
          orderBy: { createdAt: 'desc' },
          take: 50,
        },
        interactions: {
          where: { status: 'ACTIVE' },
          orderBy: { updatedAt: 'desc' },
          take: 25,
        },
      },
    });
    if (!ad) throw new NotFoundException('Advertisement not found');

    const viewer = viewerUserId
      ? await this.prisma.adSocialInteraction.findUnique({
          where: { adId_userId: { adId, userId: viewerUserId } },
        })
      : null;

    const topLevel = ad.comments.filter((c) => !c.parentId);
    const repliesMap = new Map<string, typeof ad.comments>();
    for (const c of ad.comments) {
      if (c.parentId) {
        const list = repliesMap.get(c.parentId) ?? [];
        list.push(c);
        repliesMap.set(c.parentId, list);
      }
    }

    return {
      ...ad,
      originalPrice: ad.originalPrice != null ? Number(ad.originalPrice) : null,
      offerPrice: ad.offerPrice != null ? Number(ad.offerPrice) : null,
      highestBidAmount: ad.highestBidAmount != null ? Number(ad.highestBidAmount) : null,
      ratingAvg: Number(ad.ratingAvg ?? 0),
      userLiked: viewer?.liked ?? false,
      userSaved: viewer?.saved ?? false,
      userRating: viewer?.rating ?? null,
      likedByAvatars: ad.interactions
        .filter((i) => i.liked)
        .slice(0, 6)
        .map((i) => ({ userId: i.userId, userName: i.userName, userAvatarUrl: i.userAvatarUrl })),
      reviews: ad.interactions
        .filter((i) => i.rating != null && i.reviewText)
        .slice(0, 15)
        .map((i) => ({ userId: i.userId, userName: i.userName, rating: i.rating, reviewText: i.reviewText, updatedAt: i.updatedAt })),
      comments: topLevel.map((c) => ({
        ...c,
        replies: (repliesMap.get(c.id) ?? []).reverse(),
      })),
    };
  }

  async getAdPerformance(user: AuthenticatedUser, adId: string) {
    const ad = await this.prisma.marketplaceAd.findUnique({ where: { id: adId } });
    if (!ad) throw new NotFoundException('Advertisement not found');
    if (ad.businessId !== user.businessId) throw new ForbiddenException('Access denied');

    const events = await this.prisma.adPerformanceEvent.findMany({
      where: { adId },
      orderBy: { dayKey: 'asc' },
    });
    const byDay = new Map<string, Record<string, number>>();
    for (const ev of events) {
      const row = byDay.get(ev.dayKey) ?? { impressions: 0, clicks: 0, whatsappClicks: 0, callClicks: 0, websiteClicks: 0, mapClicks: 0, videoViews: 0, offerInteractions: 0, uniqueViews: 0 };
      if (ev.eventType === 'IMPRESSION') row.impressions++;
      else if (ev.eventType === 'UNIQUE_VIEW') row.uniqueViews++;
      else if (ev.eventType === 'CLICK') row.clicks++;
      else if (ev.eventType === 'WHATSAPP_CLICK') row.whatsappClicks++;
      else if (ev.eventType === 'CALL_CLICK') row.callClicks++;
      else if (ev.eventType === 'WEBSITE_CLICK') row.websiteClicks++;
      else if (ev.eventType === 'MAP_CLICK') row.mapClicks++;
      else if (ev.eventType === 'VIDEO_VIEW') row.videoViews++;
      else if (ev.eventType === 'OFFER_INTERACTION') row.offerInteractions++;
      byDay.set(ev.dayKey, row);
    }

    return {
      ad: {
        id: ad.id,
        title: ad.title,
        businessName: ad.businessName,
        city: ad.city,
        publishedAt: ad.publishedAt,
        expiresAt: ad.expiresAt,
        impressionsCount: ad.impressionsCount,
        uniqueViewsCount: ad.uniqueViewsCount,
        clicksCount: ad.clicksCount,
        whatsappClicksCount: ad.whatsappClicksCount,
        callClicksCount: ad.callClicksCount,
        websiteClicksCount: ad.websiteClicksCount,
        mapClicksCount: ad.mapClicksCount,
        videoViewsCount: ad.videoViewsCount,
        offerInteractionsCount: ad.offerInteractionsCount,
      },
      dailySeries: Array.from(byDay.entries()).map(([dayKey, metrics]) => ({ dayKey, ...metrics })),
    };
  }

  async trackEvent(dto: TrackAdEventDto, viewerUserId?: string) {
    const ad = await this.prisma.marketplaceAd.findUnique({ where: { id: dto.adId } });
    if (!ad) throw new NotFoundException('Advertisement not found');

    const dayKey = new Date().toISOString().slice(0, 10);
    let uniqueCountInc = 0;
    if (dto.eventType === 'UNIQUE_VIEW' && (viewerUserId || dto.viewerBusinessId)) {
      const prior = await this.prisma.adPerformanceEvent.findFirst({
        where: {
          adId: ad.id,
          eventType: 'UNIQUE_VIEW',
          OR: [
            ...(viewerUserId ? [{ viewerUserId }] : []),
            ...(dto.viewerBusinessId ? [{ viewerBusinessId: dto.viewerBusinessId }] : []),
          ],
        },
      });
      if (!prior) uniqueCountInc = 1;
    }

    await this.prisma.adPerformanceEvent.create({
      data: {
        adId: ad.id,
        cityNormalizedKey: ad.normalizedGeoKey,
        eventType: dto.eventType,
        viewerBusinessId: dto.viewerBusinessId ?? null,
        viewerUserId: viewerUserId ?? null,
        dayKey,
      },
    });

    const incData: Prisma.MarketplaceAdUpdateInput = {};
    if (dto.eventType === 'IMPRESSION') incData.impressionsCount = { increment: 1 };
    if (dto.eventType === 'UNIQUE_VIEW' && uniqueCountInc > 0) incData.uniqueViewsCount = { increment: 1 };
    if (dto.eventType === 'CLICK') incData.clicksCount = { increment: 1 };
    if (dto.eventType === 'WHATSAPP_CLICK') incData.whatsappClicksCount = { increment: 1 };
    if (dto.eventType === 'CALL_CLICK') incData.callClicksCount = { increment: 1 };
    if (dto.eventType === 'WEBSITE_CLICK') incData.websiteClicksCount = { increment: 1 };
    if (dto.eventType === 'MAP_CLICK') incData.mapClicksCount = { increment: 1 };
    if (dto.eventType === 'VIDEO_VIEW') incData.videoViewsCount = { increment: 1 };
    if (dto.eventType === 'OFFER_INTERACTION') incData.offerInteractionsCount = { increment: 1 };

    if (Object.keys(incData).length > 0) {
      await this.prisma.marketplaceAd.update({ where: { id: ad.id }, data: incData });
    }
    return { tracked: true };
  }

  async reportAd(user: AuthenticatedUser, dto: ReportAdDto) {
    const ad = await this.prisma.marketplaceAd.findUnique({ where: { id: dto.adId } });
    if (!ad) throw new NotFoundException('Advertisement not found');
    return this.prisma.adModerationReport.create({
      data: {
        adId: ad.id,
        reporterUserId: user.userId,
        reason: dto.reason.trim(),
        details: dto.details?.trim() ?? '',
      },
    });
  }

  async uploadAdMediaBase64(user: AuthenticatedUser, dto: AdMediaUploadDto) {
    if (!this.s3Bucket) throw new ServiceUnavailableException('S3 storage not configured');
    const mime = dto.contentType.toLowerCase().trim();
    const allowed = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'video/mp4']);
    if (!allowed.has(mime)) {
      throw new BadRequestException('Unsupported media type. Allowed: JPG, PNG, WebP, GIF, MP4');
    }
    const cleanB64 = dto.base64Data.includes(',') ? dto.base64Data.split(',')[1] : dto.base64Data;
    const buf = Buffer.from(cleanB64, 'base64');
    const maxBytes = mime === 'video/mp4' ? 25 * 1024 * 1024 : 8 * 1024 * 1024;
    if (buf.length <= 0 || buf.length > maxBytes) {
      throw new BadRequestException(`Media file size must be between 1 byte and ${mime === 'video/mp4' ? '25 MB' : '8 MB'}`);
    }

    const ext = mime === 'video/mp4' ? 'mp4' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/gif' ? 'gif' : 'jpg';
    const category = dto.category ?? (mime === 'video/mp4' ? 'VIDEO' : 'AD_CREATIVE');
    const safeName = dto.fileName.replace(/[^A-Za-z0-9._-]/g, '_');
    const key = `marketplace/${user.businessId}/${category.toLowerCase()}/${Date.now()}_${safeName}`;
    await this.s3.putObjectBytes(this.s3Bucket, key, buf, mime);

    const created = await this.prisma.mediaAsset.create({
      data: {
        category,
        bucket: this.s3Bucket,
        fileName: safeName,
        title: safeName,
        contentType: mime,
        sizeBytes: buf.length,
        key,
        uploadedByUserId: user.userId,
        tagsJson: ['marketplace', user.businessId],
      },
    });
    const publicUrl = this.publicApiBase
      ? `${this.publicApiBase}/public/media/${created.id}.${ext}`
      : await this.s3.getDownloadUrl(this.s3Bucket, key);
    return { ...created, publicUrl };
  }

  // ---------------- PAYMENTS, DUPLICATE BOOKING DETECTION & REFUNDS ----------------

  async getGatewayInfoForClient() {
    await this.ensureSeeded();
    const gw = await this.prisma.adPaymentGatewayConfig.findUnique({ where: { id: 'default' } });
    if (!gw) throw new NotFoundException('Payment gateway config missing');
    return {
      mode: gw.mode,
      razorpayEnabled: gw.razorpayEnabled && (gw.mode === 'BOTH' || gw.mode === 'RAZORPAY_ONLY'),
      razorpayKeyId: gw.razorpayKeyId || this.razorpay.publicKeyId || null,
      upiEnabled: gw.upiEnabled && (gw.mode === 'BOTH' || gw.mode === 'UPI_ONLY'),
      upiId: gw.upiId,
      upiPayeeName: gw.upiPayeeName,
      upiQrUrl: gw.upiQrUrl,
      upiInstructions: gw.upiInstructions,
      requireUpiScreenshot: gw.requireUpiScreenshot,
      paymentDeadlineHours: gw.paymentDeadlineHours,
    };
  }

  async initAdPayment(user: AuthenticatedUser, dto: InitAdPaymentDto) {
    await this.ensureSeeded();
    const gw = await this.prisma.adPaymentGatewayConfig.findUnique({ where: { id: 'default' } });
    if (!gw || gw.mode === 'DISABLED') throw new ForbiddenException('Marketplace payments are disabled.');
    if (dto.method === 'RAZORPAY' && (!gw.razorpayEnabled || gw.mode === 'UPI_ONLY')) {
      throw new BadRequestException('Razorpay payment is currently disabled for ads.');
    }
    if (dto.method === 'UPI' && (!gw.upiEnabled || gw.mode === 'RAZORPAY_ONLY')) {
      throw new BadRequestException('UPI payment is currently disabled for ads.');
    }

    const idempotencyKey = dto.idempotencyKey?.trim() || `adpay:${user.businessId}:${dto.adId}:${dto.method}`;
    const existingTx = await this.prisma.adPaymentTransaction.findUnique({ where: { idempotencyKey } });
    if (existingTx) {
      return { transaction: { ...existingTx, amount: Number(existingTx.amount) }, gateway: await this.getGatewayInfoForClient() };
    }

    const ad = await this.prisma.marketplaceAd.findUnique({
      where: { id: dto.adId },
      include: { auction: true },
    });
    if (!ad || ad.businessId !== user.businessId) throw new NotFoundException('Advertisement not found');
    if (!['WON_PENDING_PAYMENT', 'IN_AUCTION', 'PAYMENT_SUBMITTED'].includes(ad.lifecycleStatus)) {
      throw new BadRequestException(`Advertisement status (${ad.lifecycleStatus}) is not eligible for payment.`);
    }
    const amount = Number(ad.highestBidAmount ?? ad.auction.startingBid);

    const reservation = await this.prisma.adSlotReservation.findFirst({
      where: { auctionId: ad.auctionId, adId: ad.id, status: { in: ['PROVISIONAL', 'CONFIRMED', 'CONFLICT_REVIEW'] } },
      orderBy: { createdAt: 'asc' },
    });

    let razorpayOrderId: string | null = null;
    if (dto.method === 'RAZORPAY') {
      if (!this.razorpay.enabled) {
        throw new ForbiddenException('Razorpay keys not configured on server.');
      }
      const order = await this.razorpay.createOrder(amount, `ad_${ad.id.slice(-8)}_${Date.now()}`);
      razorpayOrderId = order.id;
    }

    const tx = await this.prisma.adPaymentTransaction.create({
      data: {
        idempotencyKey,
        auctionId: ad.auctionId,
        adId: ad.id,
        reservationId: reservation?.id ?? null,
        businessId: user.businessId,
        userId: user.userId,
        method: dto.method,
        amount,
        status: 'CREATED',
        razorpayOrderId,
      },
    });

    return {
      transaction: { ...tx, amount: Number(tx.amount) },
      razorpayKeyId: gw.razorpayKeyId || this.razorpay.publicKeyId || null,
      gateway: await this.getGatewayInfoForClient(),
    };
  }

  private async applyVerifiedPaymentAndCheckConflict(txId: string, razorpayPaymentId?: string, signature?: string) {
    return this.prisma.$transaction(async (tx) => {
      const payTx = await tx.adPaymentTransaction.findUnique({ where: { id: txId } });
      if (!payTx) throw new NotFoundException('Transaction not found');
      if (payTx.status === 'SUCCESS') return { transaction: payTx, duplicateConflict: payTx.isDuplicateConflict };

      await tx.$queryRaw`SELECT id FROM "ad_auctions" WHERE id = ${payTx.auctionId} FOR UPDATE`;

      const ad = await tx.marketplaceAd.findUnique({ where: { id: payTx.adId } });
      if (!ad) throw new NotFoundException('Advertisement not found');

      // Check if another CONFIRMED or PAID reservation already holds the same slotNumber in this auction
      const slotNum = ad.slotNumber ?? 0;
      const conflicting = slotNum > 0
        ? await tx.adSlotReservation.findFirst({
            where: {
              auctionId: payTx.auctionId,
              slotNumber: slotNum,
              adId: { not: payTx.adId },
              OR: [{ status: 'CONFIRMED' }, { paymentStatus: 'PAID' }],
            },
            orderBy: { reservedAt: 'asc' },
          })
        : null;

      if (conflicting) {
        // Duplicate slot booking conflict! Preserve earliest valid reservation & auto-create idempotent refund request
        if (payTx.reservationId) {
          await tx.adSlotReservation.update({
            where: { id: payTx.reservationId },
            data: {
              status: 'CONFLICT_REVIEW',
              paymentStatus: 'PAID',
              conflictNote: `Slot #${slotNum} already held by earliest reservation ${conflicting.id}.`,
            },
          });
        }
        const updatedTx = await tx.adPaymentTransaction.update({
          where: { id: payTx.id },
          data: {
            status: 'DISPUTED',
            isDuplicateConflict: true,
            razorpayPaymentId: razorpayPaymentId ?? payTx.razorpayPaymentId,
            razorpaySignature: signature ?? payTx.razorpaySignature,
            verifiedAt: new Date(),
            failureReason: `Duplicate slot #${slotNum} booking conflict — flagged for refund.`,
          },
        });
        const refundKey = `dup_refund:${payTx.id}`;
        await tx.adRefundRequest.upsert({
          where: { idempotencyKey: refundKey },
          create: {
            idempotencyKey: refundKey,
            transactionId: payTx.id,
            auctionId: payTx.auctionId,
            adId: payTx.adId,
            businessId: payTx.businessId,
            userId: payTx.userId,
            amount: payTx.amount,
            reason: `Duplicate slot #${slotNum} booking conflict`,
            status: 'PENDING_ADMIN_APPROVAL',
          },
          update: {},
        });
        return { transaction: updatedTx, duplicateConflict: true, ad };
      }

      const updatedTx = await tx.adPaymentTransaction.update({
        where: { id: payTx.id },
        data: {
          status: 'SUCCESS',
          razorpayPaymentId: razorpayPaymentId ?? payTx.razorpayPaymentId,
          razorpaySignature: signature ?? payTx.razorpaySignature,
          verifiedAt: new Date(),
        },
      });
      if (payTx.reservationId) {
        await tx.adSlotReservation.update({
          where: { id: payTx.reservationId },
          data: { paymentStatus: 'PAID' },
        });
      }
      await tx.marketplaceAd.update({
        where: { id: ad.id },
        data: { lifecycleStatus: 'PAYMENT_VERIFIED' },
      });
      return { transaction: updatedTx, duplicateConflict: false, ad };
    });
  }

  async verifyRazorpayAdPayment(user: AuthenticatedUser, dto: VerifyRazorpayAdPaymentDto) {
    const payTx = await this.prisma.adPaymentTransaction.findUnique({ where: { id: dto.transactionId } });
    if (!payTx || payTx.businessId !== user.businessId) throw new NotFoundException('Transaction not found');
    if (payTx.razorpayOrderId !== dto.razorpayOrderId) throw new BadRequestException('Order ID mismatch');

    const ok = this.razorpay.verifyPaymentSignature(dto.razorpayOrderId, dto.razorpayPaymentId, dto.razorpaySignature);
    if (!ok) {
      await this.prisma.adPaymentTransaction.update({
        where: { id: payTx.id },
        data: { status: 'FAILED', failureReason: 'Invalid Razorpay signature' },
      });
      throw new BadRequestException('Invalid Razorpay payment signature');
    }

    const res = await this.applyVerifiedPaymentAndCheckConflict(payTx.id, dto.razorpayPaymentId, dto.razorpaySignature);
    if (res.duplicateConflict && res.ad) {
      await this.notifications.emitEvent({
        eventKey: 'REFUND_INITIATED',
        userId: user.userId,
        auctionId: payTx.auctionId,
        adId: payTx.adId,
        vars: {
          amount: Number(payTx.amount),
          title: res.ad.title,
          reason: `Duplicate slot booking conflict on Slot #${res.ad.slotNumber ?? ''}`,
        },
        bypassThrottle: true,
      });
    }
    return { ...res, transaction: { ...res.transaction, amount: Number(res.transaction.amount) } };
  }

  async submitUpiAdPayment(user: AuthenticatedUser, dto: SubmitUpiPaymentDto) {
    const payTx = await this.prisma.adPaymentTransaction.findUnique({ where: { id: dto.transactionId } });
    if (!payTx || payTx.businessId !== user.businessId) throw new NotFoundException('Transaction not found');
    if (payTx.method !== 'UPI') throw new BadRequestException('Transaction is not a UPI payment');
    if (payTx.status === 'SUCCESS') return { transaction: { ...payTx, amount: Number(payTx.amount) } };

    const gw = await this.prisma.adPaymentGatewayConfig.findUnique({ where: { id: 'default' } });
    if (gw?.requireUpiScreenshot && !dto.upiScreenshotUrl?.trim()) {
      throw new BadRequestException('UPI payment screenshot is required by Admin settings.');
    }

    // Never mark UPI payment as SUCCESS solely from screenshot/reference submission! Requires Admin/gateway verification.
    const updated = await this.prisma.adPaymentTransaction.update({
      where: { id: payTx.id },
      data: {
        status: 'PENDING_VERIFICATION',
        upiReferenceId: dto.upiReferenceId.trim(),
        upiPayerVpa: dto.upiPayerVpa?.trim() || null,
        upiScreenshotUrl: dto.upiScreenshotUrl?.trim() || null,
      },
    });
    if (payTx.reservationId) {
      await this.prisma.adSlotReservation.update({
        where: { id: payTx.reservationId },
        data: { paymentStatus: 'PENDING_VERIFICATION' },
      });
    }
    await this.prisma.marketplaceAd.update({
      where: { id: payTx.adId },
      data: { lifecycleStatus: 'PAYMENT_SUBMITTED' },
    });
    return { transaction: { ...updated, amount: Number(updated.amount) } };
  }

  async handleWebhookCaptureForAd(razorpayOrderId: string, razorpayPaymentId?: string, failed = false) {
    const payTx = await this.prisma.adPaymentTransaction.findFirst({ where: { razorpayOrderId } });
    if (!payTx) return false;
    if (failed) {
      if (payTx.status !== 'SUCCESS') {
        await this.prisma.adPaymentTransaction.update({
          where: { id: payTx.id },
          data: { status: 'FAILED', failureReason: 'Webhook payment.failed' },
        });
      }
      return true;
    }
    await this.applyVerifiedPaymentAndCheckConflict(payTx.id, razorpayPaymentId, 'webhook');
    return true;
  }

  async requestRefund(user: AuthenticatedUser, dto: RequestAdRefundDto) {
    const payTx = await this.prisma.adPaymentTransaction.findUnique({ where: { id: dto.transactionId } });
    if (!payTx || payTx.businessId !== user.businessId) throw new NotFoundException('Transaction not found');
    if (!['SUCCESS', 'DISPUTED', 'PENDING_VERIFICATION'].includes(payTx.status)) {
      throw new BadRequestException('Only paid or disputed transactions can request a refund.');
    }

    const idempotencyKey = dto.idempotencyKey?.trim() || `user_refund:${payTx.id}`;
    const existing = await this.prisma.adRefundRequest.findUnique({ where: { idempotencyKey } });
    if (existing) return { ...existing, amount: Number(existing.amount) };

    const activeRefund = await this.prisma.adRefundRequest.findFirst({
      where: { transactionId: payTx.id, status: { notIn: ['REJECTED', 'FAILED'] } },
    });
    if (activeRefund) return { ...activeRefund, amount: Number(activeRefund.amount) };

    const ad = await this.prisma.marketplaceAd.findUnique({ where: { id: payTx.adId } });
    const req = await this.prisma.adRefundRequest.create({
      data: {
        idempotencyKey,
        transactionId: payTx.id,
        auctionId: payTx.auctionId,
        adId: payTx.adId,
        businessId: user.businessId,
        userId: user.userId,
        amount: payTx.amount,
        reason: dto.reason.trim(),
        status: 'PENDING_ADMIN_APPROVAL',
      },
    });
    await this.notifications.emitEvent({
      eventKey: 'REFUND_INITIATED',
      userId: user.userId,
      auctionId: payTx.auctionId,
      adId: payTx.adId,
      vars: { amount: Number(payTx.amount), title: ad?.title ?? 'Advertisement', reason: dto.reason.trim() },
      bypassThrottle: true,
    });
    return { ...req, amount: Number(req.amount) };
  }

  // ---------------- ADMIN CONTROLS (A - H) ----------------

  async getAdminDashboard() {
    await this.ensureSeeded();
    await this.syncAuctionTimers();

    const [
      totalAdvertisersRows,
      activeAuctions,
      totalCities,
      auctionsAll,
      totalBids,
      paidSum,
      pendingPayments,
      pendingRefunds,
      liveAds,
      expiredAds,
      openReports,
      pendingSlotRequests,
    ] = await Promise.all([
      this.prisma.marketplaceAd.findMany({ select: { businessId: true }, distinct: ['businessId'] }),
      this.prisma.adAuction.count({ where: { lifecycleStatus: { in: ['REGISTRATION_OPEN', 'BIDDING_LIVE', 'AUCTION_CLOSING'] } } }),
      this.prisma.geoLocation.count({ where: { isActive: true, level: 'CITY' } }),
      this.prisma.adAuction.findMany({
        select: { id: true, slotCapacity: true, lifecycleStatus: true },
        where: { lifecycleStatus: { not: 'CANCELLED' } },
      }),
      this.prisma.adAuctionBid.count(),
      this.prisma.adPaymentTransaction.aggregate({ where: { status: 'SUCCESS' }, _sum: { amount: true } }),
      this.prisma.adPaymentTransaction.count({ where: { status: { in: ['CREATED', 'PENDING_VERIFICATION', 'DISPUTED'] } } }),
      this.prisma.adRefundRequest.count({ where: { status: { in: ['REFUND_REQUESTED', 'PENDING_ADMIN_APPROVAL', 'PROCESSING'] } } }),
      this.prisma.marketplaceAd.count({ where: { lifecycleStatus: 'AD_LIVE' } }),
      this.prisma.marketplaceAd.count({ where: { lifecycleStatus: 'AD_EXPIRED' } }),
      this.prisma.adModerationReport.count({ where: { status: 'OPEN' } }),
      this.prisma.adSlotRequest.count({ where: { status: 'PENDING' } }),
    ]);

    const totalSlots = auctionsAll.reduce((acc, a) => acc + a.slotCapacity, 0);
    const occupiedSlots = await this.prisma.adSlotReservation.count({
      where: { status: { in: ['PROVISIONAL', 'CONFIRMED'] } },
    });

    return {
      totalAdvertisers: totalAdvertisersRows.length,
      activeAuctions,
      totalCities,
      totalSlots,
      occupiedSlots,
      availableSlots: Math.max(0, totalSlots - occupiedSlots),
      totalBids,
      collectedRevenue: Number(paidSum._sum.amount ?? 0),
      pendingPayments,
      pendingRefunds,
      liveAds,
      expiredAds,
      openReports,
      pendingSlotRequests,
    };
  }

  async adminListGeoLocations() {
    await this.ensureSeeded();
    const [locations, gateway] = await Promise.all([
      this.prisma.geoLocation.findMany({
        orderBy: [{ level: 'asc' }, { state: 'asc' }, { city: 'asc' }],
        include: { _count: { select: { auctions: true, ads: true, slotRequests: true } } },
      }),
      this.prisma.adPaymentGatewayConfig.findUnique({ where: { id: 'default' } }),
    ]);
    return {
      allowedGeoLevels: gateway?.allowedGeoLevelsJson ?? ['STATE', 'DISTRICT', 'CITY'],
      locations: locations.map((l) => ({
        ...l,
        startingBid: Number(l.startingBid),
        minBidIncrement: Number(l.minBidIncrement),
      })),
    };
  }

  async adminCreateGeoLocation(actorId: string, dto: CreateGeoLocationDto) {
    await this.ensureSeeded();
    const normalizedKey = buildNormalizedGeoKey(dto.level, dto.state, dto.district, dto.city, dto.village);
    const exists = await this.prisma.geoLocation.findUnique({ where: { normalizedKey } });
    if (exists) throw new ConflictException(`Location already exists (${normalizedKey})`);
    const created = await this.prisma.geoLocation.create({
      data: {
        level: dto.level,
        state: dto.state.trim(),
        district: dto.district.trim(),
        city: dto.city.trim(),
        village: dto.village?.trim() || null,
        normalizedKey,
        defaultSlotCapacity: dto.defaultSlotCapacity ?? 50,
        startingBid: dto.startingBid ?? 500,
        minBidIncrement: dto.minBidIncrement ?? 50,
        villageAuctionsEnabled: dto.villageAuctionsEnabled ?? dto.level === 'VILLAGE',
        isActive: dto.isActive ?? true,
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'GeoLocation', entityId: created.id, after: { normalizedKey } });
    return created;
  }

  async adminUpdateGeoLocation(actorId: string, id: string, dto: UpdateGeoLocationDto) {
    const existing = await this.prisma.geoLocation.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Location not found');
    const updated = await this.prisma.geoLocation.update({
      where: { id },
      data: {
        defaultSlotCapacity: dto.defaultSlotCapacity ?? existing.defaultSlotCapacity,
        startingBid: dto.startingBid ?? existing.startingBid,
        minBidIncrement: dto.minBidIncrement ?? existing.minBidIncrement,
        villageAuctionsEnabled: dto.villageAuctionsEnabled ?? existing.villageAuctionsEnabled,
        isActive: dto.isActive ?? existing.isActive,
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'GeoLocation', entityId: id, after: dto as object });
    return updated;
  }

  async adminListAuctions() {
    await this.ensureSeeded();
    await this.syncAuctionTimers();
    const rows = await this.prisma.adAuction.findMany({
      include: {
        geoLocation: true,
        _count: { select: { ads: true, bids: true, reservations: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
    });
    return rows.map((r) => ({
      ...r,
      startingBid: Number(r.startingBid),
      minBidIncrement: Number(r.minBidIncrement),
    }));
  }

  async adminCreateAuction(actorId: string, dto: CreateAuctionDto) {
    await this.ensureSeeded();
    const geo = await this.prisma.geoLocation.findUnique({ where: { id: dto.geoLocationId } });
    if (!geo) throw new NotFoundException('Location not found');
    const maxRound = await this.prisma.adAuction.aggregate({
      where: { geoLocationId: geo.id },
      _max: { roundNumber: true },
    });
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt <= startsAt) throw new BadRequestException('Auction end date must be after start date.');

    const created = await this.prisma.adAuction.create({
      data: {
        title: dto.title.trim(),
        geoLocationId: geo.id,
        geoLevel: geo.level,
        normalizedGeoKey: geo.normalizedKey,
        roundNumber: (maxRound._max.roundNumber ?? 0) + 1,
        slotCapacity: dto.slotCapacity ?? geo.defaultSlotCapacity ?? 50,
        startingBid: dto.startingBid,
        minBidIncrement: dto.minBidIncrement,
        adDurationDays: dto.adDurationDays ?? 30,
        lateBidExtensionTriggerSec: dto.lateBidExtensionTriggerSec ?? 120,
        extensionDurationSec: dto.extensionDurationSec ?? 120,
        maxExtensions: dto.maxExtensions ?? 5,
        resultProcessingDurationSec: dto.resultProcessingDurationSec ?? 600,
        autoWinnerConfirm: dto.autoWinnerConfirm ?? false,
        publicationScheduledAt: dto.publicationScheduledAt ? new Date(dto.publicationScheduledAt) : null,
        lifecycleStatus: dto.lifecycleStatus ?? 'DRAFT',
        startsAt,
        endsAt,
        paymentDeadlineAt: dto.paymentDeadlineAt ? new Date(dto.paymentDeadlineAt) : null,
        paymentRequired: dto.paymentRequired ?? true,
        createdByUserId: actorId,
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdAuction', entityId: created.id, after: { title: created.title, geo: created.normalizedGeoKey } });
    return { ...created, startingBid: Number(created.startingBid), minBidIncrement: Number(created.minBidIncrement) };
  }

  async adminUpdateAuction(actorId: string, id: string, dto: UpdateAuctionDto) {
    const existing = await this.prisma.adAuction.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Auction not found');
    const updated = await this.prisma.adAuction.update({
      where: { id },
      data: {
        title: dto.title?.trim() ?? existing.title,
        startingBid: dto.startingBid ?? existing.startingBid,
        minBidIncrement: dto.minBidIncrement ?? existing.minBidIncrement,
        adDurationDays: dto.adDurationDays ?? existing.adDurationDays,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : existing.startsAt,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : existing.endsAt,
        paymentDeadlineAt: dto.paymentDeadlineAt ? new Date(dto.paymentDeadlineAt) : existing.paymentDeadlineAt,
        paymentRequired: dto.paymentRequired ?? existing.paymentRequired,
        cancelledReason: dto.cancelledReason ?? existing.cancelledReason,
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdAuction', entityId: id, after: dto as object });
    return updated;
  }

  async adminTransitionAuction(
    actorId: string,
    id: string,
    action: 'START' | 'PAUSE' | 'RESUME' | 'START_PROCESSING' | 'CLOSE' | 'CANCEL' | 'FINALIZE',
  ) {
    const existing = await this.prisma.adAuction.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Auction not found');

    if (action === 'CLOSE') return this.finalizeAuctionClosure(id, actorId);
    if (action === 'START_PROCESSING') {
      const ends = new Date(Date.now() + (existing.resultProcessingDurationSec ?? 600) * 1000);
      const u = await this.prisma.adAuction.update({
        where: { id },
        data: { lifecycleStatus: 'RESULTS_PROCESSING', resultProcessingEndsAt: ends },
      });
      await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdAuction', entityId: id, after: { action: 'START_PROCESSING', ends } });
      return u;
    }
    if (action === 'PAUSE') {
      const u = await this.prisma.adAuction.update({ where: { id }, data: { pausedAt: new Date() } });
      await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdAuction', entityId: id, after: { action: 'PAUSE' } });
      return u;
    }
    if (action === 'RESUME') {
      const u = await this.prisma.adAuction.update({ where: { id }, data: { pausedAt: null, lifecycleStatus: 'BIDDING_LIVE' } });
      await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdAuction', entityId: id, after: { action: 'RESUME' } });
      return u;
    }
    if (action === 'START') {
      const u = await this.prisma.adAuction.update({ where: { id }, data: { pausedAt: null, lifecycleStatus: 'BIDDING_LIVE' } });
      await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdAuction', entityId: id, after: { action: 'START' } });
      return u;
    }
    if (action === 'FINALIZE') {
      const u = await this.prisma.adAuction.update({ where: { id }, data: { lifecycleStatus: 'FINALIZED' } });
      await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdAuction', entityId: id, after: { action: 'FINALIZE' } });
      return u;
    }

    // CANCEL auction -> create refunds for any paid transactions cleanly
    const updated = await this.prisma.adAuction.update({
      where: { id },
      data: { lifecycleStatus: 'CANCELLED', cancelledReason: existing.cancelledReason || 'Cancelled by Admin' },
    });
    const paidTxs = await this.prisma.adPaymentTransaction.findMany({ where: { auctionId: id, status: 'SUCCESS' } });
    for (const tx of paidTxs) {
      await this.prisma.adRefundRequest.upsert({
        where: { idempotencyKey: `cancel_refund:${tx.id}` },
        create: {
          idempotencyKey: `cancel_refund:${tx.id}`,
          transactionId: tx.id,
          auctionId: id,
          adId: tx.adId,
          businessId: tx.businessId,
          userId: tx.userId,
          amount: tx.amount,
          reason: `Auction "${existing.title}" cancelled by Admin`,
          status: 'PENDING_ADMIN_APPROVAL',
        },
        update: {},
      });
      await this.notifications.emitEvent({
        eventKey: 'REFUND_INITIATED',
        userId: tx.userId,
        auctionId: id,
        adId: tx.adId,
        vars: { amount: Number(tx.amount), title: existing.title, reason: 'Auction cancelled by Admin' },
        bypassThrottle: true,
      });
    }
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdAuction', entityId: id, after: { action: 'CANCEL', refundsQueued: paidTxs.length } });
    return updated;
  }

  /**
   * Freezes final leaderboard, issues provisional slot reservations for top slotCapacity winners,
   * marks ads outside top N as OUT_OF_TOP_50, and notifies participants.
   */
  async finalizeAuctionClosure(auctionId: string, actorId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ad_auctions" WHERE id = ${auctionId} FOR UPDATE`;
      const auction = await tx.adAuction.findUnique({ where: { id: auctionId } });
      if (!auction) throw new NotFoundException('Auction not found');
      if (['AUCTION_CLOSED', 'WINNER_VERIFICATION', 'PAYMENT_VERIFICATION', 'FINALIZED', 'CANCELLED'].includes(auction.lifecycleStatus)) {
        return { auction, winners: [], outside: [], alreadyClosed: true };
      }

      const { sortedIds } = await this.recomputeRankingTx(tx, auctionId, auction.slotCapacity);
      const ads = await tx.marketplaceAd.findMany({
        where: { id: { in: sortedIds } },
        orderBy: { currentRank: 'asc' },
      });

      const winners: typeof ads = [];
      const outside: typeof ads = [];
      for (const ad of ads) {
        const rank = ad.currentRank ?? 9999;
        if (rank <= auction.slotCapacity) {
          winners.push(ad);
          await tx.marketplaceAd.update({
            where: { id: ad.id },
            data: { lifecycleStatus: 'WON_PENDING_PAYMENT', slotNumber: rank },
          });
          const existingRes = await tx.adSlotReservation.findFirst({
            where: { auctionId, adId: ad.id, status: { in: ['PROVISIONAL', 'CONFIRMED'] } },
          });
          if (!existingRes) {
            await tx.adSlotReservation.create({
              data: {
                auctionId,
                slotNumber: rank,
                adId: ad.id,
                businessId: ad.businessId,
                userId: ad.ownerUserId,
                bidAmount: ad.highestBidAmount ?? auction.startingBid,
                status: 'PROVISIONAL',
                paymentStatus: auction.paymentRequired ? 'UNPAID' : 'PAID',
              },
            });
          }
        } else {
          outside.push(ad);
          await tx.marketplaceAd.update({
            where: { id: ad.id },
            data: { lifecycleStatus: 'OUT_OF_TOP_50', slotNumber: null },
          });
        }
      }

      const updatedAuction = await tx.adAuction.update({
        where: { id: auctionId },
        data: { lifecycleStatus: 'AUCTION_CLOSED', closedAt: new Date() },
      });
      return { auction: updatedAuction, winners, outside, alreadyClosed: false };
    }, { maxWait: 25000, timeout: 30000 });

    if (!result.alreadyClosed) {
      await this.audit.log({
        userId: actorId,
        action: 'UPDATE',
        entityType: 'AdAuction',
        entityId: auctionId,
        after: { lifecycleStatus: 'AUCTION_CLOSED', winnersCount: result.winners.length },
      });
      for (const w of result.winners) {
        await this.notifications.emitEvent({
          eventKey: 'AUCTION_CLOSED',
          userId: w.ownerUserId,
          auctionId,
          adId: w.id,
          vars: { city: w.city, rank: w.currentRank ?? 0, businessName: w.businessName },
          bypassThrottle: true,
        });
        await this.notifications.emitEvent({
          eventKey: 'WINNER_SELECTED',
          userId: w.ownerUserId,
          auctionId,
          adId: w.id,
          vars: { city: w.city, rank: w.currentRank ?? 0, slot: w.currentRank ?? 0, businessName: w.businessName },
          bypassThrottle: true,
        });
        if (result.auction.paymentRequired) {
          await this.notifications.emitEvent({
            eventKey: 'PAYMENT_REQUIRED',
            userId: w.ownerUserId,
            auctionId,
            adId: w.id,
            vars: {
              city: w.city,
              slot: w.currentRank ?? 0,
              amount: Number(w.highestBidAmount ?? result.auction.startingBid),
              businessName: w.businessName,
            },
            bypassThrottle: true,
          });
        }
      }
      for (const o of result.outside) {
        await this.notifications.emitEvent({
          eventKey: 'OUTSIDE_TOP_50',
          userId: o.ownerUserId,
          auctionId,
          adId: o.id,
          vars: { city: o.city, rank: o.currentRank ?? 0, businessName: o.businessName },
          bypassThrottle: true,
        });
        await this.notifications.emitEvent({
          eventKey: 'WINNER_NOT_SELECTED',
          userId: o.ownerUserId,
          auctionId,
          adId: o.id,
          vars: { city: o.city, rank: o.currentRank ?? 0, businessName: o.businessName },
          bypassThrottle: true,
        });
      }
    }
    return result;
  }

  /**
   * Increases city auction slot capacity safely without corrupting existing rankings or confirmed reservations.
   */
  async adminAddSlotsToAuction(actorId: string, auctionId: string, dto: AddAuctionSlotsDto) {
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ad_auctions" WHERE id = ${auctionId} FOR UPDATE`;
      const auction = await tx.adAuction.findUnique({ where: { id: auctionId } });
      if (!auction) throw new NotFoundException('Auction not found');
      const newCap = auction.slotCapacity + dto.addSlots;
      const u = await tx.adAuction.update({
        where: { id: auctionId },
        data: { slotCapacity: newCap },
      });
      await this.recomputeRankingTx(tx, auctionId, newCap);
      return u;
    });
    await this.audit.log({
      userId: actorId,
      action: 'UPDATE',
      entityType: 'AdAuction',
      entityId: auctionId,
      after: { addedSlots: dto.addSlots, newCapacity: updated.slotCapacity, reason: dto.reason },
    });
    return updated;
  }

  async adminGetAuctionSlots(auctionId: string) {
    const auction = await this.prisma.adAuction.findUnique({ where: { id: auctionId }, include: { geoLocation: true } });
    if (!auction) throw new NotFoundException('Auction not found');
    const [reservations, bids, ads] = await Promise.all([
      this.prisma.adSlotReservation.findMany({
        where: { auctionId },
        include: { ad: true },
        orderBy: [{ slotNumber: 'asc' }, { reservedAt: 'asc' }],
      }),
      this.prisma.adAuctionBid.findMany({
        where: { auctionId },
        include: { ad: { select: { businessName: true, title: true } } },
        orderBy: { serverTimestamp: 'desc' },
        take: 100,
      }),
      this.prisma.marketplaceAd.findMany({
        where: { auctionId },
        orderBy: [{ currentRank: 'asc' }, { highestBidAmount: 'desc' }],
      }),
    ]);

    return {
      auction: { ...auction, startingBid: Number(auction.startingBid), minBidIncrement: Number(auction.minBidIncrement) },
      reservations: reservations.map((r) => ({ ...r, bidAmount: Number(r.bidAmount) })),
      ads: ads.map((a) => ({ ...a, highestBidAmount: a.highestBidAmount != null ? Number(a.highestBidAmount) : null })),
      bids: bids.map((b) => ({ ...b, amount: Number(b.amount) })),
    };
  }

  async adminConfirmWinnerReservation(actorId: string, reservationId: string) {
    const res = await this.prisma.$transaction(async (tx) => {
      const r = await tx.adSlotReservation.findUnique({ where: { id: reservationId }, include: { auction: true, ad: true } });
      if (!r) throw new NotFoundException('Reservation not found');
      await tx.$queryRaw`SELECT id FROM "ad_auctions" WHERE id = ${r.auctionId} FOR UPDATE`;

      // Guard against duplicate active confirmed slot
      const otherConfirmed = await tx.adSlotReservation.findFirst({
        where: { auctionId: r.auctionId, slotNumber: r.slotNumber, id: { not: r.id }, status: 'CONFIRMED' },
      });
      if (otherConfirmed) {
        await tx.adSlotReservation.update({
          where: { id: r.id },
          data: { status: 'CONFLICT_REVIEW', conflictNote: `Slot #${r.slotNumber} already confirmed to ${otherConfirmed.id}` },
        });
        throw new ConflictException(`Slot #${r.slotNumber} already confirmed to another advertiser.`);
      }

      const confirmed = await tx.adSlotReservation.update({
        where: { id: r.id },
        data: { status: 'CONFIRMED', adminConfirmed: true, confirmedAt: new Date() },
      });
      await tx.marketplaceAd.update({
        where: { id: r.adId },
        data: { slotNumber: r.slotNumber },
      });
      return { confirmed, ad: r.ad };
    });

    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdSlotReservation', entityId: reservationId, after: { status: 'CONFIRMED' } });
    await this.notifications.emitEvent({
      eventKey: 'WINNER_CONFIRMED',
      userId: res.ad.ownerUserId,
      auctionId: res.ad.auctionId,
      adId: res.ad.id,
      vars: { city: res.ad.city, rank: res.confirmed.slotNumber, businessName: res.ad.businessName },
      bypassThrottle: true,
    });
    return res.confirmed;
  }

  async adminReleaseReservation(actorId: string, reservationId: string, reason = 'Released by Admin') {
    const updated = await this.prisma.adSlotReservation.update({
      where: { id: reservationId },
      data: { status: 'RELEASED', releasedAt: new Date(), conflictNote: reason },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdSlotReservation', entityId: reservationId, after: { status: 'RELEASED', reason } });
    return updated;
  }

  // Admin Ad Moderation & Publication (enforces payment & approval!)
  async adminListAds(city?: string, category?: string, status?: string, search?: string) {
    const normCity = city ? normalizeGeoSegment(city) : '';
    const rows = await this.prisma.marketplaceAd.findMany({
      where: {
        ...(status ? { lifecycleStatus: status } : {}),
        ...(category ? { businessCategory: category } : {}),
      },
      include: { auction: { select: { title: true, paymentRequired: true, adDurationDays: true } } },
      orderBy: [{ currentRank: 'asc' }, { createdAt: 'desc' }],
    });

    return rows
      .filter((r) => {
        if (normCity && !r.normalizedGeoKey.includes(normCity) && !normalizeGeoSegment(r.city).includes(normCity)) return false;
        if (search?.trim()) {
          const q = search.trim().toLowerCase();
          return `${r.businessName} ${r.title} ${r.ownerName} ${r.city}`.toLowerCase().includes(q);
        }
        return true;
      })
      .map((a) => ({
        ...a,
        originalPrice: a.originalPrice != null ? Number(a.originalPrice) : null,
        offerPrice: a.offerPrice != null ? Number(a.offerPrice) : null,
        highestBidAmount: a.highestBidAmount != null ? Number(a.highestBidAmount) : null,
      }));
  }

  async adminApproveAndPublishAd(actorId: string, adId: string, dto: ModerateAdDto) {
    const ad = await this.prisma.marketplaceAd.findUnique({ where: { id: adId }, include: { auction: true } });
    if (!ad) throw new NotFoundException('Advertisement not found');

    if (ad.auction.paymentRequired) {
      const paidTx = await this.prisma.adPaymentTransaction.findFirst({ where: { adId: ad.id, status: 'SUCCESS' } });
      if (!paidTx) {
        throw new BadRequestException('Cannot publish advertisement before payment verification is complete.');
      }
    }

    const res = await this.prisma.adSlotReservation.findFirst({
      where: { adId: ad.id, status: { in: ['PROVISIONAL', 'CONFIRMED'] } },
    });
    if (res && res.status !== 'CONFIRMED') {
      await this.prisma.adSlotReservation.update({
        where: { id: res.id },
        data: { status: 'CONFIRMED', adminConfirmed: true, confirmedAt: new Date() },
      });
    }

    const now = new Date();
    const publishedAt = dto.publishedAt ? new Date(dto.publishedAt) : now;
    const expiresAt = dto.expiresAt
      ? new Date(dto.expiresAt)
      : new Date(publishedAt.getTime() + (ad.auction.adDurationDays || 30) * 86_400_000);
    const nextStatus = publishedAt > now ? 'AD_SCHEDULED' : 'AD_LIVE';

    const updated = await this.prisma.marketplaceAd.update({
      where: { id: ad.id },
      data: {
        lifecycleStatus: nextStatus,
        approvedByUserId: actorId,
        approvedAt: now,
        publishedAt,
        expiresAt,
        adminAuditNote: dto.adminAuditNote ?? ad.adminAuditNote,
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'MarketplaceAd', entityId: ad.id, after: { lifecycleStatus: nextStatus, publishedAt, expiresAt } });

    await this.notifications.emitEvent({
      eventKey: 'AD_APPROVED',
      userId: ad.ownerUserId,
      auctionId: ad.auctionId,
      adId: ad.id,
      vars: { city: ad.city, title: ad.title, businessName: ad.businessName },
      bypassThrottle: true,
    });
    if (nextStatus === 'AD_LIVE') {
      await this.notifications.emitEvent({
        eventKey: 'AD_LIVE',
        userId: ad.ownerUserId,
        auctionId: ad.auctionId,
        adId: ad.id,
        ctaTarget: `/marketplace/ad/${ad.id}`,
        vars: { city: ad.city, title: ad.title, businessName: ad.businessName },
        bypassThrottle: true,
      });
    }
    return updated;
  }

  async adminRejectAd(actorId: string, adId: string, dto: ModerateAdDto) {
    const ad = await this.prisma.marketplaceAd.findUnique({ where: { id: adId } });
    if (!ad) throw new NotFoundException('Advertisement not found');
    const reason = dto.rejectionReason?.trim() || 'Policy or verification guidelines not met';
    const updated = await this.prisma.marketplaceAd.update({
      where: { id: ad.id },
      data: { lifecycleStatus: 'AD_REJECTED', rejectionReason: reason, adminAuditNote: dto.adminAuditNote ?? ad.adminAuditNote },
    });
    await this.prisma.adSlotReservation.updateMany({
      where: { adId: ad.id, status: { in: ['PROVISIONAL', 'CONFIRMED'] } },
      data: { status: 'REJECTED', releasedAt: new Date(), conflictNote: reason },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'MarketplaceAd', entityId: ad.id, after: { lifecycleStatus: 'AD_REJECTED', reason } });

    await this.notifications.emitEvent({
      eventKey: 'AD_REJECTED',
      userId: ad.ownerUserId,
      auctionId: ad.auctionId,
      adId: ad.id,
      vars: { city: ad.city, title: ad.title, reason },
      bypassThrottle: true,
    });
    return updated;
  }

  async adminSetAdState(actorId: string, adId: string, action: 'PAUSE' | 'RESUME' | 'TERMINATE' | 'RECOVER' | 'REPUBLISH', dto?: ModerateAdDto) {
    const ad = await this.prisma.marketplaceAd.findUnique({ where: { id: adId } });
    if (!ad) throw new NotFoundException('Advertisement not found');
    const map: Record<string, string> = {
      PAUSE: 'AD_PAUSED',
      RESUME: 'AD_LIVE',
      TERMINATE: 'AD_SUSPENDED',
      RECOVER: 'PAYMENT_VERIFIED',
      REPUBLISH: 'AD_LIVE',
    };
    const nextStatus = map[action];
    if (nextStatus === 'AD_LIVE') {
      return this.adminApproveAndPublishAd(actorId, adId, dto ?? {});
    }
    const updated = await this.prisma.marketplaceAd.update({
      where: { id: adId },
      data: {
        lifecycleStatus: nextStatus,
        ...(dto?.title ? { title: dto.title.trim() } : {}),
        ...(dto?.offerHeadline ? { offerHeadline: dto.offerHeadline.trim() } : {}),
        ...(dto?.offerDescription ? { offerDescription: dto.offerDescription.trim() } : {}),
        ...(dto?.adminAuditNote ? { adminAuditNote: dto.adminAuditNote } : {}),
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'MarketplaceAd', entityId: adId, after: { action, nextStatus } });
    return updated;
  }

  async adminEditAdContent(actorId: string, adId: string, dto: ModerateAdDto) {
    const ad = await this.prisma.marketplaceAd.findUnique({ where: { id: adId } });
    if (!ad) throw new NotFoundException('Advertisement not found');
    const updated = await this.prisma.marketplaceAd.update({
      where: { id: adId },
      data: {
        title: dto.title?.trim() ?? ad.title,
        offerHeadline: dto.offerHeadline?.trim() ?? ad.offerHeadline,
        offerDescription: dto.offerDescription?.trim() ?? ad.offerDescription,
        publishedAt: dto.publishedAt ? new Date(dto.publishedAt) : ad.publishedAt,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : ad.expiresAt,
        adminAuditNote: dto.adminAuditNote ?? ad.adminAuditNote,
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'MarketplaceAd', entityId: adId, after: dto as object });
    return updated;
  }

  // Slot requests admin
  async adminListSlotRequests() {
    const rows = await this.prisma.adSlotRequest.findMany({
      include: { geoLocation: true, auction: { select: { title: true, slotCapacity: true } } },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    });
    return rows;
  }

  async adminReviewSlotRequest(actorId: string, id: string, dto: ReviewSlotRequestDto) {
    const req = await this.prisma.adSlotRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('Slot request not found');
    const added = dto.status === 'APPROVED' ? (dto.addSlots ?? req.requestedSlots) : 0;

    if (dto.status === 'APPROVED' && added > 0) {
      if (req.auctionId) {
        await this.adminAddSlotsToAuction(actorId, req.auctionId, { addSlots: added, reason: dto.adminNote ?? 'Slot request approved' });
      } else {
        await this.prisma.geoLocation.update({
          where: { id: req.geoLocationId },
          data: { defaultSlotCapacity: { increment: added } },
        });
      }
    }

    const updated = await this.prisma.adSlotRequest.update({
      where: { id },
      data: {
        status: dto.status,
        approvedSlotsAdded: added,
        adminNote: dto.adminNote ?? null,
        reviewedByAdminId: actorId,
        reviewedAt: new Date(),
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdSlotRequest', entityId: id, after: { status: dto.status, added } });
    return updated;
  }

  // Payment config, transactions, refunds admin
  async adminGetPaymentsCenter() {
    await this.ensureSeeded();
    const [gateway, transactions, refunds] = await Promise.all([
      this.prisma.adPaymentGatewayConfig.findUnique({ where: { id: 'default' } }),
      this.prisma.adPaymentTransaction.findMany({
        include: { ad: { select: { title: true, businessName: true, city: true, slotNumber: true } } },
        orderBy: { createdAt: 'desc' },
        take: 150,
      }),
      this.prisma.adRefundRequest.findMany({
        include: { transaction: { select: { method: true, razorpayPaymentId: true, upiReferenceId: true } } },
        orderBy: { createdAt: 'desc' },
        take: 150,
      }),
    ]);

    return {
      gateway,
      razorpayConfiguredOnServer: this.razorpay.enabled,
      transactions: transactions.map((t) => ({ ...t, amount: Number(t.amount) })),
      refunds: refunds.map((r) => ({ ...r, amount: Number(r.amount) })),
    };
  }

  async adminUpdatePaymentGateway(actorId: string, dto: UpdatePaymentGatewayDto) {
    await this.ensureSeeded();
    const existing = await this.prisma.adPaymentGatewayConfig.findUnique({ where: { id: 'default' } });
    const updated = await this.prisma.adPaymentGatewayConfig.update({
      where: { id: 'default' },
      data: {
        mode: dto.mode ?? existing?.mode ?? 'BOTH',
        razorpayEnabled: dto.razorpayEnabled ?? existing?.razorpayEnabled ?? true,
        razorpayKeyId: dto.razorpayKeyId !== undefined ? dto.razorpayKeyId : existing?.razorpayKeyId,
        upiEnabled: dto.upiEnabled ?? existing?.upiEnabled ?? true,
        upiId: dto.upiId !== undefined ? dto.upiId.trim() : existing?.upiId,
        upiPayeeName: dto.upiPayeeName !== undefined ? dto.upiPayeeName.trim() : existing?.upiPayeeName,
        upiQrUrl: dto.upiQrUrl !== undefined ? dto.upiQrUrl.trim() : existing?.upiQrUrl,
        upiInstructions: dto.upiInstructions !== undefined ? dto.upiInstructions.trim() : existing?.upiInstructions,
        requireUpiScreenshot: dto.requireUpiScreenshot ?? existing?.requireUpiScreenshot ?? true,
        paymentDeadlineHours: dto.paymentDeadlineHours ?? existing?.paymentDeadlineHours ?? 24,
        winnerConfirmHours: dto.winnerConfirmHours ?? existing?.winnerConfirmHours ?? 48,
        allowedGeoLevelsJson: dto.allowedGeoLevels ?? (existing?.allowedGeoLevelsJson as never),
        termsAndConditions: dto.termsAndConditions ?? existing?.termsAndConditions,
        refundPolicy: dto.refundPolicy ?? existing?.refundPolicy,
        notificationCooldownSec: dto.notificationCooldownSec ?? existing?.notificationCooldownSec ?? 120,
        updatedByUserId: actorId,
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdPaymentGatewayConfig', entityId: 'default', after: { mode: updated.mode, allowedGeoLevelsJson: updated.allowedGeoLevelsJson } });
    return updated;
  }

  async adminVerifyUpiOrManualTransaction(actorId: string, txId: string, dto: AdminVerifyPaymentDto) {
    const payTx = await this.prisma.adPaymentTransaction.findUnique({ where: { id: txId } });
    if (!payTx) throw new NotFoundException('Transaction not found');
    if (dto.status === 'SUCCESS') {
      const res = await this.applyVerifiedPaymentAndCheckConflict(txId, undefined, `admin:${actorId}`);
      await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdPaymentTransaction', entityId: txId, after: { status: res.transaction.status, duplicateConflict: res.duplicateConflict } });
      return { ...res.transaction, amount: Number(res.transaction.amount), duplicateConflict: res.duplicateConflict };
    }
    const updated = await this.prisma.adPaymentTransaction.update({
      where: { id: txId },
      data: {
        status: dto.status,
        verifiedByAdminId: actorId,
        verifiedAt: new Date(),
        failureReason: dto.note ?? `Marked ${dto.status} by Admin`,
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdPaymentTransaction', entityId: txId, after: { status: dto.status, note: dto.note } });
    return { ...updated, amount: Number(updated.amount) };
  }

  async adminProcessRefund(actorId: string, refundId: string, dto: ProcessAdRefundDto) {
    const refund = await this.prisma.adRefundRequest.findUnique({
      where: { id: refundId },
      include: { transaction: true },
    });
    if (!refund) throw new NotFoundException('Refund request not found');
    if (['COMPLETED', 'REJECTED'].includes(refund.status)) {
      return { ...refund, amount: Number(refund.amount), idempotent: true };
    }

    if (dto.decision === 'REJECTED') {
      const updated = await this.prisma.adRefundRequest.update({
        where: { id: refundId },
        data: {
          status: 'REJECTED',
          approvedByAdminId: actorId,
          rejectedReason: dto.note ?? 'Rejected by Admin',
          processedAt: new Date(),
        },
      });
      await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdRefundRequest', entityId: refundId, after: { status: 'REJECTED' } });
      return { ...updated, amount: Number(updated.amount) };
    }

    let refCode = dto.manualRefundReference?.trim() || `REF-${refund.id.slice(-8).toUpperCase()}`;
    let rzpRefundId: string | null = null;
    let finalStatus = 'COMPLETED';

    if (refund.transaction.method === 'RAZORPAY' && refund.transaction.razorpayPaymentId && this.razorpay.enabled) {
      try {
        const r = await this.razorpay.refundPayment(refund.transaction.razorpayPaymentId, Number(refund.amount), {
          refundRequestId: refund.id,
        });
        rzpRefundId = r.id;
        refCode = r.id;
        finalStatus = r.status === 'processed' ? 'COMPLETED' : 'PROCESSING';
      } catch (err) {
        const failed = await this.prisma.adRefundRequest.update({
          where: { id: refundId },
          data: { status: 'FAILED', approvedByAdminId: actorId, rejectedReason: (err as Error).message },
        });
        return { ...failed, amount: Number(failed.amount) };
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.adRefundRequest.update({
        where: { id: refundId },
        data: {
          status: finalStatus,
          approvedByAdminId: actorId,
          refundReference: refCode,
          razorpayRefundId: rzpRefundId,
          processedAt: new Date(),
        },
      });
      await tx.adPaymentTransaction.update({
        where: { id: refund.transactionId },
        data: { status: 'REFUNDED' },
      });
      if (refund.transaction.reservationId) {
        await tx.adSlotReservation.update({
          where: { id: refund.transaction.reservationId },
          data: { paymentStatus: 'REFUNDED', status: 'RELEASED', releasedAt: new Date() },
        });
      }
      return u;
    });

    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdRefundRequest', entityId: refundId, after: { status: finalStatus, refCode } });
    await this.notifications.emitEvent({
      eventKey: 'REFUND_APPROVED',
      userId: refund.userId,
      auctionId: refund.auctionId ?? undefined,
      adId: refund.adId ?? undefined,
      vars: { amount: Number(refund.amount), reason: refund.reason, ref: refCode },
      bypassThrottle: true,
    });
    return { ...updated, amount: Number(updated.amount) };
  }

  async adminCheckOrSimulateDuplicateConflict(actorId: string, dto: SimulateDuplicateConflictDto) {
    // Handles conflict detection when two reservations contend for the same slot
    const reservations = await this.prisma.adSlotReservation.findMany({
      where: { auctionId: dto.auctionId, slotNumber: dto.slotNumber, status: { in: ['PROVISIONAL', 'CONFIRMED', 'CONFLICT_REVIEW'] } },
      orderBy: { reservedAt: 'asc' },
    });
    if (reservations.length === 0) throw new NotFoundException('No base reservation for that slot');
    const primary = reservations[0];
    const ad2 = await this.prisma.marketplaceAd.findUnique({ where: { id: dto.secondAdId } });
    if (!ad2) throw new NotFoundException('Second ad not found');

    const conflictRes = await this.prisma.adSlotReservation.create({
      data: {
        auctionId: dto.auctionId,
        slotNumber: dto.slotNumber,
        adId: ad2.id,
        businessId: ad2.businessId,
        userId: ad2.ownerUserId,
        bidAmount: ad2.highestBidAmount ?? primary.bidAmount,
        status: 'CONFLICT_REVIEW',
        paymentStatus: 'PAID',
        conflictNote: `Duplicate booking conflict with earliest reservation ${primary.id} on Slot #${dto.slotNumber}`,
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdSlotReservation', entityId: conflictRes.id, after: { conflictWith: primary.id, slotNumber: dto.slotNumber } });
    return { earliestPreserved: primary, flaggedConflict: conflictRes };
  }

  // Notification rules & triggers Admin (G)
  async adminGetNotificationsCenter() {
    await this.ensureSeeded();
    const [rules, recentLogs] = await Promise.all([
      this.prisma.adNotificationRule.findMany({ orderBy: { eventKey: 'asc' } }),
      this.prisma.adminNotification.findMany({
        where: { OR: [{ ctaTarget: { startsWith: '/marketplace' } }, { channel: 'PUSH' }] },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
    ]);
    return { rules, recentLogs };
  }

  async adminUpdateNotificationRule(actorId: string, eventKey: string, dto: UpdateAdNotifRuleDto) {
    const existing = await this.prisma.adNotificationRule.findUnique({ where: { eventKey } });
    if (!existing) throw new NotFoundException(`Unknown eventKey: ${eventKey}`);
    const updated = await this.prisma.adNotificationRule.update({
      where: { eventKey },
      data: {
        enabled: dto.enabled ?? existing.enabled,
        cooldownSec: dto.cooldownSec ?? existing.cooldownSec,
        titleEn: dto.titleEn ?? existing.titleEn,
        bodyEn: dto.bodyEn ?? existing.bodyEn,
        titleHi: dto.titleHi ?? existing.titleHi,
        bodyHi: dto.bodyHi ?? existing.bodyHi,
        titleMr: dto.titleMr ?? existing.titleMr,
        bodyMr: dto.bodyMr ?? existing.bodyMr,
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdNotificationRule', entityId: eventKey, after: { enabled: updated.enabled } });
    return updated;
  }

  async adminSendTargetedNotification(actorId: string, dto: TargetAdNotifDto) {
    const res = await this.notifications.dispatchTargetedManual({ actorId, ...dto });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdminNotification', entityId: res.notificationIds[0] ?? 'none', after: { sentToUsers: res.sentToUsers } });
    return res;
  }

  // More Management: Categories, Reports, Fraud Flags, Audit Logs, City Performance & CSV (H)
  async adminGetMoreCenter() {
    await this.ensureSeeded();
    const [categories, reports, fraudBids, auditLogs, cityPerf] = await Promise.all([
      this.prisma.adBusinessCategory.findMany({ orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }] }),
      this.prisma.adModerationReport.findMany({
        include: { ad: { select: { title: true, businessName: true, city: true, lifecycleStatus: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.adAuctionBid.findMany({
        where: { suspiciousFlag: true },
        include: { ad: { select: { businessName: true, city: true, title: true } } },
        orderBy: { serverTimestamp: 'desc' },
        take: 100,
      }),
      this.prisma.auditLog.findMany({
        where: { entityType: { in: ['GeoLocation', 'AdAuction', 'MarketplaceAd', 'AdSlotReservation', 'AdPaymentTransaction', 'AdRefundRequest', 'AdPaymentGatewayConfig', 'AdSlotRequest'] } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.marketplaceAd.groupBy({
        by: ['normalizedGeoKey', 'city'],
        _count: { id: true },
        _sum: { impressionsCount: true, clicksCount: true, whatsappClicksCount: true, callClicksCount: true },
      }),
    ]);

    return {
      categories,
      reports,
      fraudBids: fraudBids.map((b) => ({ ...b, amount: Number(b.amount) })),
      auditLogs,
      cityPerformance: cityPerf.map((c) => ({
        normalizedGeoKey: c.normalizedGeoKey,
        city: c.city,
        adsCount: c._count.id,
        impressions: c._sum.impressionsCount ?? 0,
        clicks: c._sum.clicksCount ?? 0,
        whatsappClicks: c._sum.whatsappClicksCount ?? 0,
        callClicks: c._sum.callClicksCount ?? 0,
      })),
    };
  }

  async adminUpsertCategory(actorId: string, dto: UpsertAdCategoryDto) {
    const row = await this.prisma.adBusinessCategory.upsert({
      where: { kind_nameEn: { kind: dto.kind, nameEn: dto.nameEn.trim() } },
      create: {
        kind: dto.kind,
        nameEn: dto.nameEn.trim(),
        nameHi: dto.nameHi.trim(),
        nameMr: dto.nameMr.trim(),
        isActive: dto.isActive ?? true,
        sortOrder: dto.sortOrder ?? 10,
      },
      update: {
        nameHi: dto.nameHi.trim(),
        nameMr: dto.nameMr.trim(),
        isActive: dto.isActive ?? true,
        sortOrder: dto.sortOrder ?? 10,
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdBusinessCategory', entityId: row.id, after: { nameEn: row.nameEn } });
    return row;
  }

  async adminReviewReport(actorId: string, id: string, status: 'REVIEWED' | 'DISMISSED' | 'ACTION_TAKEN') {
    const r = await this.prisma.adModerationReport.update({
      where: { id },
      data: { status, reviewedByAdminId: actorId, reviewedAt: new Date() },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdModerationReport', entityId: id, after: { status } });
    return r;
  }

  async adminExportTransactionsCsv(): Promise<string> {
    const rows = await this.prisma.adPaymentTransaction.findMany({
      include: { ad: { select: { title: true, businessName: true, city: true } } },
      orderBy: { createdAt: 'desc' },
    });
    const escapeCsv = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['TransactionId', 'Business', 'AdTitle', 'City', 'Method', 'AmountINR', 'Status', 'RazorpayOrder', 'RazorpayPayment', 'UpiRef', 'Conflict', 'CreatedAt'].join(',');
    const lines = rows.map((r) =>
      [
        r.id,
        r.ad.businessName,
        r.ad.title,
        r.ad.city,
        r.method,
        Number(r.amount),
        r.status,
        r.razorpayOrderId ?? '',
        r.razorpayPaymentId ?? '',
        r.upiReferenceId ?? '',
        r.isDuplicateConflict ? 'YES' : 'NO',
        r.createdAt.toISOString(),
      ]
        .map(escapeCsv)
        .join(','),
    );
    return [header, ...lines].join('\n');
  }

  // ---------------- SOCIAL ENGAGEMENT, COMMENTS, RATINGS & SAVED ADS ----------------

  async toggleAdLike(user: AuthenticatedUser, adId: string) {
    const [ad, dbUser] = await Promise.all([
      this.prisma.marketplaceAd.findUnique({ where: { id: adId } }),
      this.prisma.user.findUnique({ where: { id: user.userId }, select: { displayName: true, avatarUrl: true } }),
    ]);
    if (!ad) throw new NotFoundException('Advertisement not found');
    const existing = await this.prisma.adSocialInteraction.findUnique({
      where: { adId_userId: { adId, userId: user.userId } },
    });
    const nextLiked = !(existing?.liked ?? false);
    await this.prisma.adSocialInteraction.upsert({
      where: { adId_userId: { adId, userId: user.userId } },
      create: {
        adId,
        userId: user.userId,
        userName: dbUser?.displayName || 'Merchant',
        userAvatarUrl: dbUser?.avatarUrl ?? null,
        liked: nextLiked,
      },
      update: {
        liked: nextLiked,
        userName: dbUser?.displayName || existing?.userName || 'Merchant',
        userAvatarUrl: dbUser?.avatarUrl ?? existing?.userAvatarUrl ?? null,
      },
    });
    const likesCount = await this.prisma.adSocialInteraction.count({ where: { adId, liked: true, status: 'ACTIVE' } });
    await this.prisma.marketplaceAd.update({ where: { id: adId }, data: { likesCount } });
    return { liked: nextLiked, likesCount };
  }

  async toggleAdSave(user: AuthenticatedUser, adId: string) {
    const [ad, dbUser] = await Promise.all([
      this.prisma.marketplaceAd.findUnique({ where: { id: adId } }),
      this.prisma.user.findUnique({ where: { id: user.userId }, select: { displayName: true, avatarUrl: true } }),
    ]);
    if (!ad) throw new NotFoundException('Advertisement not found');
    const existing = await this.prisma.adSocialInteraction.findUnique({
      where: { adId_userId: { adId, userId: user.userId } },
    });
    const nextSaved = !(existing?.saved ?? false);
    await this.prisma.adSocialInteraction.upsert({
      where: { adId_userId: { adId, userId: user.userId } },
      create: {
        adId,
        userId: user.userId,
        userName: dbUser?.displayName || 'Merchant',
        userAvatarUrl: dbUser?.avatarUrl ?? null,
        saved: nextSaved,
      },
      update: { saved: nextSaved },
    });
    const savesCount = await this.prisma.adSocialInteraction.count({ where: { adId, saved: true, status: 'ACTIVE' } });
    await this.prisma.marketplaceAd.update({ where: { id: adId }, data: { savesCount } });
    return { saved: nextSaved, savesCount };
  }

  async rateAd(user: AuthenticatedUser, adId: string, dto: RateAdDto) {
    const [ad, dbUser] = await Promise.all([
      this.prisma.marketplaceAd.findUnique({ where: { id: adId } }),
      this.prisma.user.findUnique({ where: { id: user.userId }, select: { displayName: true, avatarUrl: true } }),
    ]);
    if (!ad) throw new NotFoundException('Advertisement not found');
    await this.prisma.adSocialInteraction.upsert({
      where: { adId_userId: { adId, userId: user.userId } },
      create: {
        adId,
        userId: user.userId,
        userName: dbUser?.displayName || 'Merchant',
        userAvatarUrl: dbUser?.avatarUrl ?? null,
        rating: dto.rating,
        reviewText: dto.reviewText?.trim() || null,
      },
      update: {
        rating: dto.rating,
        reviewText: dto.reviewText?.trim() || null,
        userName: dbUser?.displayName || 'Merchant',
      },
    });
    const agg = await this.prisma.adSocialInteraction.aggregate({
      where: { adId, rating: { not: null }, status: 'ACTIVE' },
      _avg: { rating: true },
      _count: { rating: true },
    });
    const ratingAvg = Number((agg._avg.rating ?? 0).toFixed(2));
    const ratingsCount = agg._count.rating ?? 0;
    await this.prisma.marketplaceAd.update({
      where: { id: adId },
      data: { ratingAvg, ratingsCount },
    });
    return { rating: dto.rating, ratingAvg, ratingsCount };
  }

  async listAdComments(adId: string, limit = 25, offset = 0) {
    const safeLimit = Math.min(Math.max(1, limit), 100);
    const safeOffset = Math.max(0, offset);
    const topLevel = await this.prisma.adComment.findMany({
      where: { adId, status: 'ACTIVE', parentId: null },
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
      skip: safeOffset,
    });
    const parentIds = topLevel.map((c) => c.id);
    const replies = parentIds.length > 0
      ? await this.prisma.adComment.findMany({
          where: { adId, status: 'ACTIVE', parentId: { in: parentIds } },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    const replyMap = new Map<string, typeof replies>();
    for (const r of replies) {
      if (!r.parentId) continue;
      const arr = replyMap.get(r.parentId) ?? [];
      arr.push(r);
      replyMap.set(r.parentId, arr);
    }
    const total = await this.prisma.adComment.count({ where: { adId, status: 'ACTIVE', parentId: null } });
    return {
      total,
      comments: topLevel.map((c) => ({ ...c, replies: replyMap.get(c.id) ?? [] })),
    };
  }

  async createAdComment(user: AuthenticatedUser, adId: string, dto: CreateAdCommentDto) {
    const [ad, dbUser] = await Promise.all([
      this.prisma.marketplaceAd.findUnique({ where: { id: adId } }),
      this.prisma.user.findUnique({ where: { id: user.userId }, select: { displayName: true, avatarUrl: true } }),
    ]);
    if (!ad) throw new NotFoundException('Advertisement not found');
    const created = await this.prisma.adComment.create({
      data: {
        adId,
        userId: user.userId,
        userName: dbUser?.displayName || 'Shopkeeper',
        userAvatarUrl: dbUser?.avatarUrl ?? null,
        parentId: dto.parentId?.trim() || null,
        text: dto.text.trim(),
        status: 'ACTIVE',
      },
    });
    const commentsCount = await this.prisma.adComment.count({ where: { adId, status: 'ACTIVE' } });
    await this.prisma.marketplaceAd.update({ where: { id: adId }, data: { commentsCount } });
    return { comment: created, commentsCount };
  }

  async toggleCommentLike(user: AuthenticatedUser, commentId: string) {
    const comment = await this.prisma.adComment.findUnique({ where: { id: commentId } });
    if (!comment || comment.status !== 'ACTIVE') throw new NotFoundException('Comment not found');
    const existing = await this.prisma.adCommentLike.findUnique({
      where: { commentId_userId: { commentId, userId: user.userId } },
    });
    let liked = false;
    if (existing) {
      await this.prisma.adCommentLike.delete({ where: { id: existing.id } });
    } else {
      await this.prisma.adCommentLike.create({ data: { commentId, userId: user.userId } });
      liked = true;
    }
    const likesCount = await this.prisma.adCommentLike.count({ where: { commentId } });
    await this.prisma.adComment.update({ where: { id: commentId }, data: { likesCount } });
    return { liked, likesCount };
  }

  async deleteOwnComment(user: AuthenticatedUser, commentId: string) {
    const comment = await this.prisma.adComment.findUnique({ where: { id: commentId } });
    if (!comment) throw new NotFoundException('Comment not found');
    if (comment.userId !== user.userId) throw new ForbiddenException('You can delete only your own comments.');
    await this.prisma.adComment.update({ where: { id: commentId }, data: { status: 'DELETED' } });
    const commentsCount = await this.prisma.adComment.count({ where: { adId: comment.adId, status: 'ACTIVE' } });
    await this.prisma.marketplaceAd.update({ where: { id: comment.adId }, data: { commentsCount } });
    return { deleted: true, commentsCount };
  }

  async reportComment(user: AuthenticatedUser, commentId: string, dto: ReportAdCommentDto) {
    const comment = await this.prisma.adComment.findUnique({ where: { id: commentId } });
    if (!comment) throw new NotFoundException('Comment not found');
    const updated = await this.prisma.adComment.update({
      where: { id: commentId },
      data: { status: 'REPORTED', reportedReason: `${dto.reason} (by ${user.userId})` },
    });
    const commentsCount = await this.prisma.adComment.count({ where: { adId: comment.adId, status: 'ACTIVE' } });
    await this.prisma.marketplaceAd.update({ where: { id: comment.adId }, data: { commentsCount } });
    return updated;
  }

  async getMySavedAds(user: AuthenticatedUser) {
    const saved = await this.prisma.adSocialInteraction.findMany({
      where: { userId: user.userId, saved: true, status: 'ACTIVE' },
      include: { ad: true },
      orderBy: { updatedAt: 'desc' },
    });
    return saved.map((s) => ({
      ...s.ad,
      originalPrice: s.ad.originalPrice != null ? Number(s.ad.originalPrice) : null,
      offerPrice: s.ad.offerPrice != null ? Number(s.ad.offerPrice) : null,
      highestBidAmount: s.ad.highestBidAmount != null ? Number(s.ad.highestBidAmount) : null,
      ratingAvg: Number(s.ad.ratingAvg ?? 0),
    }));
  }

  // ---------------- ADMIN ADVANCED CONTROLS: MERGE, BLOCK SLOT, VERIFY BADGE, BUILDERS & CHARTS ----------------

  async adminMergeGeoLocations(actorId: string, dto: MergeGeoLocationDto) {
    if (dto.sourceId === dto.targetId) throw new BadRequestException('Source and target locations must differ');
    const [src, dst] = await Promise.all([
      this.prisma.geoLocation.findUnique({ where: { id: dto.sourceId } }),
      this.prisma.geoLocation.findUnique({ where: { id: dto.targetId } }),
    ]);
    if (!src || !dst) throw new NotFoundException('Location not found');

    const srcPins = Array.isArray(src.pinCodesJson) ? (src.pinCodesJson as string[]) : [];
    const dstPins = Array.isArray(dst.pinCodesJson) ? (dst.pinCodesJson as string[]) : [];
    const mergedPins = [...new Set([...dstPins, ...srcPins])];

    await this.prisma.$transaction(async (tx) => {
      await tx.adAuction.updateMany({
        where: { geoLocationId: src.id },
        data: { geoLocationId: dst.id, normalizedGeoKey: dst.normalizedKey },
      });
      await tx.marketplaceAd.updateMany({
        where: { geoLocationId: src.id },
        data: { geoLocationId: dst.id, normalizedGeoKey: dst.normalizedKey, city: dst.city, district: dst.district, state: dst.state },
      });
      await tx.business.updateMany({
        where: { geoLocationId: src.id },
        data: { geoLocationId: dst.id, city: dst.city, districtName: dst.district, stateName: dst.state },
      });
      await tx.adSlotRequest.updateMany({
        where: { geoLocationId: src.id },
        data: { geoLocationId: dst.id, cityName: dst.city },
      });
      await tx.geoLocation.update({
        where: { id: dst.id },
        data: { pinCodesJson: mergedPins },
      });
      await tx.geoLocation.update({
        where: { id: src.id },
        data: { isActive: false, mergedIntoId: dst.id },
      });
    });

    await this.audit.log({
      userId: actorId,
      action: 'UPDATE',
      entityType: 'GeoLocation',
      entityId: dst.id,
      after: { mergedSourceId: src.id, mergedSourceKey: src.normalizedKey },
    });
    return { mergedInto: dst, disabledSourceId: src.id };
  }

  async adminGetLocationUsers(geoLocationId: string) {
    const loc = await this.prisma.geoLocation.findUnique({ where: { id: geoLocationId } });
    if (!loc) throw new NotFoundException('Location not found');
    const [businesses, activeAdvertisers] = await Promise.all([
      this.prisma.business.findMany({
        where: {
          OR: [
            { geoLocationId },
            { city: { equals: loc.city, mode: 'insensitive' } },
          ],
        },
        select: { id: true, name: true, city: true, districtName: true, stateName: true, pinCode: true, ownerMobile: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.marketplaceAd.findMany({
        where: { geoLocationId },
        select: { businessId: true, businessName: true, title: true, currentRank: true, lifecycleStatus: true },
        distinct: ['businessId'],
      }),
    ]);
    return { location: loc, registeredCount: businesses.length, activeAdvertiserCount: activeAdvertisers.length, businesses, activeAdvertisers };
  }

  async adminToggleVerifiedBadge(actorId: string, adId: string, verified: boolean) {
    const updated = await this.prisma.marketplaceAd.update({
      where: { id: adId },
      data: { verifiedBadge: verified },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'MarketplaceAd', entityId: adId, after: { verifiedBadge: verified } });
    return updated;
  }

  async adminTemporarilyBlockSlot(actorId: string, auctionId: string, slotNumber: number, reason = 'Temporarily blocked by Admin') {
    const existing = await this.prisma.adSlotReservation.findFirst({
      where: { auctionId, slotNumber, status: { not: 'RELEASED' } },
    });
    if (existing && existing.status === 'CONFIRMED') {
      throw new ConflictException(`Slot #${slotNumber} holds a confirmed winner. Release it first.`);
    }
    const auction = await this.prisma.adAuction.findUnique({ where: { id: auctionId } });
    if (!auction) throw new NotFoundException('Auction not found');
    const sampleAd = await this.prisma.marketplaceAd.findFirst({ where: { auctionId } });
    if (!sampleAd) throw new BadRequestException('Auction has no participating ad record to bind slot lock');

    const blocked = existing
      ? await this.prisma.adSlotReservation.update({
          where: { id: existing.id },
          data: { status: 'BLOCKED', conflictNote: reason },
        })
      : await this.prisma.adSlotReservation.create({
          data: {
            auctionId,
            slotNumber,
            adId: sampleAd.id,
            businessId: sampleAd.businessId,
            userId: actorId,
            bidAmount: 0,
            status: 'BLOCKED',
            paymentStatus: 'UNPAID',
            conflictNote: reason,
          },
        });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdSlotReservation', entityId: blocked.id, after: { slotNumber, status: 'BLOCKED', reason } });
    return blocked;
  }

  async adminGetMarketplaceConfig() {
    await this.ensureSeeded();
    return (await this.prisma.adMarketplaceConfig.findUnique({ where: { id: 'default' } })) ?? {
      id: 'default',
      ...DEFAULT_AD_MARKETPLACE_CONFIG,
      schemaVersion: 1,
    };
  }

  async adminUpdateMarketplaceConfig(actorId: string, dto: UpdateMarketplaceConfigDto) {
    const cur = await this.adminGetMarketplaceConfig();
    const bumpSchema = dto.formSchemaJson !== undefined ? (cur.schemaVersion ?? 1) + 1 : (cur.schemaVersion ?? 1);
    const updated = await this.prisma.adMarketplaceConfig.upsert({
      where: { id: 'default' },
      create: {
        id: 'default',
        pageBuilderJson: (dto.pageBuilderJson ?? DEFAULT_AD_MARKETPLACE_CONFIG.pageBuilderJson) as object,
        formSchemaJson: (dto.formSchemaJson ?? DEFAULT_AD_MARKETPLACE_CONFIG.formSchemaJson) as object,
        top5ConfigJson: (dto.top5ConfigJson ?? DEFAULT_AD_MARKETPLACE_CONFIG.top5ConfigJson) as object,
        schemaVersion: bumpSchema,
        updatedByUserId: actorId,
      },
      update: {
        ...(dto.pageBuilderJson ? { pageBuilderJson: dto.pageBuilderJson as object } : {}),
        ...(dto.formSchemaJson ? { formSchemaJson: dto.formSchemaJson as object } : {}),
        ...(dto.top5ConfigJson ? { top5ConfigJson: dto.top5ConfigJson as object } : {}),
        schemaVersion: bumpSchema,
        updatedByUserId: actorId,
      },
    });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdMarketplaceConfig', entityId: 'default', after: { schemaVersion: bumpSchema } });
    return updated;
  }

  async adminListComments(status?: string) {
    return this.prisma.adComment.findMany({
      where: status ? { status } : {},
      include: { ad: { select: { title: true, businessName: true, city: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async adminModerateComment(actorId: string, commentId: string, dto: ModerateCommentDto) {
    const updated = await this.prisma.adComment.update({
      where: { id: commentId },
      data: { status: dto.status },
    });
    const commentsCount = await this.prisma.adComment.count({ where: { adId: updated.adId, status: 'ACTIVE' } });
    await this.prisma.marketplaceAd.update({ where: { id: updated.adId }, data: { commentsCount } });
    await this.audit.log({ userId: actorId, action: 'UPDATE', entityType: 'AdComment', entityId: commentId, after: { status: dto.status } });
    return updated;
  }

  async adminGetAnalyticsCharts() {
    await this.ensureSeeded();
    const [cityPerf, revenueByAuction, recentBids, top5Ads, stateCount, usersCount, scheduledAuctions, refundsCompletedSum] = await Promise.all([
      this.prisma.marketplaceAd.groupBy({
        by: ['city', 'normalizedGeoKey'],
        _count: { id: true },
        _sum: { impressionsCount: true, clicksCount: true, whatsappClicksCount: true, callClicksCount: true, likesCount: true, commentsCount: true },
        orderBy: { _sum: { impressionsCount: 'desc' } },
        take: 15,
      }),
      this.prisma.adPaymentTransaction.groupBy({
        by: ['auctionId'],
        where: { status: 'SUCCESS' },
        _sum: { amount: true },
        _count: { id: true },
      }),
      this.prisma.adAuctionBid.findMany({
        orderBy: { serverTimestamp: 'desc' },
        take: 20,
        include: { ad: { select: { businessName: true, city: true, title: true } } },
      }),
      this.prisma.marketplaceAd.findMany({
        where: { currentRank: { lte: 5 }, lifecycleStatus: { in: ['AD_LIVE', 'IN_AUCTION', 'PAYMENT_VERIFIED', 'ADMIN_APPROVED'] } },
        orderBy: [{ normalizedGeoKey: 'asc' }, { currentRank: 'asc' }],
        take: 40,
      }),
      this.prisma.geoLocation.count({ where: { isActive: true, level: 'STATE' } }),
      this.prisma.user.count({ where: { status: 'ACTIVE' } }),
      this.prisma.adAuction.count({ where: { lifecycleStatus: 'SCHEDULED' } }),
      this.prisma.adRefundRequest.aggregate({ where: { status: 'COMPLETED' }, _sum: { amount: true } }),
    ]);

    const auctionsMap = new Map(
      (await this.prisma.adAuction.findMany({ select: { id: true, title: true, normalizedGeoKey: true } })).map((a) => [a.id, a]),
    );

    return {
      totals: {
        totalStates: stateCount,
        registeredUsers: usersCount,
        scheduledAuctions,
        refundedAmount: Number(refundsCompletedSum._sum.amount ?? 0),
      },
      cityEngagementChart: cityPerf.map((c) => ({
        city: c.city,
        normalizedGeoKey: c.normalizedGeoKey,
        adsCount: c._count.id,
        impressions: c._sum.impressionsCount ?? 0,
        clicks: c._sum.clicksCount ?? 0,
        whatsappClicks: c._sum.whatsappClicksCount ?? 0,
        callClicks: c._sum.callClicksCount ?? 0,
        likes: c._sum.likesCount ?? 0,
        comments: c._sum.commentsCount ?? 0,
      })),
      revenueChart: revenueByAuction.map((r) => ({
        auctionId: r.auctionId,
        auctionTitle: auctionsMap.get(r.auctionId)?.title ?? r.auctionId,
        revenue: Number(r._sum.amount ?? 0),
        paidCount: r._count.id,
      })),
      recentBidActivity: recentBids.map((b) => ({ ...b, amount: Number(b.amount) })),
      top5Monitor: top5Ads.map((a) => ({ ...a, highestBidAmount: a.highestBidAmount != null ? Number(a.highestBidAmount) : 0 })),
    };
  }
}
