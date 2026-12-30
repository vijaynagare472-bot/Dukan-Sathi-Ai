import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { Throttle } from '@nestjs/throttler';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';

export const ALLOWED_PAGE_SECTION_TYPES = [
  'hero',
  'text',
  'image',
  'video',
  'button',
  'banner',
  'card',
  'collection',
  'faq_item',
] as const;

export const ALLOWED_DESTINATIONS = [
  '/home',
  '/billing',
  '/new-bill',
  '/khata',
  '/products',
  '/customers',
  '/suppliers',
  '/sales',
  '/reports',
  '/cash',
  '/expenses',
  '/staff',
  '/purchases',
  '/profile',
  '/settings',
  '/app-lock',
  '/subscription',
  '/support',
] as const;

export const DISALLOWED_AD_SCREENS = [
  'upi_confirm',
  'pay_screens',
  'app_lock',
  'app_reset',
  'payment_confirmation',
] as const;

export const DEFAULT_FEATURES = [
  { featureId: 'billing', featureName: 'Billing & POS', category: 'CORE', iconName: 'receipt_long', sortOrder: 1, description: 'Fast item grid & checkout billing' },
  { featureId: 'khata', featureName: 'Udhar Khata', category: 'CORE', iconName: 'menu_book', sortOrder: 2, description: 'Customer credit/debit ledger' },
  { featureId: 'customers', featureName: 'Customer Management', category: 'CORE', iconName: 'people', sortOrder: 3, description: 'Customer profiles & balances' },
  { featureId: 'products', featureName: 'Product Catalog', category: 'INVENTORY', iconName: 'shopping_bag', sortOrder: 4, description: 'Product items, prices & photos' },
  { featureId: 'inventory', featureName: 'Inventory & Stock Alerts', category: 'INVENTORY', iconName: 'inventory_2', sortOrder: 5, description: 'Stock levels & low-stock alerts' },
  { featureId: 'gst', featureName: 'GST Tax & HSN', category: 'FINANCE', iconName: 'calculate', sortOrder: 6, description: 'GST-inclusive tax breakdowns & HSN' },
  { featureId: 'reports', featureName: 'Sales & Profit Reports', category: 'FINANCE', iconName: 'bar_chart', sortOrder: 7, description: 'Daily/monthly sales & expense analytics' },
  { featureId: 'cash_drawer', featureName: 'Cash Notes & Drawer', category: 'FINANCE', iconName: 'payments', sortOrder: 8, description: 'Indian currency denomination tracker' },
  { featureId: 'upi', featureName: 'UPI QR Collection', category: 'PAYMENTS', iconName: 'qr_code', sortOrder: 9, description: 'Verified UPI & QR payments' },
  { featureId: 'payments', featureName: 'Split & Due Payments', category: 'PAYMENTS', iconName: 'account_balance_wallet', sortOrder: 10, description: 'Multi-mode payment recording' },
  { featureId: 'invoice_share', featureName: 'Invoice Sharing', category: 'SHARING', iconName: 'share', sortOrder: 11, description: 'Share bills on WhatsApp & SMS' },
  { featureId: 'pdf_invoices', featureName: 'PDF Invoices', category: 'SHARING', iconName: 'picture_as_pdf', sortOrder: 12, description: 'A4/A5/80mm PDF invoice generation' },
  { featureId: 'whatsapp', featureName: 'WhatsApp Cloud Automation', category: 'MESSAGING', iconName: 'chat', sortOrder: 13, description: 'Automated WhatsApp bill & due reminders' },
  { featureId: 'voice_assistant', featureName: 'Voice Assistant', category: 'AI', iconName: 'mic', sortOrder: 14, description: 'Voice assistant controls (if enabled in build)' },
  { featureId: 'ai_assistant', featureName: 'AI Shop Insights', category: 'AI', iconName: 'auto_awesome', sortOrder: 15, description: 'AI summaries & assistant helpers' },
  { featureId: 'offline_mode', featureName: 'Offline-First SQLite Mode', category: 'PLATFORM', iconName: 'offline_bolt', sortOrder: 16, description: 'Uninterrupted billing when offline' },
  { featureId: 'cloud_sync', featureName: 'Cloud Sync Outbox', category: 'PLATFORM', iconName: 'cloud_sync', sortOrder: 17, description: 'Idempotent cloud push/pull sync' },
  { featureId: 'staff', featureName: 'Staff Management', category: 'OPERATIONS', iconName: 'badge', sortOrder: 18, description: 'Shop staff roles & attendance' },
  { featureId: 'subscription', featureName: 'Subscription & Plans', category: 'MONETIZATION', iconName: 'workspace_premium', sortOrder: 19, description: 'Merchant subscription plans & upgrades' },
  { featureId: 'referrals', featureName: 'Referral Rewards', category: 'GROWTH', iconName: 'card_giftcard', sortOrder: 20, description: 'Shopkeeper referral credits' },
  { featureId: 'ads_system', featureName: 'Sponsored Placements', category: 'GROWTH', iconName: 'campaign', sortOrder: 21, description: 'Safe in-app offers & promotions' },
  { featureId: 'notifications', featureName: 'Announcements & Alerts', category: 'MESSAGING', iconName: 'notifications', sortOrder: 22, description: 'In-app and push announcements' },
];

export const DEFAULT_SLIDER_CONFIG = {
  showHomeSlider: true,
  autoPlay: true,
  slideDurationMs: 4000,
  transitionAnimation: 'slide', // slide | fade | zoom
  aspectRatio: '8:3', // Derived from actual Home Slider (321.2dp wide / 120dp tall ≈ 2.67:1 = 8:3)
  recommendedWidthPx: 960, // Actual design/export pixel width at 3x (scales responsively on all Android screens)
  recommendedHeightPx: 360, // Actual design/export pixel height at 3x
  heightDp: 120,
  viewportFraction: 0.92,
  horizontalMarginDp: 5,
  borderRadiusDp: 22,
  defaultFitMode: 'CONTAIN', // CONTAIN = show complete banner without cropping; COVER = fill with controlled crop
  supportedFormats: ['JPG', 'JPEG', 'PNG', 'WEBP', 'GIF', 'MP4'],
  maxFileSizeMb: 5,
  maxGifDimension: '960x360',
  maxVideoSizeMb: 15,
  manualSwipe: true,
};

export const DEFAULT_ICON_SPEC = {
  recommendedSizePx: 128,
  aspectRatio: '1:1',
  supportedFormats: ['PNG', 'GIF', 'WEBP', 'JPG'],
  maxGifKb: 250,
  slotSizesDp: {
    QUICK_ACTION: 56,
    MORE_MODULE: 40,
    HEADER: 32,
    BOTTOM_NAV: 28,
  },
};

export const DEFAULT_DYNAMIC_ICONS = [
  // Bottom navigation tabs
  { iconKey: 'nav_home', label: 'Bottom Nav: Home', groupName: 'BOTTOM_NAV', defaultIconName: 'home', widthDp: 28, heightDp: 28 },
  { iconKey: 'nav_khata', label: 'Bottom Nav: Khata', groupName: 'BOTTOM_NAV', defaultIconName: 'menu_book', widthDp: 28, heightDp: 28 },
  { iconKey: 'nav_stock', label: 'Bottom Nav: Stock', groupName: 'BOTTOM_NAV', defaultIconName: 'inventory_2', widthDp: 28, heightDp: 28 },
  { iconKey: 'nav_more', label: 'Bottom Nav: More', groupName: 'BOTTOM_NAV', defaultIconName: 'grid_view', widthDp: 28, heightDp: 28 },
  // Home quick action tiles
  { iconKey: 'tile_new_bill', label: 'Home Tile: New Bill', groupName: 'QUICK_ACTION', defaultIconName: 'receipt_long', widthDp: 56, heightDp: 56 },
  { iconKey: 'tile_khata', label: 'Home Tile: Udhar Khata', groupName: 'QUICK_ACTION', defaultIconName: 'menu_book', widthDp: 56, heightDp: 56 },
  { iconKey: 'tile_expenses', label: 'Home Tile: Expenses', groupName: 'QUICK_ACTION', defaultIconName: 'payments', widthDp: 56, heightDp: 56 },
  { iconKey: 'tile_sales', label: 'Home Tile: Bill History', groupName: 'QUICK_ACTION', defaultIconName: 'history', widthDp: 56, heightDp: 56 },
  { iconKey: 'tile_staff', label: 'Home Tile: Staff', groupName: 'QUICK_ACTION', defaultIconName: 'badge', widthDp: 56, heightDp: 56 },
  { iconKey: 'tile_suppliers', label: 'Home Tile: Suppliers', groupName: 'QUICK_ACTION', defaultIconName: 'local_shipping', widthDp: 56, heightDp: 56 },
  { iconKey: 'tile_reports', label: 'Home Tile: Reports', groupName: 'QUICK_ACTION', defaultIconName: 'bar_chart', widthDp: 56, heightDp: 56 },
  { iconKey: 'tile_cash_drawer', label: 'Home Tile: Cash Notes', groupName: 'QUICK_ACTION', defaultIconName: 'payments_outlined', widthDp: 56, heightDp: 56 },
  { iconKey: 'tile_profile', label: 'Home Tile: My Profile', groupName: 'QUICK_ACTION', defaultIconName: 'person', widthDp: 56, heightDp: 56 },
  // Home header icon
  { iconKey: 'hdr_notifications', label: 'Home Header: Notifications', groupName: 'HEADER', defaultIconName: 'notifications_none', widthDp: 32, heightDp: 32 },
  // More & Settings module rows
  { iconKey: 'feat_bill_look', label: 'More: Bill Look & Logo', groupName: 'MORE_MODULE', defaultIconName: 'receipt_long', widthDp: 40, heightDp: 40 },
  { iconKey: 'feat_app_lock', label: 'More: App Lock PIN', groupName: 'MORE_MODULE', defaultIconName: 'lock', widthDp: 40, heightDp: 40 },
  { iconKey: 'feat_app_reset', label: 'More: App Reset', groupName: 'MORE_MODULE', defaultIconName: 'restart_alt', widthDp: 40, heightDp: 40 },
  { iconKey: 'feat_cash_drawer', label: 'More: Cash Notes & Drawer', groupName: 'MORE_MODULE', defaultIconName: 'payments_outlined', widthDp: 40, heightDp: 40 },
  { iconKey: 'feat_item_photos', label: 'More: Item Photos', groupName: 'MORE_MODULE', defaultIconName: 'add_a_photo', widthDp: 40, heightDp: 40 },
  { iconKey: 'feat_sales', label: 'More: Bill History', groupName: 'MORE_MODULE', defaultIconName: 'history', widthDp: 40, heightDp: 40 },
  { iconKey: 'feat_expenses', label: 'More: Expenses', groupName: 'MORE_MODULE', defaultIconName: 'payments', widthDp: 40, heightDp: 40 },
  { iconKey: 'feat_staff', label: 'More: Staff Management', groupName: 'MORE_MODULE', defaultIconName: 'badge', widthDp: 40, heightDp: 40 },
  { iconKey: 'feat_purchases', label: 'More: Suppliers & Purchases', groupName: 'MORE_MODULE', defaultIconName: 'local_shipping', widthDp: 40, heightDp: 40 },
  { iconKey: 'feat_reports', label: 'More: Profit & GST Reports', groupName: 'MORE_MODULE', defaultIconName: 'bar_chart', widthDp: 40, heightDp: 40 },
  { iconKey: 'feat_subscription', label: 'More: Subscription & Plans', groupName: 'MORE_MODULE', defaultIconName: 'workspace_premium', widthDp: 40, heightDp: 40 },
  { iconKey: 'feat_support', label: 'More: Support & Help', groupName: 'MORE_MODULE', defaultIconName: 'support_agent', widthDp: 40, heightDp: 40 },
  { iconKey: 'feat_notifications', label: 'More: Notifications Inbox', groupName: 'MORE_MODULE', defaultIconName: 'notifications', widthDp: 40, heightDp: 40 },
] as const;

export const DEFAULT_REMOTE_CONFIG = {
  globalKillSwitch: false,
  globalAnimatedIconsEnabled: true,
  sliderConfig: DEFAULT_SLIDER_CONFIG,
  killSwitchMessage: 'Maintenance in progress. Offline billing and khata continue working safely.',
  navigation: {
    bottomNav: [
      { key: 'home', labelEn: 'Home', labelHi: 'होम', labelMr: 'होम', icon: 'home', visible: true, order: 1 },
      { key: 'khata', labelEn: 'Khata', labelHi: 'खाता', labelMr: 'खाते', icon: 'menu_book', visible: true, order: 2 },
      { key: 'stock', labelEn: 'Stock', labelHi: 'स्टॉक', labelMr: 'स्टॉक', icon: 'inventory_2', visible: true, order: 3 },
      { key: 'more', labelEn: 'More', labelHi: 'और', labelMr: 'अधिक', icon: 'grid_view', visible: true, order: 4 },
    ],
    quickActionsOrder: ['new_bill', 'khata', 'expenses', 'sales', 'staff', 'suppliers', 'reports', 'cash_drawer', 'profile'],
    hiddenQuickActions: [] as string[],
  },
  screens: {
    home: {
      title: 'Dukan Sathi',
      subtitle: 'Smart Billing & Khata',
      announcement: '',
      cardRadius: 20,
      headerGradient: ['#0F766E', '#0B5A54'],
      showPromoBanner: true,
      animationDurationMs: 350,
    },
    billing: {
      title: 'New Bill',
      subtitle: 'Fast billing with automatic GST',
      ctaText: 'Save & Print Bill',
      emptyText: 'No products added yet',
      showPromoBanner: true,
    },
    khata: {
      title: 'Udhar Khata',
      subtitle: 'Customer credit & due balance',
      ctaText: 'Add customer',
      emptyText: 'No customers yet',
      showPromoBanner: true,
    },
    stock: {
      title: 'Stock & Products',
      subtitle: 'Manage inventory, rates & photos',
      ctaText: 'Add item',
      emptyText: 'No items in stock',
      showPromoBanner: true,
    },
    reports: {
      title: 'Reports & GST',
      subtitle: 'Profit, loss & GSTR-1 summary',
      ctaText: 'Export GSTR-1',
      showPromoBanner: true,
    },
    more: {
      title: 'More & Settings',
      subtitle: 'Security, sync, backup & help',
      showPromoBanner: true,
      showRemotePagesSection: true,
      showHelpCenterLink: true,
    },
  },
  localizationOverrides: {} as Record<string, Record<string, string>>,
};

export const DEFAULT_THEME_TOKENS = {
  primaryColor: '#0F766E',
  primaryDarkColor: '#0B5A54',
  secondaryColor: '#1D4ED8',
  accentColor: '#F59E0B',
  backgroundColor: '#FFFFFF',
  surfaceColor: '#FFFFFF',
  cardColor: '#FFFFFF',
  cardBorderColor: '#E5E7EB',
  textPrimaryColor: '#111827',
  textMutedColor: '#6B7280',
  successColor: '#1B9E5A',
  warningColor: '#E59A12',
  errorColor: '#D64545',
  fontFamily: 'Hind',
  cardRadius: 18,
  buttonRadius: 14,
  animationPreset: 'smooth',
  animationDurationMs: 300,
  gradientColors: ['#0F766E', '#14B8A6'],
  logoUrl: '',
  splashHeadline: 'Dukan Sathi',
  splashTagline: 'Smart Billing • Stock • Udhar Khata',
};

export class TelemetryDto {
  @IsEnum(['banner', 'ad', 'icon', 'notification'])
  kind: 'banner' | 'ad' | 'icon' | 'notification';

  @IsString()
  id: string;

  @IsEnum(['impression', 'unique_impression', 'click', 'conversion', 'dismiss', 'media_error'])
  event: 'impression' | 'unique_impression' | 'click' | 'conversion' | 'dismiss' | 'media_error';

  @IsOptional()
  @IsString()
  placementKey?: string;

  @IsOptional()
  @IsString()
  campaignId?: string;
}

@Injectable()
export class RemoteConfigService {
  private readonly bundleCache = new Map<string, { expiresAt: number; etag: string; payload: unknown }>();
  private seeded = false;
  private lastPromoteAt = 0;

  constructor(private readonly prisma: PrismaService) {}

  invalidateCache() {
    this.bundleCache.clear();
    this.lastPromoteAt = 0;
  }

  validateDestination(dest?: string | null) {
    if (!dest) return;
    const d = dest.trim();
    if (!d) return;
    if (d.startsWith('javascript:') || d.startsWith('data:')) {
      throw new BadRequestException('Unsafe destination URI rejected.');
    }
    const normalized = d.startsWith('/') ? d : `/${d}`;
    if (
      ALLOWED_DESTINATIONS.includes(normalized as never) ||
      d.startsWith('/page/') ||
      d.startsWith('/cms/') ||
      d.startsWith('https://')
    ) {
      return;
    }
    throw new BadRequestException(`Unsupported navigation destination: ${d}`);
  }

  validateSections(sections: unknown) {
    if (!Array.isArray(sections)) {
      throw new BadRequestException('Dynamic page sections must be an array.');
    }
    for (const s of sections) {
      if (!s || typeof s !== 'object') {
        throw new BadRequestException('Invalid section object.');
      }
      const type = String((s as Record<string, unknown>).type ?? '');
      if (!ALLOWED_PAGE_SECTION_TYPES.includes(type as never)) {
        throw new BadRequestException(`Disallowed remote component type: ${type}`);
      }
      const actionDest = (s as Record<string, unknown>).destination;
      if (typeof actionDest === 'string') {
        this.validateDestination(actionDest);
      }
    }
  }

  validateRemoteConfigJson(cfg: Record<string, unknown>) {
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
      throw new BadRequestException('configJson must be a JSON object.');
    }
    const rawStr = JSON.stringify(cfg);
    if (/<script|javascript:|eval\(/i.test(rawStr)) {
      throw new BadRequestException('Executable code is forbidden inside remote config JSON.');
    }
  }

  async ensureSeedDefaults() {
    if (this.seeded) return;
    const revCount = await this.prisma.remoteConfigRevision.count();
    if (revCount === 0) {
      await this.prisma.remoteConfigRevision.create({
        data: {
          version: 1,
          status: 'PUBLISHED',
          note: 'Initial production baseline',
          configJson: DEFAULT_REMOTE_CONFIG,
          publishedAt: new Date(),
        },
      });
    }

    const themeCount = await this.prisma.themePreset.count();
    if (themeCount === 0) {
      await this.prisma.themePreset.create({
        data: {
          name: 'Dukan Emerald (Default)',
          mode: 'LIGHT',
          status: 'PUBLISHED',
          tokensJson: DEFAULT_THEME_TOKENS,
          publishedAt: new Date(),
        },
      });
    }

    const flagCount = await this.prisma.featureFlag.count();
    if (flagCount === 0) {
      for (const f of DEFAULT_FEATURES) {
        await this.prisma.featureFlag.upsert({
          where: { featureId: f.featureId },
          update: {},
          create: { ...f, enabled: true, status: 'AVAILABLE' },
        });
      }
    }

    const planCount = await this.prisma.subscriptionPlanConfig.count();
    if (planCount === 0) {
      await this.prisma.subscriptionPlanConfig.createMany({
        data: [
          {
            code: 'FREE',
            name: 'Free Basic',
            description: 'Offline billing, khata & stock tracking',
            monthlyPrice: 0,
            yearlyPrice: 0,
            trialDays: 0,
            featuresJson: ['billing', 'khata', 'customers', 'products', 'inventory', 'cash_drawer', 'offline_mode'],
            limitsJson: { maxProducts: 500, maxStaff: 1, cloudSync: true },
          },
          {
            code: 'STARTER',
            name: 'Dukan Starter',
            description: 'Cloud backup, PDF sharing & GST invoices',
            monthlyPrice: 199,
            yearlyPrice: 1999,
            trialDays: 14,
            featuresJson: ['billing', 'khata', 'gst', 'reports', 'pdf_invoices', 'invoice_share', 'cloud_sync'],
            limitsJson: { maxProducts: 5000, maxStaff: 3, cloudSync: true },
          },
          {
            code: 'PRO',
            name: 'Dukan Pro',
            description: 'WhatsApp reminders, staff roles & multi-device sync',
            monthlyPrice: 499,
            yearlyPrice: 4999,
            trialDays: 14,
            featuresJson: ['ALL_CORE', 'whatsapp', 'staff', 'upi', 'reports'],
            limitsJson: { maxProducts: 50000, maxStaff: 15, cloudSync: true },
          },
        ],
      });
    }

    const iconCount = await this.prisma.dynamicIconConfig.count();
    if (iconCount < DEFAULT_DYNAMIC_ICONS.length) {
      for (const ic of DEFAULT_DYNAMIC_ICONS) {
        await this.prisma.dynamicIconConfig.upsert({
          where: { iconKey: ic.iconKey },
          update: {},
          create: {
            iconKey: ic.iconKey,
            label: ic.label,
            groupName: ic.groupName,
            defaultIconName: ic.defaultIconName,
            widthDp: ic.widthDp,
            heightDp: ic.heightDp,
          },
        });
      }
    }

    const cmsCount = await this.prisma.cmsArticle.count();
    if (cmsCount === 0) {
      await this.prisma.cmsArticle.createMany({
        data: [
          {
            slug: 'faq',
            category: 'FAQ',
            language: 'en',
            title: 'Frequently Asked Questions',
            bodyMarkdown: '## Offline Billing\nDukan Sathi works offline and syncs automatically once internet returns.\n\n## App Lock\nSet a 4-digit PIN in More > Security.',
            sortOrder: 1,
          },
          {
            slug: 'faq',
            category: 'FAQ',
            language: 'hi',
            title: 'अक्सर पूछे जाने वाले सवाल',
            bodyMarkdown: '## ऑफ़लाइन बिलिंग\nइंटरनेट न होने पर भी बिल और उधार खाता काम करता है और बाद में अपने-आप सिंक होता है।',
            sortOrder: 1,
          },
          {
            slug: 'privacy',
            category: 'LEGAL',
            language: 'en',
            title: 'Privacy Policy',
            bodyMarkdown: 'Your shopkeeper billing, customer khata, and stock records belong strictly to your shop and are isolated per business.',
            sortOrder: 2,
          },
        ],
      });
    }
    this.seeded = true;
  }

  /** Promotes due SCHEDULED items and expires past-end campaigns/banners/notifications cleanly (throttled every 30s unless invalidated). */
  async promoteScheduled(force = false) {
    const nowMs = Date.now();
    if (!force && nowMs - this.lastPromoteAt < 30_000) return;
    this.lastPromoteAt = nowMs;
    const now = new Date();
    let mutated = false;

    const dueRevs = await this.prisma.remoteConfigRevision.findMany({
      where: { status: 'SCHEDULED', scheduledFor: { lte: now } },
      orderBy: { scheduledFor: 'asc' },
    });
    for (const r of dueRevs) {
      mutated = true;
      await this.prisma.$transaction([
        this.prisma.remoteConfigRevision.updateMany({ where: { status: 'PUBLISHED' }, data: { status: 'ARCHIVED' } }),
        this.prisma.remoteConfigRevision.update({ where: { id: r.id }, data: { status: 'PUBLISHED', publishedAt: now } }),
      ]);
    }

    const dueThemes = await this.prisma.themePreset.findMany({
      where: { status: 'SCHEDULED', scheduledFor: { lte: now } },
      orderBy: { scheduledFor: 'asc' },
    });
    for (const t of dueThemes) {
      mutated = true;
      await this.prisma.$transaction([
        this.prisma.themePreset.updateMany({ where: { status: 'PUBLISHED' }, data: { status: 'ARCHIVED' } }),
        this.prisma.themePreset.update({ where: { id: t.id }, data: { status: 'PUBLISHED', publishedAt: now } }),
      ]);
    }

    const pgRes = await this.prisma.dynamicPage.updateMany({
      where: { status: 'SCHEDULED', scheduledFor: { lte: now } },
      data: { status: 'PUBLISHED', publishedAt: now },
    });
    if (pgRes.count > 0) mutated = true;

    const dueNotifs = await this.prisma.adminNotification.findMany({
      where: { status: 'SCHEDULED', scheduledFor: { lte: now }, channel: { in: ['IN_APP', 'ANNOUNCEMENT'] } },
      select: { id: true },
    });
    if (dueNotifs.length > 0) {
      mutated = true;
      const activeUsers = await this.prisma.user.count({ where: { status: 'ACTIVE' } });
      await this.prisma.adminNotification.updateMany({
        where: { id: { in: dueNotifs.map((n) => n.id) } },
        data: { status: 'PUBLISHED', publishedAt: now, sentCount: activeUsers },
      });
    }

    const adPromoted = await this.prisma.adCampaign.updateMany({
      where: { status: 'SCHEDULED', OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
      data: { status: 'ACTIVE' },
    });
    const adExpired = await this.prisma.adCampaign.updateMany({
      where: { status: 'ACTIVE', endsAt: { lt: now } },
      data: { status: 'ARCHIVED' },
    });
    const mktPromoted = await this.prisma.marketingCampaign.updateMany({
      where: { status: 'SCHEDULED', OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
      data: { status: 'ACTIVE' },
    });
    const mktExpired = await this.prisma.marketingCampaign.updateMany({
      where: { status: 'ACTIVE', endsAt: { lt: now } },
      data: { status: 'ARCHIVED' },
    });
    const banPromoted = await this.prisma.notificationBanner.updateMany({
      where: {
        status: 'SCHEDULED',
        OR: [{ scheduledFor: { lte: now } }, { scheduledFor: null, startsAt: { lte: now } }],
      },
      data: { status: 'PUBLISHED', isActive: true },
    });
    const banExpired = await this.prisma.notificationBanner.updateMany({
      where: { isActive: true, endsAt: { lt: now } },
      data: { isActive: false, status: 'ARCHIVED' },
    });
    if (
      adPromoted.count > 0 ||
      adExpired.count > 0 ||
      mktPromoted.count > 0 ||
      mktExpired.count > 0 ||
      banPromoted.count > 0 ||
      banExpired.count > 0
    ) {
      mutated = true;
    }

    if (mutated) {
      this.invalidateCache();
    }
  }

  async getPublicBundleWithMeta(params: { version?: string; lang?: string; plan?: string; role?: string; city?: string; category?: string }) {
    const lang = (params.lang || 'en').toLowerCase();
    const plan = (params.plan || 'FREE').toUpperCase();
    const role = (params.role || 'OWNER').toUpperCase();
    const city = (params.city || '').trim().toLowerCase();
    const category = (params.category || '').trim().toLowerCase();
    const cacheKey = `${lang}|${plan}|${role}|${city}|${category}`;

    // Check zero-cost in-memory TTL cache BEFORE touching PostgreSQL
    const hit = this.bundleCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return { payload: hit.payload, etag: hit.etag };
    }

    await this.ensureSeedDefaults();
    await this.promoteScheduled();
    const now = new Date();

    const [revision, theme, features, banners, placements, pages, versionCfg, notifications, plans, cms, dynamicIcons, campaigns] = await Promise.all([
      this.prisma.remoteConfigRevision.findFirst({ where: { status: 'PUBLISHED' }, orderBy: { version: 'desc' } }),
      this.prisma.themePreset.findFirst({ where: { status: 'PUBLISHED' }, orderBy: { publishedAt: 'desc' } }),
      this.prisma.featureFlag.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.notificationBanner.findMany({
        where: {
          isActive: true,
          status: { in: ['PUBLISHED', 'ACTIVE'] },
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
            { OR: [{ language: 'ALL' }, { language: lang }] },
          ],
        },
        orderBy: [{ displayOrder: 'asc' }, { priority: 'asc' }, { updatedAt: 'desc' }],
        take: 40,
      }),
      this.prisma.adPlacement.findMany({
        where: { enabled: true },
        orderBy: [{ displayOrder: 'asc' }, { slotKey: 'asc' }],
        include: { campaign: true },
      }),
      this.prisma.dynamicPage.findMany({
        where: {
          status: 'PUBLISHED',
          OR: [{ language: 'ALL' }, { language: lang }],
        },
        orderBy: { updatedAt: 'desc' },
        take: 30,
      }),
      this.prisma.appVersionConfig.findUnique({ where: { platform: 'ANDROID' } }),
      this.prisma.adminNotification.findMany({
        where: {
          status: 'PUBLISHED',
          OR: [
            { channel: { in: ['IN_APP', 'ANNOUNCEMENT'] } },
            { channel: 'PUSH', syncInApp: true },
          ],
          AND: [{ OR: [{ language: 'ALL' }, { language: lang }] }],
        },
        orderBy: { publishedAt: 'desc' },
        take: 20,
      }),
      this.prisma.subscriptionPlanConfig.findMany({ where: { isActive: true }, orderBy: { monthlyPrice: 'asc' } }),
      this.prisma.cmsArticle.findMany({
        where: { isPublished: true, language: lang },
        orderBy: { sortOrder: 'asc' },
      }),
      this.prisma.dynamicIconConfig.findMany({
        where: { isActive: true },
        orderBy: [{ groupName: 'asc' }, { iconKey: 'asc' }],
      }),
      this.prisma.marketingCampaign.findMany({
        where: {
          status: 'ACTIVE',
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
          ],
        },
        orderBy: { updatedAt: 'desc' },
        take: 20,
      }),
    ]);

    const activeCampaignIds = new Set(campaigns.map((c) => c.id));
    const pausedOrExpiredCampaignIds = new Set(
      (await this.prisma.marketingCampaign.findMany({ where: { status: { not: 'ACTIVE' } }, select: { id: true } })).map((x) => x.id),
    );
    const activeBanners = banners.filter((b) => !b.campaignId || (activeCampaignIds.has(b.campaignId) && !pausedOrExpiredCampaignIds.has(b.campaignId)));

    const activePlacements = placements
      .filter((p) => !DISALLOWED_AD_SCREENS.includes(p.screenKey as never))
      .filter((p) => {
        if (p.startsAt && p.startsAt > now) return false;
        if (p.endsAt && p.endsAt < now) return false;
        const c = p.campaign;
        if (!c || c.status !== 'ACTIVE') return false;
        if (c.campaignId && pausedOrExpiredCampaignIds.has(c.campaignId)) return false;
        if (c.maxTotalImpressions != null && c.impressions >= c.maxTotalImpressions) return false;
        if (p.maxImpressions != null && c.impressions >= p.maxImpressions) return false;
        if (c.startsAt && c.startsAt > now) return false;
        if (c.endsAt && c.endsAt < now) return false;
        if (params.plan && Array.isArray(c.targetPlansJson) && c.targetPlansJson.length > 0) {
          if (!(c.targetPlansJson as string[]).map((x) => x.toUpperCase()).includes(plan)) return false;
        }
        if (city && Array.isArray(c.targetCitiesJson) && c.targetCitiesJson.length > 0) {
          if (!(c.targetCitiesJson as string[]).map((x) => x.trim().toLowerCase()).includes(city)) return false;
        }
        if (category && Array.isArray(c.targetCategoriesJson) && c.targetCategoriesJson.length > 0) {
          if (!(c.targetCategoriesJson as string[]).map((x) => x.trim().toLowerCase()).includes(category)) return false;
        }
        return true;
      })
      .map((p) => ({
        slotKey: p.slotKey,
        screenKey: p.screenKey,
        position: p.position,
        displayOrder: p.displayOrder,
        widthDp: p.widthDp,
        heightDp: p.heightDp,
        frequencySeconds: p.frequencySeconds,
        maxImpressions: p.maxImpressions,
        backgroundHex: p.backgroundHex,
        borderHex: p.borderHex,
        borderRadius: p.borderRadius,
        campaign: p.campaign,
      }));

    const filteredNotifications = notifications
      .filter((n) => {
        const seg = (n.targetSegmentJson ?? {}) as Record<string, unknown>;
        const targetPlan = String(seg.plan ?? 'ALL').toUpperCase();
        const targetRole = String(seg.role ?? 'ALL').toUpperCase();
        const expiresAt = seg.expiresAt ? new Date(String(seg.expiresAt)) : null;
        if (expiresAt && !Number.isNaN(expiresAt.getTime()) && expiresAt < now) return false;
        if (targetPlan !== 'ALL' && targetPlan !== plan) return false;
        if (targetRole !== 'ALL' && targetRole !== role) return false;
        return true;
      })
      .map((n) => {
        const trMap = n.translationsJson as Record<string, { title?: string; body?: string } | undefined> | null;
        const loc = trMap?.[lang];
        return loc
          ? { ...n, title: loc.title?.trim() || n.title, body: loc.body?.trim() || n.body }
          : n;
      });

    const rawCfg = (revision?.configJson as Record<string, unknown> | undefined) ?? DEFAULT_REMOTE_CONFIG;
    const sliderConfig = {
      ...DEFAULT_SLIDER_CONFIG,
      ...((rawCfg.sliderConfig as Record<string, unknown> | undefined) ?? {}),
    };
    const globalAnimatedIconsEnabled = rawCfg.globalAnimatedIconsEnabled !== false;

    const bundle = {
      version: revision?.version ?? 1,
      publishedAt: revision?.publishedAt ?? new Date().toISOString(),
      config: rawCfg,
      sliderConfig,
      globalAnimatedIconsEnabled,
      dynamicIcons,
      campaigns,
      theme: theme
        ? { id: theme.id, name: theme.name, mode: theme.mode, tokens: theme.tokensJson }
        : { id: 'default', name: 'Default', mode: 'LIGHT', tokens: DEFAULT_THEME_TOKENS },
      features,
      banners: activeBanners,
      adPlacements: activePlacements,
      pages,
      appVersion: versionCfg,
      notifications: filteredNotifications,
      plans,
      cms,
    };
    const etag = `"${crypto.createHash('sha1').update(JSON.stringify(bundle)).digest('hex')}"`;
    this.bundleCache.set(cacheKey, { expiresAt: Date.now() + 30_000, etag, payload: bundle });
    return { payload: bundle, etag };
  }

  async getPublicBundle(params: { version?: string; lang?: string; plan?: string; role?: string; city?: string; category?: string }) {
    const res = await this.getPublicBundleWithMeta(params);
    return res.payload;
  }

  async getNotifications(params: { lang?: string; plan?: string; role?: string }) {
    const bundle = (await this.getPublicBundle(params)) as { notifications: unknown[] };
    return bundle.notifications;
  }

  async evaluateAdSlot(params: { screen: string; lang?: string; plan?: string; city?: string; category?: string }) {
    const cleanScreen = (params.screen || '').trim().toLowerCase();
    if (DISALLOWED_AD_SCREENS.includes(cleanScreen as never)) {
      return { screenKey: cleanScreen, blocked: true, placements: [] };
    }
    const bundle = (await this.getPublicBundle(params)) as { adPlacements: Array<{ screenKey: string }> };
    return {
      screenKey: cleanScreen,
      blocked: false,
      placements: bundle.adPlacements.filter((p) => p.screenKey.toLowerCase() === cleanScreen),
    };
  }

  async getPageBySlug(slug: string) {
    await this.promoteScheduled();
    const page = await this.prisma.dynamicPage.findUnique({ where: { slug } });
    if (!page || page.status !== 'PUBLISHED') throw new NotFoundException('Page not found');
    return page;
  }

  async getCmsArticle(slug: string, lang = 'en') {
    const cleanLang = lang.toLowerCase();
    const exact = await this.prisma.cmsArticle.findUnique({
      where: { slug_language: { slug, language: cleanLang } },
    });
    if (exact && exact.isPublished) return exact;
    const fallback = await this.prisma.cmsArticle.findUnique({
      where: { slug_language: { slug, language: 'en' } },
    });
    if (!fallback || !fallback.isPublished) throw new NotFoundException('Article not found');
    return fallback;
  }

  async recordTelemetry(dto: TelemetryDto) {
    const dayKey = new Date().toISOString().slice(0, 10);
    const placementKey = (dto.placementKey || 'ALL').trim() || 'ALL';
    const campaignId = (dto.campaignId || '').trim();

    if (dto.kind === 'banner') {
      const data =
        dto.event === 'click'
          ? { clicks: { increment: 1 } }
          : dto.event === 'media_error'
            ? { mediaErrors: { increment: 1 } }
            : dto.event === 'impression' || dto.event === 'unique_impression'
              ? { impressions: { increment: 1 } }
              : {};
      if (Object.keys(data).length > 0) {
        await this.prisma.notificationBanner.updateMany({ where: { id: dto.id }, data });
      }
    } else if (dto.kind === 'ad') {
      const data =
        dto.event === 'conversion'
          ? { conversions: { increment: 1 } }
          : dto.event === 'click'
            ? { clicks: { increment: 1 } }
            : dto.event === 'dismiss'
              ? { dismissals: { increment: 1 } }
              : dto.event === 'media_error'
                ? { mediaErrors: { increment: 1 } }
                : { impressions: { increment: 1 } };
      await this.prisma.adCampaign.updateMany({ where: { id: dto.id }, data });
    } else if (dto.kind === 'notification' && dto.event === 'click') {
      await this.prisma.adminNotification.updateMany({
        where: { id: dto.id },
        data: { clickCount: { increment: 1 } },
      });
    }

    const inc = {
      impressions: dto.event === 'impression' || dto.event === 'unique_impression' ? 1 : 0,
      uniqueApprox: dto.event === 'unique_impression' ? 1 : 0,
      clicks: dto.event === 'click' ? 1 : 0,
      conversions: dto.event === 'conversion' ? 1 : 0,
      dismissals: dto.event === 'dismiss' ? 1 : 0,
      mediaErrors: dto.event === 'media_error' ? 1 : 0,
    };

    await this.prisma.remoteMediaDailyStat.upsert({
      where: {
        dayKey_kind_targetId_placementKey: {
          dayKey,
          kind: dto.kind,
          targetId: dto.id,
          placementKey,
        },
      },
      update: {
        impressions: { increment: inc.impressions },
        uniqueApprox: { increment: inc.uniqueApprox },
        clicks: { increment: inc.clicks },
        conversions: { increment: inc.conversions },
        dismissals: { increment: inc.dismissals },
        mediaErrors: { increment: inc.mediaErrors },
        ...(campaignId ? { campaignId } : {}),
      },
      create: {
        dayKey,
        kind: dto.kind,
        targetId: dto.id,
        placementKey,
        campaignId,
        ...inc,
      },
    });
    return { recorded: true };
  }
}

@Controller('remote-config')
export class RemoteConfigController {
  constructor(private readonly rc: RemoteConfigService) {}

  @Get('bundle')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async bundle(
    @Headers('if-none-match') ifNoneMatch?: string,
    @Res({ passthrough: true }) res?: { setHeader: (k: string, v: string) => void; status: (code: number) => void },
    @Query('version') version?: string,
    @Query('lang') lang?: string,
    @Query('plan') plan?: string,
    @Query('role') role?: string,
    @Query('city') city?: string,
    @Query('category') category?: string,
  ) {
    const { payload, etag } = await this.rc.getPublicBundleWithMeta({ version, lang, plan, role, city, category });
    res?.setHeader('ETag', etag);
    res?.setHeader('Cache-Control', 'public, max-age=15');
    if (ifNoneMatch && ifNoneMatch.replace(/W\//, '') === etag) {
      res?.status(304);
      return;
    }
    return payload;
  }

  @Get('notifications')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  notifications(
    @Query('lang') lang?: string,
    @Query('plan') plan?: string,
    @Query('role') role?: string,
  ) {
    return this.rc.getNotifications({ lang, plan, role });
  }

  @Get('ads/evaluate')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  evaluateAds(
    @Query('screen') screen: string,
    @Query('lang') lang?: string,
    @Query('plan') plan?: string,
    @Query('city') city?: string,
    @Query('category') category?: string,
  ) {
    return this.rc.evaluateAdSlot({ screen, lang, plan, city, category });
  }

  @Get('pages/:slug')
  page(@Param('slug') slug: string) {
    return this.rc.getPageBySlug(slug);
  }

  @Get('cms/:slug')
  cms(@Param('slug') slug: string, @Query('lang') lang?: string) {
    return this.rc.getCmsArticle(slug, lang ?? 'en');
  }

  @Post('telemetry')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  telemetry(@Body() dto: TelemetryDto) {
    return this.rc.recordTelemetry(dto);
  }
}

@Module({
  controllers: [RemoteConfigController],
  providers: [RemoteConfigService],
  exports: [RemoteConfigService],
})
export class RemoteConfigModule {}
