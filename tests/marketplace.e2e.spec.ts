import { INestApplication, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as crypto from 'crypto';
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import request from 'supertest';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/main';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { GoogleTokenVerifier, VerifiedGoogleProfile } from '../src/auth/google.service';
import { FirebaseTokenVerifier, VerifiedFirebaseProfile } from '../src/auth/firebase.service';
import { S3Signer } from '../src/media/media.module';
import { FcmDispatchPayload, FcmPersonalMessage, FcmSendItem, FcmSender } from '../src/notifications/notifications.module';
import { RazorpayOrder, RazorpayService } from '../src/subscriptions/razorpay.service';

function loadDotEnvIfNeeded() {
  if (process.env.DATABASE_URL) return;
  const envPath = path.resolve(__dirname, '../.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq > 0 && !process.env[t.slice(0, eq).trim()]) {
      process.env[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
    }
  }
}

class MockGoogleVerifier extends GoogleTokenVerifier {
  async verify(): Promise<VerifiedGoogleProfile> {
    throw new UnauthorizedException('Not used');
  }
}

class MockFirebaseVerifier extends FirebaseTokenVerifier {
  async verifyIdToken(): Promise<VerifiedFirebaseProfile> {
    throw new UnauthorizedException('Not used');
  }
}

class MockS3Signer extends S3Signer {
  objects = new Map<string, Buffer>();
  async getUploadUrl(bucket: string, key: string) {
    return `https://${bucket}.s3.ap-southeast-2.amazonaws.com/${key}?upload=1`;
  }
  async getDownloadUrl(bucket: string, key: string) {
    return `https://${bucket}.s3.ap-southeast-2.amazonaws.com/${key}?download=1`;
  }
  async deleteObject(bucket: string, key: string) {
    this.objects.delete(`${bucket}/${key}`);
  }
  async putObjectBytes(bucket: string, key: string, body: Buffer) {
    this.objects.set(`${bucket}/${key}`, Buffer.from(body));
  }
  async getObjectBytes(bucket: string, key: string): Promise<Buffer> {
    return this.objects.get(`${bucket}/${key}`) ?? Buffer.from([1, 2, 3, 4]);
  }
}

class MockFcmSender extends FcmSender {
  sentPayloads: FcmPersonalMessage[] = [];
  isReady(): boolean {
    return true;
  }
  async sendMulticast(tokens: string[], payload: FcmDispatchPayload): Promise<FcmSendItem[]> {
    return tokens.map((token, idx) => {
      this.sentPayloads.push({ ...payload, token });
      return { token, success: true, messageId: `mock-msg-${idx}-${Date.now()}` };
    });
  }
  override async sendPersonalizedBatch(messages: FcmPersonalMessage[]): Promise<FcmSendItem[]> {
    return messages.map((msg, idx) => {
      this.sentPayloads.push(msg);
      return { token: msg.token, success: true, messageId: `mock-msg-${idx}-${Date.now()}` };
    });
  }
}

class MockRazorpayService extends RazorpayService {
  private readonly testKeyId = 'rzp_test_marketplace_123';
  private readonly testKeySecret = 'test_rzp_key_secret_marketplace_987';
  private readonly testWebhookSecret = 'test_rzp_wh_secret_123456';
  refundCalls = 0;

  override get enabled(): boolean {
    return true;
  }
  override get publicKeyId(): string | undefined {
    return this.testKeyId;
  }
  override async createOrder(amountInRupees: number, receipt: string): Promise<RazorpayOrder> {
    return {
      id: `order_mock_${receipt.replace(/[^A-Za-z0-9]/g, '').slice(-14)}`,
      amount: Math.round(amountInRupees * 100),
      currency: 'INR',
      status: 'created',
    };
  }
  signPayment(orderId: string, paymentId: string): string {
    return crypto.createHmac('sha256', this.testKeySecret).update(`${orderId}|${paymentId}`).digest('hex');
  }
  override verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean {
    const expected = this.signPayment(orderId, paymentId);
    try {
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
    } catch {
      return false;
    }
  }
  override verifyWebhookSignature(rawBody: Buffer | string, signature: string | undefined): boolean {
    if (!signature) return false;
    const expected = crypto.createHmac('sha256', this.testWebhookSecret).update(rawBody).digest('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
    } catch {
      return false;
    }
  }
  override async refundPayment(paymentId: string): Promise<{ id: string; status: string }> {
    this.refundCalls++;
    return { id: `rfnd_mock_${paymentId.slice(-10)}_${this.refundCalls}`, status: 'processed' };
  }
}

describe('City-Wise Ad Auction Marketplace E2E (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const mockFcm = new MockFcmSender();
  const mockS3 = new MockS3Signer();
  const mockRazorpay = new MockRazorpayService({ get: () => undefined } as unknown as ConfigService);
  const webhookSecret = 'test_rzp_wh_secret_123456';

  let superAdminToken = '';
  let auctionManagerToken = '';
  let paymentManagerToken = '';
  let advertisers: Array<{ token: string; userId: string; businessId: string; name: string }> = [];

  beforeAll(async () => {
    loadDotEnvIfNeeded();
    const baseUrl = process.env.DATABASE_URL ?? 'postgresql://dukan:dukan_dev_password@localhost:5432/dukan_sathi?schema=public';
    const urlObj = new URL(baseUrl);
    urlObj.pathname = '/dukan_sathi_test';
    const testDbUrl = urlObj.toString();

    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = testDbUrl;
    process.env.JWT_SECRET = 'test-only-super-strong-jwt-secret-key-minimum-32-chars';
    process.env.S3_BUCKET = 'dukan-sathi-test-bucket';
    process.env.RAZORPAY_WEBHOOK_SECRET = webhookSecret;

    try {
      execSync(`npx prisma db execute --url "${testDbUrl}" --stdin`, {
        input: `DROP SCHEMA IF EXISTS public CASCADE;\nCREATE SCHEMA public;`,
        stdio: 'pipe',
      });
    } catch {
      // ignore
    }
    execSync('npx prisma migrate deploy', {
      env: { ...process.env, DATABASE_URL: testDbUrl },
      stdio: 'pipe',
    });

    const modRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(GoogleTokenVerifier)
      .useValue(new MockGoogleVerifier())
      .overrideProvider(FirebaseTokenVerifier)
      .useValue(new MockFirebaseVerifier())
      .overrideProvider(S3Signer)
      .useValue(mockS3)
      .overrideProvider(FcmSender)
      .useValue(mockFcm)
      .overrideProvider(RazorpayService)
      .useValue(mockRazorpay)
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = modRef.createNestApplication({ rawBody: true });
    configureApp(app, app.get(ConfigService));
    await app.init();
    prisma = app.get(PrismaService);
    const jwtSvc = app.get(JwtService);

    // Register Super Admin + Role-based admins + 54 shop advertisers
    const adminReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: 'Super Owner', email: 'superadmin.mkt@dukansathi.in', password: 'StrongPassword#123' })
      .expect(201);
    await prisma.user.update({ where: { id: adminReg.body.id }, data: { isSuperAdmin: true } });
    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'superadmin.mkt@dukansathi.in', password: 'StrongPassword#123' })
      .expect(201);
    superAdminToken = adminLogin.body.accessToken;

    const amReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: 'Auction Mgr', email: 'auction.mgr@dukansathi.in', password: 'StrongPassword#123' })
      .expect(201);
    const amLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'auction.mgr@dukansathi.in', password: 'StrongPassword#123' })
      .expect(201);
    auctionManagerToken = amLogin.body.accessToken;

    const pmReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ displayName: 'Payment Mgr', email: 'payment.mgr@dukansathi.in', password: 'StrongPassword#123' })
      .expect(201);
    const pmLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'payment.mgr@dukansathi.in', password: 'StrongPassword#123' })
      .expect(201);
    paymentManagerToken = pmLogin.body.accessToken;

    // Seed RBAC definitions + assign granular roles
    const rolesRes = await request(app.getHttpServer())
      .get('/api/v1/admin/rbac')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);
    const amRole = (rolesRes.body.roles as Array<{ id: string; code: string }>).find((r) => r.code === 'AUCTION_MANAGER');
    const pmRole = (rolesRes.body.roles as Array<{ id: string; code: string }>).find((r) => r.code === 'PAYMENT_MANAGER');
    expect(amRole).toBeDefined();
    expect(pmRole).toBeDefined();

    await request(app.getHttpServer())
      .post('/api/v1/admin/rbac/assign')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ userId: amReg.body.id, roleId: amRole!.id })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/admin/rbac/assign')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ userId: pmReg.body.id, roleId: pmRole!.id })
      .expect(201);

    // Create 54 advertisers (54 businesses + FCM push tokens so notifications dispatch cleanly)
    for (let i = 1; i <= 54; i++) {
      const user = await prisma.user.create({
        data: {
          displayName: `Shop Owner ${i}`,
          email: `adv${i}@dukansathi.in`,
          status: 'ACTIVE',
        },
      });
      const biz = await prisma.business.create({
        data: {
          name: `Sangamner Mart ${i}`,
          ownerUserId: user.id,
          businessType: 'grocery_kirana',
          city: i <= 53 ? 'Sangamner' : 'Pune',
          pinCode: i <= 53 ? '422605' : '411001',
        },
      });
      await prisma.businessMember.create({
        data: { businessId: biz.id, userId: user.id, role: 'OWNER', isActive: true },
      });
      const token = jwtSvc.sign({ sub: user.id, businessId: biz.id, role: 'OWNER' });
      await request(app.getHttpServer())
        .post('/api/v1/notifications/devices/register')
        .set('Authorization', `Bearer ${token}`)
        .send({ token: `fcm-token-adv-${i}-device`, platform: 'ANDROID', language: i % 3 === 0 ? 'mr' : i % 2 === 0 ? 'hi' : 'en' })
        .expect(201);
      advertisers.push({
        token,
        userId: user.id,
        businessId: biz.id,
        name: `Sangamner Mart ${i}`,
      });
    }
  }, 120000);

  afterAll(async () => {
    await app?.close();
  });

  let sangamnerGeoId = '';
  let puneGeoId = '';
  let auctionId = '';
  const adIds: string[] = [];

  it('1. Geo normalization, India city seeding & village gating', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/ad-marketplace/public/geo/search?q=sangamner')
      .expect(200);
    const sangamner = (res.body.locations as Array<{ id: string; city: string; normalizedKey: string }>).find(
      (l) => l.city.toLowerCase() === 'sangamner',
    );
    expect(sangamner).toBeDefined();
    sangamnerGeoId = sangamner!.id;

    // Resolve with varied casing & spacing normalizes identically
    const r1 = await request(app.getHttpServer())
      .post('/api/v1/ad-marketplace/public/geo/resolve')
      .send({ city: '  SANGAMNER  ', state: 'maharashtra', district: 'Ahilyanagar' })
      .expect(201);
    expect(r1.body.id).toBe(sangamnerGeoId);

    const puneRes = await request(app.getHttpServer())
      .get('/api/v1/ad-marketplace/public/geo/search?q=Pune')
      .expect(200);
    puneGeoId = puneRes.body.locations[0].id;
    expect(puneGeoId).toBeDefined();

    // Admin Notifications Center seeds all 17 notification events
    const notifRes = await request(app.getHttpServer())
      .get('/api/v1/admin/marketplace/notifications')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);
    expect(notifRes.body.rules.length).toBeGreaterThanOrEqual(17);
  });

  it('2. Enforces granular RBAC between AUCTION_MANAGER and PAYMENT_MANAGER', async () => {
    // AUCTION_MANAGER can create auction
    const createdAuc = await request(app.getHttpServer())
      .post('/api/v1/admin/marketplace/auctions')
      .set('Authorization', `Bearer ${auctionManagerToken}`)
      .send({
        title: 'Sangamner Diwali Mega Showcase',
        geoLocationId: sangamnerGeoId,
        slotCapacity: 50,
        startingBid: 500,
        minBidIncrement: 50,
        startsAt: new Date(Date.now() - 60_000).toISOString(),
        endsAt: new Date(Date.now() + 3600_000).toISOString(),
        lifecycleStatus: 'BIDDING_LIVE',
      })
      .expect(201);
    auctionId = createdAuc.body.id;
    expect(createdAuc.body.slotCapacity).toBe(50);

    // AUCTION_MANAGER cannot modify payment gateway config (requires ad_payments:write)
    await request(app.getHttpServer())
      .patch('/api/v1/admin/marketplace/payments/gateway')
      .set('Authorization', `Bearer ${auctionManagerToken}`)
      .send({ mode: 'RAZORPAY_ONLY' })
      .expect(403);

    // PAYMENT_MANAGER can configure gateway
    await request(app.getHttpServer())
      .patch('/api/v1/admin/marketplace/payments/gateway')
      .set('Authorization', `Bearer ${paymentManagerToken}`)
      .send({ mode: 'BOTH', razorpayEnabled: true, upiEnabled: true, upiId: 'dukansathi@icici', upiPayeeName: 'Dukan Sathi Official' })
      .expect(200);
  });

  it('3. Supports 52 advertisers, atomic concurrent bidding, deterministic tie-breaking, Top 50 cutoff & stale-bid 409', async () => {
    // Create 52 ads for Sangamner advertisers (advertisers[0..51])
    for (let i = 0; i < 52; i++) {
      const adv = advertisers[i];
      const adRes = await request(app.getHttpServer())
        .post('/api/v1/ad-marketplace/ads')
        .set('Authorization', `Bearer ${adv.token}`)
        .send({
          auctionId,
          geoLocationId: sangamnerGeoId,
          state: 'Maharashtra',
          district: 'Ahilyanagar',
          city: 'Sangamner',
          pinCode: '422605',
          businessName: adv.name,
          businessCategory: 'Kirana & Grocery',
          businessDescription: `Premium shop #${i + 1} in Sangamner`,
          ownerName: `Owner ${i + 1}`,
          businessAddress: 'Main Bazar Road, Sangamner',
          coverImageUrl: 'https://cdn.example.com/ad.jpg',
          mobile: `98220000${String(i + 10).slice(-2)}`,
          whatsappNumber: `98220000${String(i + 10).slice(-2)}`,
          title: `Mega Sale #${i + 1}`,
          offerHeadline: `Flat ${10 + (i % 40)}% Off`,
          offerDescription: 'Best grocery deals in Sangamner today',
          originalPrice: 1000,
          offerPrice: 750,
          discountPercent: 25,
        })
        .expect(201);
      adIds.push(adRes.body.id);
    }

    // Wrong city targeting against Sangamner auction is blocked
    await request(app.getHttpServer())
      .post('/api/v1/ad-marketplace/ads')
      .set('Authorization', `Bearer ${advertisers[53].token}`)
      .send({
        auctionId,
        geoLocationId: puneGeoId,
        state: 'Maharashtra',
        district: 'Pune',
        city: 'Pune',
        pinCode: '411001',
        businessName: 'Pune Shop',
        businessCategory: 'Kirana & Grocery',
        businessDescription: 'Pune store',
        ownerName: 'Pune Owner',
        businessAddress: 'MG Road',
        coverImageUrl: 'https://cdn.example.com/pune.jpg',
        mobile: '9822009999',
        whatsappNumber: '9822009999',
        title: 'Pune Offer',
        offerHeadline: '20% Off',
        offerDescription: 'Desc',
      })
      .expect(400);

    // Concurrent batch bidding for first 20 advertisers
    const batchPromises: Array<Promise<request.Response>> = [];
    for (let i = 0; i < 20; i++) {
      const bidAmt = 600 + i * 50;
      batchPromises.push(
        request(app.getHttpServer())
          .post(`/api/v1/ad-marketplace/auctions/${auctionId}/bids`)
          .set('Authorization', `Bearer ${advertisers[i].token}`)
          .send({ adId: adIds[i], amount: bidAmt, clientRequestId: `req-batch-${i}` }),
      );
    }
    const batchResults = await Promise.all(batchPromises);
    for (const r of batchResults) expect(r.status).toBe(201);

    // Deterministic tie-breaking check: adv 48 and adv 49 bid identical ₹560 sequentially; earlier timestamp (48) ranks ahead of later (49)
    await request(app.getHttpServer())
      .post(`/api/v1/ad-marketplace/auctions/${auctionId}/bids`)
      .set('Authorization', `Bearer ${advertisers[48].token}`)
      .send({ adId: adIds[48], amount: 560 })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/ad-marketplace/auctions/${auctionId}/bids`)
      .set('Authorization', `Bearer ${advertisers[49].token}`)
      .send({ adId: adIds[49], amount: 560 })
      .expect(201);

    // Remaining advertisers bid 500..550 (advertiser 50 & 51 bid exact lowest ₹500 AFTER others, dropping OUT_OF_TOP_50)
    for (let i = 20; i < 52; i++) {
      if (i === 48 || i === 49) continue;
      const bidAmt = i < 50 ? 550 : 500;
      await request(app.getHttpServer())
        .post(`/api/v1/ad-marketplace/auctions/${auctionId}/bids`)
        .set('Authorization', `Bearer ${advertisers[i].token}`)
        .send({ adId: adIds[i], amount: bidAmt })
        .expect(201);
    }

    // Stale bid check: Rank 1 is currently advertiser 19 at ₹1550. Passing expectedHighestBid: 1000 with amount: 1200 must return 409!
    const staleRes = await request(app.getHttpServer())
      .post(`/api/v1/ad-marketplace/auctions/${auctionId}/bids`)
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .send({ adId: adIds[0], amount: 1200, expectedHighestBid: 1000 })
      .expect(409);
    expect(staleRes.body.latestHighestBid).toBe(1550);

    // Advertiser 0 raises bid above ₹1550 to ₹2000 -> becomes Rank 1, outbids Advertiser 19 cleanly!
    const raiseRes = await request(app.getHttpServer())
      .post(`/api/v1/ad-marketplace/auctions/${auctionId}/bids`)
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .send({ adId: adIds[0], amount: 2000, expectedHighestBid: 1550 })
      .expect(201);
    expect(raiseRes.body.rank).toBe(1);

    // Check Top 50 cutoff & unique sequential ranks 1..52
    const liveRes = await request(app.getHttpServer())
      .get(`/api/v1/ad-marketplace/auctions/${auctionId}`)
      .set('Authorization', `Bearer ${advertisers[50].token}`)
      .expect(200);
    const inTop50 = (liveRes.body.leaderboard as Array<{ id: string; lifecycleStatus: string; currentRank: number; highestBidAmount: number }>).filter(
      (x) => x.lifecycleStatus === 'IN_AUCTION',
    );
    expect(inTop50.length).toBe(50);
    expect(liveRes.body.leaderboard[0].id).toBe(adIds[0]);
    expect(liveRes.body.leaderboard[0].highestBidAmount).toBe(2000);
    expect(liveRes.body.totalParticipants).toBe(52);
    expect(liveRes.body.myAds[0].lifecycleStatus).toBe('OUT_OF_TOP_50');

    const row48 = (liveRes.body.leaderboard as Array<{ id: string; currentRank: number }>).find((x) => x.id === adIds[48]);
    const row49 = (liveRes.body.leaderboard as Array<{ id: string; currentRank: number }>).find((x) => x.id === adIds[49]);
    expect(row48).toBeDefined();
    expect(row49).toBeDefined();
    expect(row48!.currentRank).toBeLessThan(row49!.currentRank);

    // Notifications dispatched for outbid / top-50 / top-5 events
    expect(mockFcm.sentPayloads.length).toBeGreaterThan(10);
  }, 60000);

  it('4. Auction closure locks bidding, Admin expands slots 50->60, Razorpay + UPI payments, City Top 5 Carousel isolation, Duplicate Conflict & Idempotent Refund', async () => {
    // Public carousel BEFORE approval must return 0 unapproved ads
    const preCarousel = await request(app.getHttpServer())
      .get('/api/v1/ad-marketplace/public/carousel?city=Sangamner')
      .expect(200);
    expect(preCarousel.body.winners.length).toBe(0);

    // Advertiser submits slot request + Admin approves adding +5 slots safely (50 -> 55)
    const slotReq = await request(app.getHttpServer())
      .post('/api/v1/ad-marketplace/slot-requests')
      .set('Authorization', `Bearer ${advertisers[50].token}`)
      .send({
        geoLocationId: sangamnerGeoId,
        auctionId,
        cityName: 'Sangamner',
        businessName: advertisers[50].name,
        contactNumber: '9822001234',
        requestedSlots: 5,
        reason: 'More Sangamner shops want to join!',
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/marketplace/slot-requests/${slotReq.body.id}/review`)
      .set('Authorization', `Bearer ${auctionManagerToken}`)
      .send({ status: 'APPROVED', addSlots: 5, adminNote: 'Expanded to 55 slots' })
      .expect(201);

    const expandedAuc = await request(app.getHttpServer())
      .get(`/api/v1/admin/marketplace/auctions/${auctionId}/slots`)
      .set('Authorization', `Bearer ${auctionManagerToken}`)
      .expect(200);
    expect(expandedAuc.body.auction.slotCapacity).toBe(55);

    // Close auction -> top 52 get WON_PENDING_PAYMENT reservations!
    await request(app.getHttpServer())
      .post(`/api/v1/admin/marketplace/auctions/${auctionId}/transition`)
      .set('Authorization', `Bearer ${auctionManagerToken}`)
      .send({ action: 'CLOSE' })
      .expect(201);

    // Late bid after closure must fail
    await request(app.getHttpServer())
      .post(`/api/v1/ad-marketplace/auctions/${auctionId}/bids`)
      .set('Authorization', `Bearer ${advertisers[1].token}`)
      .send({ adId: adIds[1], amount: 5000 })
      .expect(400);

    // Top 5 winners (advertisers 0, 19, 18, 17, 16) complete payments:
    // Rank 1 (adv 0) pays via Razorpay + verify signature
    const payInit1 = await request(app.getHttpServer())
      .post('/api/v1/ad-marketplace/payments/init')
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .send({ adId: adIds[0], method: 'RAZORPAY' })
      .expect(201);
    const sig1 = mockRazorpay.signPayment(payInit1.body.transaction.razorpayOrderId, 'pay_mock_rank1_001');
    await request(app.getHttpServer())
      .post('/api/v1/ad-marketplace/payments/verify-razorpay')
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .send({
        transactionId: payInit1.body.transaction.id,
        razorpayOrderId: payInit1.body.transaction.razorpayOrderId,
        razorpayPaymentId: 'pay_mock_rank1_001',
        razorpaySignature: sig1,
      })
      .expect(201);

    // Rank 2 (adv 19) pays via Razorpay Webhook capture (server-verified!)
    const payInit2 = await request(app.getHttpServer())
      .post('/api/v1/ad-marketplace/payments/init')
      .set('Authorization', `Bearer ${advertisers[19].token}`)
      .send({ adId: adIds[19], method: 'RAZORPAY' })
      .expect(201);
    const whPayload = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_mock_rank2_wh', order_id: payInit2.body.transaction.razorpayOrderId } } },
    });
    const whSig = crypto.createHmac('sha256', webhookSecret).update(whPayload).digest('hex');
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/razorpay')
      .set('x-razorpay-signature', whSig)
      .set('Content-Type', 'application/json')
      .send(whPayload)
      .expect(201);

    // Rank 3 (adv 18) submits UPI payment: missing screenshot is rejected (400), with screenshot stays PAYMENT_SUBMITTED until Admin verifies!
    const payInit3 = await request(app.getHttpServer())
      .post('/api/v1/ad-marketplace/payments/init')
      .set('Authorization', `Bearer ${advertisers[18].token}`)
      .send({ adId: adIds[18], method: 'UPI' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/ad-marketplace/payments/submit-upi')
      .set('Authorization', `Bearer ${advertisers[18].token}`)
      .send({ transactionId: payInit3.body.transaction.id, upiReferenceId: 'UTR429876543210', upiPayerVpa: 'adv18@okicici' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/ad-marketplace/payments/submit-upi')
      .set('Authorization', `Bearer ${advertisers[18].token}`)
      .send({
        transactionId: payInit3.body.transaction.id,
        upiReferenceId: 'UTR429876543210',
        upiPayerVpa: 'adv18@okicici',
        upiScreenshotUrl: 'https://cdn.example.com/upi-proof-adv18.png',
      })
      .expect(201);
    const midCarousel = await request(app.getHttpServer())
      .get('/api/v1/ad-marketplace/public/carousel?city=Sangamner')
      .expect(200);
    // Unapproved even though Rank 1/2 paid -> still 0 on Home Carousel!
    expect(midCarousel.body.winners.length).toBe(0);

    // Admin verifies Rank 3 UPI + approves Ranks 1..6 (6 ads live, Top 5 only on Home Carousel!)
    await request(app.getHttpServer())
      .post(`/api/v1/admin/marketplace/payments/${payInit3.body.transaction.id}/verify`)
      .set('Authorization', `Bearer ${paymentManagerToken}`)
      .send({ status: 'SUCCESS', note: 'Verified UTR in ICICI statement' })
      .expect(201);

    // Pay & verify Ranks 4..6 via Razorpay for strict Top 5 vs Slot 6 assertion
    for (const rankIdx of [17, 16, 15]) {
      const pi = await request(app.getHttpServer())
        .post('/api/v1/ad-marketplace/payments/init')
        .set('Authorization', `Bearer ${advertisers[rankIdx].token}`)
        .send({ adId: adIds[rankIdx], method: 'RAZORPAY' })
        .expect(201);
      const sg = mockRazorpay.signPayment(pi.body.transaction.razorpayOrderId, `pay_mock_${rankIdx}`);
      await request(app.getHttpServer())
        .post('/api/v1/ad-marketplace/payments/verify-razorpay')
        .set('Authorization', `Bearer ${advertisers[rankIdx].token}`)
        .send({
          transactionId: pi.body.transaction.id,
          razorpayOrderId: pi.body.transaction.razorpayOrderId,
          razorpayPaymentId: `pay_mock_${rankIdx}`,
          razorpaySignature: sg,
        })
        .expect(201);
    }

    // Approve & Publish all 6 paid top ads
    for (const idx of [0, 19, 18, 17, 16, 15]) {
      await request(app.getHttpServer())
        .post(`/api/v1/admin/marketplace/ads/${adIds[idx]}/approve`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ adminAuditNote: 'Approved for Sangamner Live' })
        .expect(201);
    }

    // Verify Top 5 City Carousel shows ONLY 5 winners in exact Rank 1..5 order for Sangamner
    const liveCarousel = await request(app.getHttpServer())
      .get('/api/v1/ad-marketplace/public/carousel?city=sangamner')
      .expect(200);
    expect(liveCarousel.body.winners.length).toBe(5);
    expect(liveCarousel.body.winners.map((w: { id: string }) => w.id)).toEqual([
      adIds[0],
      adIds[19],
      adIds[18],
      adIds[17],
      adIds[16],
    ]);

    // Verify city isolation: Pune must NEVER receive Sangamner ads!
    const puneCarousel = await request(app.getHttpServer())
      .get('/api/v1/ad-marketplace/public/carousel?city=Pune')
      .expect(200);
    expect(puneCarousel.body.winners.length).toBe(0);

    // Performance tracking on Rank 1 ad + Report check
    await request(app.getHttpServer())
      .post('/api/v1/ad-marketplace/public/events')
      .send({ adId: adIds[0], eventType: 'IMPRESSION' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/ad-marketplace/public/events')
      .send({ adId: adIds[0], eventType: 'WHATSAPP_CLICK' })
      .expect(201);
    const perf = await request(app.getHttpServer())
      .get(`/api/v1/ad-marketplace/ads/${adIds[0]}/performance`)
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .expect(200);
    expect(perf.body.ad.impressionsCount).toBeGreaterThanOrEqual(1);
    expect(perf.body.ad.whatsappClicksCount).toBeGreaterThanOrEqual(1);

    // Pause Rank 1 ad -> immediately removed from Home Carousel; Recover/Republish restores it!
    await request(app.getHttpServer())
      .post(`/api/v1/admin/marketplace/ads/${adIds[0]}/state`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ action: 'PAUSE' })
      .expect(201);
    const afterPause = await request(app.getHttpServer())
      .get('/api/v1/ad-marketplace/public/carousel?city=Sangamner')
      .expect(200);
    expect(afterPause.body.winners.find((w: { id: string }) => w.id === adIds[0])).toBeUndefined();

    // Flag duplicate slot conflict on slot 2 -> earliest reservation preserved & second marked CONFLICT_REVIEW
    const conflictRes = await request(app.getHttpServer())
      .post('/api/v1/admin/marketplace/conflicts/simulate-or-check')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ auctionId, slotNumber: 2, secondAdId: adIds[14] })
      .expect(201);
    expect(conflictRes.body.earliestPreserved).toBeDefined();
    expect(conflictRes.body.flaggedConflict.status).toBe('CONFLICT_REVIEW');

    // Request refund on real Razorpay transaction (Rank 1) -> AUCTION_MANAGER blocked (403) -> PAYMENT_MANAGER approves once (idempotent!)
    const refReq = await request(app.getHttpServer())
      .post('/api/v1/ad-marketplace/refunds/request')
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .send({ transactionId: payInit1.body.transaction.id, reason: 'Duplicate slot adjustment refund' })
      .expect(201);
    const refundId = refReq.body.id;

    // AUCTION_MANAGER is blocked from approving refund (403 Forbidden)
    await request(app.getHttpServer())
      .post(`/api/v1/admin/marketplace/refunds/${refundId}/process`)
      .set('Authorization', `Bearer ${auctionManagerToken}`)
      .send({ decision: 'APPROVED', note: 'Trying without perm' })
      .expect(403);

    // PAYMENT_MANAGER approves refund once -> processed via Razorpay mock; second call returns idempotent without double-refund
    const callsBefore = mockRazorpay.refundCalls;
    const refDone = await request(app.getHttpServer())
      .post(`/api/v1/admin/marketplace/refunds/${refundId}/process`)
      .set('Authorization', `Bearer ${paymentManagerToken}`)
      .send({ decision: 'APPROVED', note: 'Duplicate booking refund confirmed' })
      .expect(201);
    expect(refDone.body.status).toBe('COMPLETED');
    expect(mockRazorpay.refundCalls).toBe(callsBefore + 1);

    // Second approve attempt returns idempotent=true & NEVER invokes refundPayment twice
    const refIdem = await request(app.getHttpServer())
      .post(`/api/v1/admin/marketplace/refunds/${refundId}/process`)
      .set('Authorization', `Bearer ${paymentManagerToken}`)
      .send({ decision: 'APPROVED' })
      .expect(201);
    expect(refIdem.body.idempotent).toBe(true);
    expect(mockRazorpay.refundCalls).toBe(callsBefore + 1);

    // Admin CSV Export + Dashboard stats check
    const csvRes = await request(app.getHttpServer())
      .get('/api/v1/admin/marketplace/payments/export.csv')
      .set('Authorization', `Bearer ${paymentManagerToken}`)
      .expect(200);
    expect(csvRes.text).toContain('TransactionId,Business,AdTitle');

    const dash = await request(app.getHttpServer())
      .get('/api/v1/admin/marketplace/dashboard')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);
    expect(dash.body.collectedRevenue).toBeGreaterThan(0);
    expect(dash.body.totalBids).toBeGreaterThanOrEqual(52);
  }, 90000);

  it('5. 100-bidder concurrency, anti-sniping extension, 10-min processing, v12 social/comments/builders & geo merge', async () => {
    const jwtSvc = app.get(JwtService);
    const nashikGeo = await prisma.geoLocation.findFirst({ where: { city: 'Nashik', level: 'CITY' } });
    expect(nashikGeo).toBeDefined();

    // Update Business 0 location to confirm registration-driven MarketplaceHome location & zero dropdown dependency
    await request(app.getHttpServer())
      .patch('/api/v1/businesses/profile')
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .send({
        stateName: 'Maharashtra',
        districtName: 'Ahilyanagar',
        city: 'Sangamner',
        pinCode: '422605',
      })
      .expect(200);

    const homeReg = await request(app.getHttpServer())
      .get('/api/v1/ad-marketplace/home?city=Pune') // query param MUST be ignored when business profile has Sangamner
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .expect(200);
    expect(homeReg.body.registeredLocation.city).toBe('Sangamner');
    expect(homeReg.body.registeredLocation.state).toBe('Maharashtra');

    // Create Nashik auction with 50 slots, 120s late-bid trigger, 600s processing, ending in 45s
    const endsSoon = new Date(Date.now() + 45_000).toISOString();
    const auc100Res = await request(app.getHttpServer())
      .post('/api/v1/admin/marketplace/auctions')
      .set('Authorization', `Bearer ${auctionManagerToken}`)
      .send({
        title: 'Nashik 100-Bidder Concurrency Auction',
        geoLocationId: nashikGeo!.id,
        slotCapacity: 50,
        startingBid: 500,
        minBidIncrement: 50,
        startsAt: new Date(Date.now() - 60_000).toISOString(),
        endsAt: endsSoon,
        lifecycleStatus: 'BIDDING_LIVE',
        lateBidExtensionTriggerSec: 120,
        extensionDurationSec: 60,
        maxExtensions: 3,
        resultProcessingDurationSec: 600,
      })
      .expect(201);
    const nashikAuctionId = auc100Res.body.id as string;

    // Create 100 Nashik businesses & ads
    const nashikBidders: Array<{ token: string; userId: string; bizId: string; adId: string }> = [];
    for (let i = 1; i <= 100; i++) {
      const u = await prisma.user.create({
        data: { displayName: `Nashik Trader ${i}`, email: `nashik${i}@dukansathi.in`, status: 'ACTIVE' },
      });
      const b = await prisma.business.create({
        data: {
          name: `Nashik Store ${i}`,
          ownerUserId: u.id,
          businessType: 'retail',
          stateName: 'Maharashtra',
          districtName: 'Nashik',
          city: 'Nashik',
          geoLocationId: nashikGeo!.id,
          pinCode: '422001',
        },
      });
      await prisma.businessMember.create({ data: { businessId: b.id, userId: u.id, role: 'OWNER', isActive: true } });
      const tok = jwtSvc.sign({ sub: u.id, businessId: b.id, role: 'OWNER' });
      const ad = await prisma.marketplaceAd.create({
        data: {
          auctionId: nashikAuctionId,
          geoLocationId: nashikGeo!.id,
          normalizedGeoKey: nashikGeo!.normalizedKey,
          businessId: b.id,
          ownerUserId: u.id,
          title: `Nashik Mega Offer ${i}`,
          businessName: `Nashik Store ${i}`,
          businessCategory: 'Retail',
          businessSubcategory: 'Supermarket',
          businessDescription: 'Trusted Nashik supermarket open daily.',
          ownerName: `Nashik Trader ${i}`,
          businessAddress: 'Main Road, Nashik',
          pinCode: '422001',
          coverImageUrl: 'https://cdn.example.com/cover.jpg',
          mobile: `982200${String(i).padStart(4, '0')}`,
          whatsappNumber: `982200${String(i).padStart(4, '0')}`,
          state: 'Maharashtra',
          district: 'Nashik',
          city: 'Nashik',
          offerTitle: `Buy 2 Get 1 Free #${i}`,
          offerHeadline: `Mega Offer #${i}`,
          offerDescription: 'Full Nashik promotion with video, photo & GIF assets.',
          buyXGetY: 'Buy 2 Get 1 Free',
          openingTime: '09:00',
          closingTime: '21:30',
          weeklyHoliday: 'Wednesday',
          showCallButton: true,
          showWhatsappButton: true,
          showDirections: true,
          mediaGalleryJson: ['https://cdn.example.com/ad1.jpg'],
          gifUrlsJson: ['https://cdn.example.com/anim1.gif'],
          videoUrlsJson: [{ videoUrl: 'https://cdn.example.com/v1.mp4', thumbnailUrl: 'https://cdn.example.com/t1.jpg' }],
          lifecycleStatus: 'IN_AUCTION',
        },
      });
      nashikBidders.push({ token: tok, userId: u.id, bizId: b.id, adId: ad.id });
    }

    // Concurrent batch bidding across all 100 bidders (batches of 25 parallel HTTP calls)
    for (let start = 0; start < 100; start += 25) {
      await Promise.all(
        nashikBidders.slice(start, start + 25).map((nb, offset) => {
          const idx = start + offset;
          return request(app.getHttpServer())
            .post(`/api/v1/ad-marketplace/auctions/${nashikAuctionId}/bids`)
            .set('Authorization', `Bearer ${nb.token}`)
            .send({
              adId: nb.adId,
              amount: 500 + idx * 50,
              clientRequestId: `n100-${idx}`,
            })
            .expect(201);
        }),
      );
    }

    // Anti-sniping verification: bids near endsAt MUST have extended the auction at least once (up to maxExtensions=3)
    const aucAfterBids = await prisma.adAuction.findUnique({ where: { id: nashikAuctionId } });
    expect(aucAfterBids!.extensionsUsed).toBeGreaterThanOrEqual(1);
    expect(aucAfterBids!.endsAt.getTime()).toBeGreaterThan(new Date(endsSoon).getTime());

    // Admin transitions -> START_PROCESSING (RESULTS_PROCESSING for 10 minutes) -> CLOSE (TOP 50 vs OUTSIDE_TOP_50)
    const procRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/marketplace/auctions/${nashikAuctionId}/transition`)
      .set('Authorization', `Bearer ${auctionManagerToken}`)
      .send({ action: 'START_PROCESSING' })
      .expect(201);
    expect(procRes.body.lifecycleStatus).toBe('RESULTS_PROCESSING');
    expect(procRes.body.resultProcessingEndsAt).toBeDefined();

    const closeRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/marketplace/auctions/${nashikAuctionId}/transition`)
      .set('Authorization', `Bearer ${auctionManagerToken}`)
      .send({ action: 'CLOSE' })
      .expect(201);
    expect(closeRes.body.auction.lifecycleStatus).toBe('AUCTION_CLOSED');
    expect(closeRes.body.winners.length).toBe(50);
    expect(closeRes.body.outside.length).toBe(50);

    // Check slot blocking by Admin on slot 50 & verify-badge on top ad + publish top 50 for feed verification
    await request(app.getHttpServer())
      .post(`/api/v1/admin/marketplace/ads/${nashikBidders[99].adId}/verify-badge`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ verified: true })
      .expect(201);
    await prisma.marketplaceAd.updateMany({
      where: { id: { in: closeRes.body.winners.map((w: { id: string }) => w.id) } },
      data: { lifecycleStatus: 'AD_LIVE', publishedAt: new Date() },
    });

    const feedRes = await request(app.getHttpServer())
      .get(`/api/v1/ad-marketplace/public/feed?city=Nashik&auctionId=${nashikAuctionId}`)
      .expect(200);
    expect(feedRes.body.slotsGrid.length).toBe(50);
    expect(feedRes.body.feedAds.length).toBe(50);
    expect(feedRes.body.feedAds[0].verifiedBadge).toBe(true);
    expect(feedRes.body.feedAds[0].currentRank).toBe(1);

    // Admin temporary block slot 12 -> marks RESERVED/BLOCKED_BY_ADMIN cleanly
    const blockRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/marketplace/auctions/${nashikAuctionId}/slots/12/block`)
      .set('Authorization', `Bearer ${auctionManagerToken}`)
      .send({ reason: 'Compliance hold test' })
      .expect(201);
    expect(blockRes.body.status).toBe('BLOCKED');

    // Social Engagement: Like, Save, Rate, Comment + Reply + Like Comment + Report + Moderate + Saved List
    const topAdId = nashikBidders[99].adId;
    const likeRes = await request(app.getHttpServer())
      .post(`/api/v1/ad-marketplace/ads/${topAdId}/like`)
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .expect(201);
    expect(likeRes.body.liked).toBe(true);
    expect(likeRes.body.likesCount).toBe(1);

    const saveRes = await request(app.getHttpServer())
      .post(`/api/v1/ad-marketplace/ads/${topAdId}/save`)
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .expect(201);
    expect(saveRes.body.saved).toBe(true);

    const savedList = await request(app.getHttpServer())
      .get('/api/v1/ad-marketplace/saved')
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .expect(200);
    expect(savedList.body.some((s: { id: string }) => s.id === topAdId)).toBe(true);

    const rateRes = await request(app.getHttpServer())
      .post(`/api/v1/ad-marketplace/ads/${topAdId}/rate`)
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .send({ rating: 5 })
      .expect(201);
    expect(rateRes.body.ratingAvg).toBe(5);

    const cmtRes = await request(app.getHttpServer())
      .post(`/api/v1/ad-marketplace/ads/${topAdId}/comments`)
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .send({ text: 'Great Nashik Diwali sale!' })
      .expect(201);
    const parentCommentId = cmtRes.body.comment.id as string;

    const replyRes = await request(app.getHttpServer())
      .post(`/api/v1/ad-marketplace/ads/${topAdId}/comments`)
      .set('Authorization', `Bearer ${advertisers[1].token}`)
      .send({ text: 'Visiting tomorrow morning!', parentId: parentCommentId })
      .expect(201);
    expect(replyRes.body.comment.parentId).toBe(parentCommentId);

    const cmtLike = await request(app.getHttpServer())
      .post(`/api/v1/ad-marketplace/comments/${parentCommentId}/like`)
      .set('Authorization', `Bearer ${advertisers[1].token}`)
      .expect(201);
    expect(cmtLike.body.liked).toBe(true);

    await request(app.getHttpServer())
      .post(`/api/v1/ad-marketplace/comments/${replyRes.body.comment.id}/report`)
      .set('Authorization', `Bearer ${advertisers[0].token}`)
      .send({ reason: 'Spam test' })
      .expect(201);

    const modRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/marketplace/comments/${replyRes.body.comment.id}/moderate`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: 'HIDDEN' })
      .expect(201);
    expect(modRes.body.status).toBe('HIDDEN');

    // Admin Config (Page Builder + Form Builder + Top 5 Config) & Analytics Charts & Location Merge
    const cfgPatch = await request(app.getHttpServer())
      .patch('/api/v1/admin/marketplace/config')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        pageBuilderJson: { callButtonLabel: 'CALL SHOP NOW', showComments: true },
      })
      .expect(200);
    expect(cfgPatch.body.pageBuilderJson.callButtonLabel).toBe('CALL SHOP NOW');

    const chartsRes = await request(app.getHttpServer())
      .get('/api/v1/admin/marketplace/analytics-charts')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .expect(200);
    expect(chartsRes.body.cityEngagementChart.length).toBeGreaterThanOrEqual(2);
    expect(chartsRes.body.totals.registeredUsers).toBeGreaterThanOrEqual(150);

    // Location Merge test (create duplicate geo -> merge into nashikGeo)
    const dupGeo = await prisma.geoLocation.create({
      data: {
        level: 'CITY',
        state: 'Maharashtra',
        district: 'Nashik',
        city: 'Nashik Road Dup',
        normalizedKey: `city:maharashtra:nashik:nashik-dup-${Date.now()}`,
      },
    });
    const mergeRes = await request(app.getHttpServer())
      .post('/api/v1/admin/marketplace/geo/merge')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ sourceId: dupGeo.id, targetId: nashikGeo!.id })
      .expect(201);
    expect(mergeRes.body.mergedInto.id).toBe(nashikGeo!.id);
  }, 150000);
});
