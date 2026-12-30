import { INestApplication, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as crypto from 'crypto';
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/main';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { GoogleTokenVerifier, VerifiedGoogleProfile } from '../src/auth/google.service';
import { FirebaseTokenVerifier, VerifiedFirebaseProfile } from '../src/auth/firebase.service';
import { S3Signer } from '../src/media/media.module';
import { FcmDispatchPayload, FcmPersonalMessage, FcmSendItem, FcmSender, PushNotificationsService } from '../src/notifications/notifications.module';
import { getJwtSecret } from '../src/common/config/jwt-secret';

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
  profiles = new Map<string, VerifiedGoogleProfile>();

  async verify(idToken: string): Promise<VerifiedGoogleProfile> {
    const hit = this.profiles.get(idToken);
    if (!hit) throw new UnauthorizedException('Invalid test Google token');
    if (!hit.emailVerified) throw new UnauthorizedException('Email not verified');
    return hit;
  }
}

class MockFirebaseVerifier extends FirebaseTokenVerifier {
  profiles = new Map<string, VerifiedFirebaseProfile>();

  async verifyIdToken(idToken: string): Promise<VerifiedFirebaseProfile> {
    const hit = this.profiles.get(idToken);
    if (!hit) throw new UnauthorizedException('Invalid test Firebase token');
    if (hit.email && !hit.emailVerified && !hit.phone) {
      throw new UnauthorizedException('Firebase email not verified');
    }
    return hit;
  }
}

class MockS3Signer extends S3Signer {
  objects = new Map<string, Buffer>();

  async getUploadUrl(bucket: string, key: string, contentType: string) {
    return `https://${bucket}.s3.ap-south-1.amazonaws.com/${key}?upload=1&ct=${encodeURIComponent(contentType)}`;
  }
  async getDownloadUrl(bucket: string, key: string) {
    return `https://${bucket}.s3.ap-south-1.amazonaws.com/${key}?download=1`;
  }
  async deleteObject(bucket: string, key: string) {
    this.objects.delete(`${bucket}/${key}`);
  }
  async putObjectBytes(bucket: string, key: string, body: Buffer) {
    this.objects.set(`${bucket}/${key}`, Buffer.from(body));
  }
  async getObjectBytes(bucket: string, key: string): Promise<Buffer> {
    return this.objects.get(`${bucket}/${key}`) ?? Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
  }
}

class MockFcmSender extends FcmSender {
  ready = true;
  attemptsByToken = new Map<string, number>();
  transientTokens = new Set<string>();
  permanentFailTokens = new Set<string>();
  sentPayloads: Array<{ token: string; payload: FcmPersonalMessage }> = [];

  isReady(): boolean {
    return this.ready;
  }

  override async sendPersonalizedBatch(messages: FcmPersonalMessage[]): Promise<FcmSendItem[]> {
    return messages.map((msg) => {
      const token = msg.token;
      const n = (this.attemptsByToken.get(token) ?? 0) + 1;
      this.attemptsByToken.set(token, n);
      if (this.permanentFailTokens.has(token)) {
        return {
          token,
          success: false,
          errorCode: 'messaging/registration-token-not-registered',
          errorMessage: 'Token not registered',
        };
      }
      if (this.transientTokens.has(token) && n === 1) {
        return {
          token,
          success: false,
          errorCode: 'messaging/server-unavailable',
          errorMessage: 'Temporary FCM outage',
        };
      }
      this.sentPayloads.push({ token, payload: msg });
      return { token, success: true, messageId: `fcm-msg-${n}-${token.slice(-6)}` };
    });
  }

  async sendMulticast(tokens: string[], payload: FcmDispatchPayload): Promise<FcmSendItem[]> {
    return this.sendPersonalizedBatch(tokens.map((token) => ({ ...payload, token })));
  }
}

describe('Dukan Sathi Production Backend (PostgreSQL Disposable DB)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const mockGoogle = new MockGoogleVerifier();
  const mockFirebase = new MockFirebaseVerifier();
  const mockS3 = new MockS3Signer();
  const mockFcm = new MockFcmSender();

  const razorpayWebhookSecret = 'test_rzp_wh_secret_123456';
  const whatsappAppSecret = 'test_wa_app_secret_123456';
  const whatsappVerifyToken = 'test_wa_verify_tok_123456';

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
    process.env.RAZORPAY_WEBHOOK_SECRET = razorpayWebhookSecret;
    process.env.WHATSAPP_APP_SECRET = whatsappAppSecret;
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = whatsappVerifyToken;
    process.env.CORS_ORIGINS = 'http://localhost:5173';

    // Ensure disposable database exists, reset cleanly, and apply Prisma migrations from scratch
    const adminUrl = new URL(baseUrl);
    adminUrl.pathname = '/postgres';
    try {
      execSync(`npx prisma db execute --url "${adminUrl.toString()}" --stdin`, {
        input: `DROP DATABASE IF EXISTS dukan_sathi_test WITH (FORCE);`,
        stdio: 'pipe',
      });
      execSync(`npx prisma db execute --url "${adminUrl.toString()}" --stdin`, {
        input: `CREATE DATABASE dukan_sathi_test;`,
        stdio: 'pipe',
      });
    } catch {
      // Fallback: if drop fails because DB exists on same owner, recreate schema public on test DB
      execSync(`npx prisma db execute --url "${testDbUrl}" --stdin`, {
        input: `DROP SCHEMA IF EXISTS public CASCADE;\nCREATE SCHEMA public;`,
        stdio: 'pipe',
      });
    }
    execSync('npx prisma migrate deploy', {
      env: { ...process.env, DATABASE_URL: testDbUrl },
      stdio: 'pipe',
    });

    const modRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(GoogleTokenVerifier)
      .useValue(mockGoogle)
      .overrideProvider(FirebaseTokenVerifier)
      .useValue(mockFirebase)
      .overrideProvider(S3Signer)
      .useValue(mockS3)
      .overrideProvider(FcmSender)
      .useValue(mockFcm)
      .compile();

    app = modRef.createNestApplication({ rawBody: true });
    configureApp(app, app.get(ConfigService));
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('1. Rejects missing or weak JWT_SECRET in production config helper', () => {
    const fakeCfg = {
      get: (k: string) => (k === 'NODE_ENV' ? 'production' : k === 'JWT_SECRET' ? 'short' : undefined),
    } as unknown as ConfigService;
    expect(() => getJwtSecret(fakeCfg)).toThrow(/at least 32 characters/);

    const emptyCfg = { get: () => undefined } as unknown as ConfigService;
    expect(() => getJwtSecret(emptyCfg)).toThrow(/must be set/);
  });

  it('2. Health check verifies live PostgreSQL connectivity', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body.status).toBe('ok');
  });

  it('3. Password registration hashes with random salt and never leaks passwordHash', async () => {
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        displayName: 'Test Merchant',
        email: 'merchant1@dukansathi.in',
        password: 'StrongPassword#123',
      })
      .expect(201);

    expect(reg.body.email).toBe('merchant1@dukansathi.in');
    expect(reg.body.passwordHash).toBeUndefined();

    const dbUser = await prisma.user.findUnique({ where: { id: reg.body.id } });
    expect(dbUser?.passwordHash).toContain(':'); // salt:hash

    // Duplicate email rejected cleanly with 409
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        displayName: 'Dup',
        email: 'merchant1@dukansathi.in',
        password: 'StrongPassword#123',
      })
      .expect(409);

    // Login issues access + refresh tokens and supports rotation + logout
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'merchant1@dukansathi.in', password: 'StrongPassword#123' })
      .expect(201);
    expect(login.body.accessToken).toBeTruthy();
    expect(login.body.refreshToken).toBeTruthy();

    // Without businessId, tenant-scoped endpoint MUST block with 403
    await request(app.getHttpServer())
      .get('/api/v1/products')
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .expect(403);

    const rotated = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: login.body.refreshToken })
      .expect(201);
    expect(rotated.body.refreshToken).not.toBe(login.body.refreshToken);

    // Reusing revoked refresh token must fail
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: login.body.refreshToken })
      .expect(401);
  });

  it('4. Google ID-token verification, Business creation, Cross-Tenant Isolation, Staff RBAC, Billing, Sync, Webhooks, S3 & Admin', async () => {
    mockGoogle.profiles.set('tok_owner_a', {
      sub: 'g_sub_owner_a',
      email: 'ownera@kirana.in',
      emailVerified: true,
      name: 'Rajesh Sharma',
      givenName: 'Rajesh',
      familyName: 'Sharma',
      picture: 'https://example.com/a.jpg',
    });
    mockGoogle.profiles.set('tok_owner_b', {
      sub: 'g_sub_owner_b',
      email: 'ownerb@kirana.in',
      emailVerified: true,
      name: 'Suresh Patel',
    });
    mockGoogle.profiles.set('tok_unverified', {
      sub: 'g_sub_bad',
      email: 'bad@kirana.in',
      emailVerified: false,
    });

    // Reject unverified Google token
    await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'tok_unverified' })
      .expect(401);

    // Owner A signs in with Google & creates Shop A -> receives refreshed JWT with activeBusinessId
    const gA = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'tok_owner_a' })
      .expect(201);
    expect(gA.body.hasBusiness).toBe(false);

    const bizA = await request(app.getHttpServer())
      .post('/api/v1/auth/businesses')
      .set('Authorization', `Bearer ${gA.body.accessToken}`)
      .send({
        name: 'Sharma Kirana Mart',
        businessType: 'grocery_kirana',
        city: 'Pune',
        pinCode: '411001',
        gstin: '27AAACS1234A1Z5',
        upiId: 'sharma@ybl',
        language: 'hi',
      })
      .expect(201);
    const tokenA = bizA.body.accessToken as string;
    const businessAId = bizA.body.business.id as string;

    // Returning Google user login returns hasBusiness=true + shop profile and supports switch-business
    const gAReturn = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'tok_owner_a' })
      .expect(201);
    expect(gAReturn.body.hasBusiness).toBe(true);
    expect(gAReturn.body.businesses.length).toBeGreaterThanOrEqual(1);

    const switched = await request(app.getHttpServer())
      .post('/api/v1/auth/switch-business')
      .set('Authorization', `Bearer ${gAReturn.body.accessToken}`)
      .send({ businessId: businessAId })
      .expect(201);
    expect(switched.body.activeBusinessId).toBe(businessAId);

    // Firebase Auth ID token verifies, links existing owner email without duplicate error, and returns Shop A session
    mockFirebase.profiles.set('fb_tok_owner_a', {
      uid: 'fb_uid_owner_a',
      email: 'ownera@kirana.in',
      emailVerified: true,
      name: 'Rajesh Sharma',
      picture: 'https://example.com/a.jpg',
    });
    mockFirebase.profiles.set('fb_tok_unverified', {
      uid: 'fb_uid_bad',
      email: 'bad@kirana.in',
      emailVerified: false,
    });
    await request(app.getHttpServer())
      .post('/api/v1/auth/firebase')
      .send({ idToken: 'fb_tok_unverified' })
      .expect(401);

    const fbReturn = await request(app.getHttpServer())
      .post('/api/v1/auth/firebase')
      .send({ idToken: 'fb_tok_owner_a' })
      .expect(201);
    expect(fbReturn.body.hasBusiness).toBe(true);
    expect(fbReturn.body.activeBusinessId).toBe(businessAId);
    expect(fbReturn.body.accessToken).toBeTruthy();
    expect(fbReturn.body.refreshToken).toBeTruthy();

    // Owner B creates Shop B
    const gB = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'tok_owner_b' })
      .expect(201);
    const bizB = await request(app.getHttpServer())
      .post('/api/v1/auth/businesses')
      .set('Authorization', `Bearer ${gB.body.accessToken}`)
      .send({ name: 'Patel Store', businessType: 'grocery_kirana' })
      .expect(201);
    const tokenB = bizB.body.accessToken as string;

    // Owner A creates Product & Customer
    const prod = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Toned Milk 500ml',
        categoryName: 'Dairy',
        hsn: '0401',
        unit: 'pcs',
        purchasePrice: 24,
        sellingPrice: 29,
        taxPercent: 5,
        openingStock: 20,
      })
      .expect(201);
    expect(prod.body.hsn).toBe('0401');

    const cust = await request(app.getHttpServer())
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Ramesh Verma', mobile: '9876543210' })
      .expect(201);

    // Cross-tenant isolation: Owner B CANNOT access Shop A's product or customer
    await request(app.getHttpServer())
      .get(`/api/v1/products/${prod.body.id}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/customers/${cust.body.id}/ledger`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);

    // Standalone customer Udhar (GAVE) + collection (GOT) with idempotency
    await request(app.getHttpServer())
      .post(`/api/v1/customers/${cust.body.id}/credit`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ amount: 500, note: 'Old udhar', idempotencyKey: 'udhar-idem-1' })
      .expect(201);
    const replayCredit = await request(app.getHttpServer())
      .post(`/api/v1/customers/${cust.body.id}/credit`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ amount: 500, note: 'Old udhar', idempotencyKey: 'udhar-idem-1' })
      .expect(201);
    expect(replayCredit.body.duplicate).toBe(true);
    expect(Number(replayCredit.body.customer.creditBalance)).toBe(500);

    // GST-Inclusive Split-Payment Sale + Cash Drawer denominations:
    // 2 x ₹29 = ₹58 total (taxInclusive=true -> tax = 58 - 58/1.05 = 2.76, NOT 58 + 5%!)
    const sale = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        customerId: cust.body.id,
        idempotencyKey: 'sale-idem-1',
        taxInclusive: true,
        items: [{ productId: prod.body.id, quantity: 2 }],
        payments: [
          { method: 'CASH', amount: 30, cashBreakdown: { n_50: 1, n_20: -1 } },
          { method: 'CREDIT', amount: 28 },
        ],
      })
      .expect(201);
    expect(Number(sale.body.total)).toBe(58);
    expect(Number(sale.body.taxTotal)).toBeCloseTo(2.76, 1);
    expect(Number(sale.body.paidAmount)).toBe(30);
    expect(Number(sale.body.dueAmount)).toBe(28);
    expect(sale.body.status).toBe('PARTIALLY_PAID');

    // Verify Cash Drawer balance matches (+50 -20 = ₹30)
    const drawer = await request(app.getHttpServer())
      .get('/api/v1/sales/cash-drawer/summary')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(drawer.body.trackedCashTotal).toBe(30);

    // Offline Sync push (PRODUCT + EXPENSE + SALE + duplicate retry) & pull
    const syncPush = await request(app.getHttpServer())
      .post('/api/v1/sync/push')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        operations: [
          {
            opId: 'op-1',
            idempotencyKey: 'sync-exp-1',
            entityType: 'EXPENSE',
            clientUuid: 'exp-uuid-1',
            payload: { category: 'चाय नाश्ता', amount: 45, method: 'cash', date: '2026-12-27' },
          },
          {
            opId: 'op-2',
            idempotencyKey: 'sync-prod-1',
            entityType: 'PRODUCT',
            clientUuid: 'prod-uuid-2',
            payload: { name: 'Sugar 1kg', sell_price: 48, stock: 10, unit: 'kg', gst_rate: 5 },
          },
        ],
      })
      .expect(201);
    expect(syncPush.body.applied).toBe(2);

    const syncReplay = await request(app.getHttpServer())
      .post('/api/v1/sync/push')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        operations: [
          {
            opId: 'op-1',
            idempotencyKey: 'sync-exp-1',
            entityType: 'EXPENSE',
            clientUuid: 'exp-uuid-1',
            payload: { category: 'चाय नाश्ता', amount: 45, method: 'cash', date: '2026-12-27' },
          },
        ],
      })
      .expect(201);
    expect(syncReplay.body.results[0].duplicate).toBe(true);

    const syncPull = await request(app.getHttpServer())
      .get('/api/v1/sync/pull')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(syncPull.body.products.length).toBeGreaterThanOrEqual(2);
    expect(syncPull.body.expenses.length).toBe(1);

    // Verify Product edit sync, Purchase stock-in, Stock adjust, UDHAR split sale & SALE_CANCEL
    const syncEnh = await request(app.getHttpServer())
      .post('/api/v1/sync/push')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        operations: [
          {
            opId: 'op-prod-upd',
            idempotencyKey: 'sync-prod-upd-1',
            entityType: 'PRODUCT',
            clientUuid: 'prod-uuid-2',
            payload: { name: 'Sugar 1kg Refined', sell_price: 52, unit: 'kg', gst_rate: 5 },
          },
          {
            opId: 'op-purch-1',
            idempotencyKey: 'sync-purch-1',
            entityType: 'PURCHASE',
            clientUuid: 'prod-uuid-2',
            payload: { productClientUuid: 'prod-uuid-2', delta: 15, unitCost: 42, note: 'Metro Wholesale' },
          },
          {
            opId: 'op-adj-1',
            idempotencyKey: 'sync-adj-1',
            entityType: 'STOCK_ADJUST',
            clientUuid: 'prod-uuid-2',
            payload: { productClientUuid: 'prod-uuid-2', delta: -2, type: 'DAMAGE', note: 'torn bag' },
          },
          {
            opId: 'op-cust-2',
            idempotencyKey: 'sync-cust-2',
            entityType: 'CUSTOMER',
            clientUuid: 'cust-uuid-2',
            payload: { clientUuid: 'cust-uuid-2', name: 'Mohan Kirana', mobile: '9888877777' },
          },
          {
            opId: 'op-sale-udhar',
            idempotencyKey: 'sync-sale-udhar-1',
            entityType: 'SALE',
            clientUuid: 'sale-uuid-udhar-1',
            payload: {
              customerClientUuid: 'cust-uuid-2',
              paymentMethod: 'SPLIT',
              paidAmount: 4,
              taxInclusive: true,
              items: [{ productClientUuid: 'prod-uuid-2', quantity: 2, unitPrice: 52 }],
              payments: [
                { method: 'CASH', amount: 4 },
                { method: 'UDHAR', amount: 100 },
              ],
            },
          },
        ],
      })
      .expect(201);
    expect(syncEnh.body.applied).toBe(5);
    expect(syncEnh.body.failed).toBe(0);

    await request(app.getHttpServer())
      .post('/api/v1/sync/push')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        operations: [
          {
            opId: 'op-sale-cancel',
            idempotencyKey: 'sync-sale-cancel-1',
            entityType: 'SALE_CANCEL',
            clientUuid: 'sale-uuid-udhar-1',
            payload: { saleClientUuid: 'sale-uuid-udhar-1' },
          },
        ],
      })
      .expect(201);

    // Sales UPI verification + Razorpay webhook
    const upiOrder = await request(app.getHttpServer())
      .post('/api/v1/sales/upi-qr')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ requestId: 'upi_req_100', amount: 150, upiId: 'sharma@ybl' })
      .expect(201);
    expect(upiOrder.body.status).toBe('PENDING');

    // Attach mock razorpayOrderId to test real Razorpay webhook transition
    await prisma.salePaymentOrder.update({
      where: { requestId: 'upi_req_100' },
      data: { razorpayOrderId: 'order_test_100' },
    });

    const rzpBody = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_test_100', order_id: 'order_test_100' } } },
    });
    const badRzpSig = 'bad_sig';
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', badRzpSig)
      .send(rzpBody)
      .expect(403);

    const goodRzpSig = crypto.createHmac('sha256', razorpayWebhookSecret).update(rzpBody).digest('hex');
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', goodRzpSig)
      .send(rzpBody)
      .expect(201);

    const upiStatus = await request(app.getHttpServer())
      .get('/api/v1/sales/upi-qr/upi_req_100/status')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(upiStatus.body.status).toBe('VERIFIED');
    expect(upiStatus.body.verifiedViaWebhook).toBe(true);

    // WhatsApp Cloud config + Webhook challenge + X-Hub-Signature-256 verification
    await request(app.getHttpServer())
      .get('/api/v1/webhooks/whatsapp')
      .query({ 'hub.mode': 'subscribe', 'hub.verify_token': whatsappVerifyToken, 'hub.challenge': 'chal_99' })
      .expect(200)
      .expect('chal_99');

    await prisma.whatsappMessage.create({
      data: {
        businessId: businessAId,
        recipientPhone: '919876543210',
        providerMessageId: 'wamid.test.1',
        status: 'SENT',
      },
    });
    const waPayload = JSON.stringify({
      entry: [{ changes: [{ value: { metadata: { phone_number_id: '12345' }, statuses: [{ id: 'wamid.test.1', status: 'delivered' }] } }] }],
    });
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/whatsapp')
      .set('Content-Type', 'application/json')
      .set('x-hub-signature-256', 'sha256=invalid')
      .send(waPayload)
      .expect(403);

    const waSig = crypto.createHmac('sha256', whatsappAppSecret).update(waPayload).digest('hex');
    await request(app.getHttpServer())
      .post('/api/v1/webhooks/whatsapp')
      .set('Content-Type', 'application/json')
      .set('x-hub-signature-256', `sha256=${waSig}`)
      .send(waPayload)
      .expect(201);

    const waList = await request(app.getHttpServer())
      .get('/api/v1/whatsapp/messages')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(waList.body[0].status).toBe('DELIVERED');

    // S3 Media presign tenant isolation
    const up = await request(app.getHttpServer())
      .post('/api/v1/media/presign-upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ folder: 'product_photo', fileName: 'milk.jpg', contentType: 'image/jpeg' })
      .expect(201);
    expect(up.body.key).toContain(`shops/${businessAId}/product_photo/`);

    await request(app.getHttpServer())
      .post('/api/v1/media/presign-download')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ key: up.body.key })
      .expect(400);

    // Super Admin RBAC check: non-super-admin rejected (403); super-admin allowed
    await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(403);

    await prisma.user.update({ where: { id: gA.body.user.id }, data: { isSuperAdmin: true } });
    const admOverview = await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    expect(admOverview.body.totalBusinesses).toBe(2);

    await request(app.getHttpServer())
      .get('/api/v1/admin/system-health')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
  });

  it('5. Super Admin Control Center: Remote UI Draft/Publish/Rollback, Pages, Ads, Placements, Themes, RBAC, Media, CMS, Kill Switch, CSV', async () => {
    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'tok_owner_a' })
      .expect(201);
    const adminTok = adminLogin.body.accessToken as string;

    // 1. Public bundle auto-seeds default 22 features, config & theme
    const bundle0 = await request(app.getHttpServer()).get('/api/v1/remote-config/bundle').expect(200);
    expect(bundle0.body.features.length).toBeGreaterThanOrEqual(22);
    expect(bundle0.body.theme.tokens.primaryColor).toBe('#0F766E');

    // 2. UI Control Center Draft -> Publish -> Second Publish -> Rollback
    const rcList0 = await request(app.getHttpServer())
      .get('/api/v1/admin/remote-config')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    const rev1Id = rcList0.body.revisions[0].id as string;

    const draft2 = await request(app.getHttpServer())
      .post('/api/v1/admin/remote-config/draft')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        note: 'Festival Home Header',
        publishNow: true,
        configJson: {
          ...rcList0.body.defaultConfig,
          screens: { home: { title: 'Dukan Diwali', subtitle: 'Festive Billing' } },
        },
      })
      .expect(201);
    expect(draft2.body.status).toBe('PUBLISHED');

    const bundleAfterPub = await request(app.getHttpServer()).get('/api/v1/remote-config/bundle').expect(200);
    expect(bundleAfterPub.body.config.screens.home.title).toBe('Dukan Diwali');

    await request(app.getHttpServer())
      .post(`/api/v1/admin/remote-config/rollback/${rev1Id}`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(201);
    const bundleAfterRollback = await request(app.getHttpServer()).get('/api/v1/remote-config/bundle').expect(200);
    expect(bundleAfterRollback.body.config.screens.home.title).toBe('Dukan Sathi');

    // 3. Dynamic Page Builder: Reject dangerous destination & unknown section; allow valid publish + duplicate
    await request(app.getHttpServer())
      .post('/api/v1/admin/pages')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        slug: 'bad-page',
        title: 'Bad',
        sectionsJson: [{ type: 'button', label: 'XSS', destination: 'javascript:alert(1)' }],
      })
      .expect(400);

    const pageRes = await request(app.getHttpServer())
      .post('/api/v1/admin/pages')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        slug: 'diwali-offer',
        title: 'Diwali Mega Offer',
        pageType: 'OFFER',
        publishNow: true,
        sectionsJson: [
          { type: 'hero', title: 'Save 30%', body: 'Pro subscription offer' },
          { type: 'button', label: 'Subscribe', destination: 'subscription' },
        ],
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/pages/${pageRes.body.id}/duplicate`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(201);

    const livePage = await request(app.getHttpServer()).get('/api/v1/remote-config/pages/diwali-offer').expect(200);
    expect(livePage.body.title).toBe('Diwali Mega Offer');

    // 4. Ads & Placement Safety Policy + City Targeting + Evaluate Endpoint + Real Telemetry
    await request(app.getHttpServer())
      .post('/api/v1/admin/ad-placements')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ slotKey: 'bad_upi', screenKey: 'upi_confirm', position: 'TOP' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/admin/ads')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ title: 'Unsafe Creative', creativeUrl: 'javascript:evil()', status: 'ACTIVE' })
      .expect(400);

    const blockedEval = await request(app.getHttpServer())
      .get('/api/v1/remote-config/ads/evaluate?screen=upi_confirm')
      .expect(200);
    expect(blockedEval.body.blocked).toBe(true);
    expect(blockedEval.body.placements.length).toBe(0);

    const adRes = await request(app.getHttpServer())
      .post('/api/v1/admin/ads')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: 'Upgrade to Pro',
        description: 'Automated WhatsApp invoices',
        ctaLabel: 'Explore',
        destinationTarget: 'subscription',
        targetCitiesJson: ['Pune'],
        status: 'ACTIVE',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/admin/ad-placements')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ slotKey: 'home_top', screenKey: 'home', position: 'TOP', campaignId: adRes.body.id, enabled: true })
      .expect(201);

    const puneEval = await request(app.getHttpServer())
      .get('/api/v1/remote-config/ads/evaluate?screen=home&city=Pune')
      .expect(200);
    expect(puneEval.body.blocked).toBe(false);
    expect(puneEval.body.placements.length).toBe(1);

    const jaipurEval = await request(app.getHttpServer())
      .get('/api/v1/remote-config/ads/evaluate?screen=home&city=Jaipur')
      .expect(200);
    expect(jaipurEval.body.placements.length).toBe(0);

    await request(app.getHttpServer())
      .post('/api/v1/remote-config/telemetry')
      .send({ kind: 'ad', id: adRes.body.id, event: 'impression' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/remote-config/telemetry')
      .send({ kind: 'ad', id: adRes.body.id, event: 'click' })
      .expect(201);

    const adsList = await request(app.getHttpServer())
      .get('/api/v1/admin/ads')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    const updatedAd = adsList.body.find((a: { id: string }) => a.id === adRes.body.id);
    expect(updatedAd.impressions).toBe(1);
    expect(updatedAd.clicks).toBe(1);

    // 5. Theme Studio Publish + Verify Live Bundle
    await request(app.getHttpServer())
      .post('/api/v1/admin/themes')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        name: 'Royal Indigo',
        mode: 'LIGHT',
        publishNow: true,
        tokensJson: { primaryColor: '#4338CA', backgroundColor: '#F8FAFC', fontFamily: 'Hind', cardRadius: 20 },
      })
      .expect(201);
    const bundleThemed = await request(app.getHttpServer()).get('/api/v1/remote-config/bundle').expect(200);
    expect(bundleThemed.body.theme.tokens.primaryColor).toBe('#4338CA');

    // 6. Backend-Enforced Granular RBAC (delegated analyst role can read analytics, CANNOT create banners)
    const roleRes = await request(app.getHttpServer())
      .post('/api/v1/admin/rbac/roles')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ code: 'EXEC_ANALYST', name: 'Executive Analyst', permissions: ['analytics:read', 'export:read'] })
      .expect(201);

    const merchantUser = await prisma.user.findUniqueOrThrow({ where: { email: 'merchant1@dukansathi.in' } });
    await request(app.getHttpServer())
      .post('/api/v1/admin/rbac/assign')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ userId: merchantUser.id, roleId: roleRes.body.id })
      .expect(201);

    const analystLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'merchant1@dukansathi.in', password: 'StrongPassword#123' })
      .expect(201);
    const analystTok = analystLogin.body.accessToken as string;

    await request(app.getHttpServer())
      .get('/api/v1/admin/analytics?days=30')
      .set('Authorization', `Bearer ${analystTok}`)
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/admin/banners')
      .set('Authorization', `Bearer ${analystTok}`)
      .send({ title: 'Unauthorized', body: 'Blocked' })
      .expect(403);

    // 7. Admin Media Library Presign -> Confirm -> Delete + CMS + Notifications + Kill Switch + CSV Export
    const presign = await request(app.getHttpServer())
      .post('/api/v1/admin/media/presign-upload')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ category: 'BANNER', fileName: 'hero.png', contentType: 'image/png', sizeBytes: 1024 })
      .expect(201);
    const confirmed = await request(app.getHttpServer())
      .post('/api/v1/admin/media/confirm')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ key: presign.body.key, fileName: 'hero.png', category: 'BANNER', contentType: 'image/png', sizeBytes: 1024 })
      .expect(201);
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/media/${confirmed.body.id}`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/admin/cms')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ slug: 'help-billing', category: 'HELP', language: 'hi', title: 'बिल कैसे बनाएं', bodyMarkdown: 'नया बिल खोलें।', isPublished: true })
      .expect(201);
    const hiCms = await request(app.getHttpServer()).get('/api/v1/remote-config/cms/help-billing?lang=hi').expect(200);
    expect(hiCms.body.title).toBe('बिल कैसे बनाएं');

    await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ title: 'Unsafe Notif', body: 'Blocked', ctaTarget: 'javascript:alert(1)', publishNow: true })
      .expect(400);

    const notifRes = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: 'New Release',
        body: 'Enjoy faster PDF sharing',
        priority: 'URGENT',
        language: 'hi',
        ctaTarget: '/new-bill',
        targetSegmentJson: { plan: 'FREE' },
        publishNow: true,
      })
      .expect(201);

    const notifFeedHi = await request(app.getHttpServer())
      .get('/api/v1/remote-config/notifications?lang=hi&plan=FREE')
      .expect(200);
    expect(notifFeedHi.body.some((n: { id: string }) => n.id === notifRes.body.id)).toBe(true);

    const notifFeedPro = await request(app.getHttpServer())
      .get('/api/v1/remote-config/notifications?lang=hi&plan=PRO')
      .expect(200);
    expect(notifFeedPro.body.some((n: { id: string }) => n.id === notifRes.body.id)).toBe(false);

    await request(app.getHttpServer())
      .post('/api/v1/remote-config/telemetry')
      .send({ kind: 'notification', id: notifRes.body.id, event: 'click' })
      .expect(201);
    const notifAdmin = await request(app.getHttpServer())
      .get('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    const clickedNotif = notifAdmin.body.find((n: { id: string }) => n.id === notifRes.body.id);
    expect(clickedNotif.clickCount).toBe(1);

    await request(app.getHttpServer())
      .post('/api/v1/admin/features/emergency-kill-switch')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ enabled: true, message: 'Maint window' })
      .expect(201);
    const killBundle = await request(app.getHttpServer()).get('/api/v1/remote-config/bundle').expect(200);
    expect(killBundle.body.config.globalKillSwitch).toBe(true);
    await request(app.getHttpServer())
      .post('/api/v1/admin/features/emergency-kill-switch')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ enabled: false })
      .expect(201);

    const secSum = await request(app.getHttpServer())
      .get('/api/v1/admin/security/summary')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(secSum.body.activeSessions.length).toBeGreaterThan(0);

    const csvRes = await request(app.getHttpServer())
      .get('/api/v1/admin/export/users')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(csvRes.text).toContain('ownera@kirana.in');

    const abRes = await request(app.getHttpServer())
      .get('/api/v1/admin/ads/ab-analytics')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(abRes.body.variantA.impressions).toBeGreaterThanOrEqual(1);
    expect(abRes.body.variantA.ctrPercent).toBeGreaterThan(0);

    const adsCsvRes = await request(app.getHttpServer())
      .get('/api/v1/admin/export/ads')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(adsCsvRes.text).toContain('abVariant');
    expect(adsCsvRes.text).toContain('ctrPercent');

    // F-04 Scheduled Notification Auto-Publisher & Auto-Expiry
    const schedPast = new Date(Date.now() - 10_000).toISOString();
    const expiredPast = new Date(Date.now() - 5_000).toISOString();
    const schedNotif = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ title: 'Scheduled Due', body: 'Auto-published cleanly', scheduledFor: schedPast, publishNow: false })
      .expect(201);
    expect(schedNotif.body.status).toBe('SCHEDULED');

    const expNotif = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: 'Expired Alert',
        body: 'Must not appear',
        targetSegmentJson: { expiresAt: expiredPast },
        publishNow: true,
      })
      .expect(201);

    const feedAfterSched = await request(app.getHttpServer())
      .get('/api/v1/remote-config/notifications?lang=en')
      .expect(200);
    expect(feedAfterSched.body.some((n: { id: string }) => n.id === schedNotif.body.id)).toBe(true);
    expect(feedAfterSched.body.some((n: { id: string }) => n.id === expNotif.body.id)).toBe(false);

    // 8. Stabilization: ETag 304 caching, Diagnostics, Ticket reply/notes isolation, Paginated Admin APIs, RBAC & Analytics time-series
    const bundleWithTag = await request(app.getHttpServer()).get('/api/v1/remote-config/bundle').expect(200);
    const etag = bundleWithTag.headers.etag;
    expect(etag).toBeTruthy();
    await request(app.getHttpServer())
      .get('/api/v1/remote-config/bundle')
      .set('If-None-Match', etag)
      .expect(304);

    // Merchant creates diagnostic + support ticket; Admin adds reply + internalNotes; merchant never sees internalNotes
    const diagRes = await request(app.getHttpServer())
      .post('/api/v1/support/diagnostics')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ internalMessage: 'Null check in printer preview', feature: 'invoice', category: 'ui', appVersion: '8.0.0' })
      .expect(201);
    expect(diagRes.body.errorRefId).toMatch(/^ERR-/);

    const ticketCreated = await request(app.getHttpServer())
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        customerName: 'Rajesh Sharma',
        customerMobile: '9876543210',
        errorRefId: diagRes.body.errorRefId,
        problemDescription: 'Printer did not connect over Bluetooth',
      })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/support/tickets/${ticketCreated.body.id}`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        status: 'WAITING_FOR_CUSTOMER',
        assignedStaff: 'ops@dukansathi.in',
        adminReply: 'Please re-pair printer in Bluetooth settings.',
        internalNotes: 'VIP shopkeeper — monitor closely',
      })
      .expect(200);

    const merchantTickets = await request(app.getHttpServer())
      .get('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    const foundTkt = merchantTickets.body.find((t: { id: string }) => t.id === ticketCreated.body.id);
    expect(foundTkt.adminReply).toBe('Please re-pair printer in Bluetooth settings.');
    expect(foundTkt.internalNotes).toBeUndefined();

    // Server-side pagination + diagnostics + audit-log filters + dailySeries analytics
    const pagedUsers = await request(app.getHttpServer())
      .get('/api/v1/admin/users?page=1&limit=2')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(Array.isArray(pagedUsers.body.items)).toBe(true);
    expect(pagedUsers.body.total).toBeGreaterThanOrEqual(2);
    expect(pagedUsers.body.limit).toBe(2);

    const pagedAudits = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs?page=1&limit=10&entityType=SupportTicket')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(pagedAudits.body.items.some((a: { entityId: string }) => a.entityId === ticketCreated.body.id)).toBe(true);

    const pagedDiag = await request(app.getHttpServer())
      .get('/api/v1/admin/diagnostics?page=1&limit=10&feature=invoice')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(pagedDiag.body.items.some((d: { refId: string }) => d.refId === diagRes.body.errorRefId)).toBe(true);

    const analyticsFull = await request(app.getHttpServer())
      .get('/api/v1/admin/analytics?days=7')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(Array.isArray(analyticsFull.body.dailySeries)).toBe(true);
    expect(analyticsFull.body.dailySeries.length).toBe(7);

    // Granular RBAC check: analyst cannot view diagnostics/whatsapp/backups
    await request(app.getHttpServer())
      .get('/api/v1/admin/diagnostics')
      .set('Authorization', `Bearer ${analystTok}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/admin/whatsapp')
      .set('Authorization', `Bearer ${analystTok}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/admin/backups/status')
      .set('Authorization', `Bearer ${analystTok}`)
      .expect(403);

    // Subscriptions + Coupon integration
    await request(app.getHttpServer())
      .post('/api/v1/admin/plans')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        code: 'PRO',
        name: 'Dukan Sathi Pro',
        monthlyPrice: 399,
        yearlyPrice: 3999,
        trialDays: 14,
        featuresJson: ['Billing', 'Sync'],
        limitsJson: { maxStaff: 10 },
        isActive: true,
      })
      .expect(201);
    const plansResp = await request(app.getHttpServer())
      .get('/api/v1/subscriptions/plans')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(plansResp.body.some((p: { plan: string; pricePerMonth: number }) => p.plan === 'PRO' && p.pricePerMonth === 399)).toBe(true);

    await request(app.getHttpServer())
      .post('/api/v1/admin/coupons')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ code: 'SAVE25', discountType: 'PERCENT', discountValue: 25, applicablePlan: 'PRO', isActive: true })
      .expect(201);
    const couponCheck = await request(app.getHttpServer())
      .post('/api/v1/support/coupons/validate')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ code: 'SAVE25', plan: 'PRO' })
      .expect(201);
    expect(couponCheck.body.discountValue).toBe(25);
  });

  it('6. Real FCM Push Engine: Device Register/Refresh/Unregister, Multi-Device, Plan/Lang Filtering, Retry, Invalid Token Cleanup & Scheduler', async () => {
    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'tok_owner_a' })
      .expect(201);
    const adminTok = adminLogin.body.accessToken as string;

    const ownerBLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'tok_owner_b' })
      .expect(201);
    const ownerBTok = ownerBLogin.body.accessToken as string;

    const analystLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'merchant1@dukansathi.in', password: 'StrongPassword#123' })
      .expect(201);
    const analystTok = analystLogin.body.accessToken as string;

    // 1. Unauthenticated device register rejected
    await request(app.getHttpServer())
      .post('/api/v1/notifications/devices/register')
      .send({ token: 'fcm_token_unauth_1234567890' })
      .expect(401);

    // 2. Owner A registers two Android devices (Hindi multi-device); one has transient error, one stale permanent failure
    const devA1Token = 'fcm_tok_ownerA_device1_valid_99887766';
    const devA2Token = 'fcm_tok_ownerA_device2_stale_11223344';
    const devBToken = 'fcm_tok_ownerB_english_pro_55667788';
    mockFcm.transientTokens.add(devA1Token);
    mockFcm.permanentFailTokens.add(devA2Token);

    const reg1 = await request(app.getHttpServer())
      .post('/api/v1/notifications/devices/register')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ token: devA1Token, platform: 'ANDROID', deviceName: 'Redmi Note 13', language: 'hi', appVersion: '8.0.0' })
      .expect(201);
    expect(reg1.body.tokenMasked).toBe('...99887766');

    // Refresh updates language without creating duplicate row
    await request(app.getHttpServer())
      .post('/api/v1/notifications/devices/register')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ token: devA1Token, platform: 'ANDROID', deviceName: 'Redmi Note 13', language: 'hi', appVersion: '8.0.1' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/notifications/devices/register')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ token: devA2Token, platform: 'ANDROID', deviceName: 'Old Samsung', language: 'hi' })
      .expect(201);

    // Owner B device in English
    await request(app.getHttpServer())
      .post('/api/v1/notifications/devices/register')
      .set('Authorization', `Bearer ${ownerBTok}`)
      .send({ token: devBToken, platform: 'ANDROID', deviceName: 'Pixel B', language: 'en' })
      .expect(201);

    // Owner A lists masked devices only
    const myDevs = await request(app.getHttpServer())
      .get('/api/v1/notifications/devices/mine')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(myDevs.body.length).toBe(2);
    expect(JSON.stringify(myDevs.body)).not.toContain(devA1Token);

    // Ownership check: Owner B cannot unregister Owner A's token
    const crossUnreg = await request(app.getHttpServer())
      .post('/api/v1/notifications/devices/unregister')
      .set('Authorization', `Bearer ${ownerBTok}`)
      .send({ token: devA1Token })
      .expect(201);
    expect(crossUnreg.body.deactivated).toBe(0);

    // Non-authorized analyst CANNOT send mass push
    await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${analystTok}`)
      .send({ title: 'Blocked', body: 'No perm', channel: 'PUSH', publishNow: true })
      .expect(403);

    // 3. Send Now PUSH targeting Hindi FREE shops -> skips English Owner B, retries transient devA1Token to success, deactivates devA2Token
    const pushRes = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: 'Stock Alert Feature',
        body: 'Check low stock items now',
        channel: 'PUSH',
        priority: 'URGENT',
        language: 'hi',
        ctaTarget: '/products',
        targetSegmentJson: { plan: 'FREE' },
        respectQuietHours: false,
        publishNow: true,
      })
      .expect(201);

    expect(pushRes.body.status).toBe('PUBLISHED');
    expect(pushRes.body.dispatchSummary.eligibleDevices).toBe(2);
    expect(pushRes.body.dispatchSummary.sentCount).toBe(1);
    expect(pushRes.body.dispatchSummary.failureCount).toBe(1);
    expect(pushRes.body.dispatchSummary.deactivatedTokens).toBe(1);
    expect(mockFcm.attemptsByToken.get(devA1Token)).toBe(2); // Failed attempt 1, succeeded retry 2

    // Verify stale devA2Token was deactivated automatically
    const devA2Row = await prisma.devicePushToken.findUnique({ where: { token: devA2Token } });
    expect(devA2Row?.isActive).toBe(false);

    // Per-device delivery logs endpoint masks token
    const deliveries = await request(app.getHttpServer())
      .get(`/api/v1/admin/notifications/${pushRes.body.id}/deliveries`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(deliveries.body.length).toBe(2);
    expect(JSON.stringify(deliveries.body)).not.toContain(devA1Token);

    // Retry avoids duplicate sending to already-SENT devA1Token
    const retryRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/notifications/${pushRes.body.id}/retry`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(201);
    expect(retryRes.body.dispatchSummary.skippedDuplicateDevices).toBe(1);
    expect(mockFcm.attemptsByToken.get(devA1Token)).toBe(2);

    // 4. Verify IN_APP/ANNOUNCEMENT never pulls PUSH notifications into /remote-config/notifications
    const inAppFeed = await request(app.getHttpServer())
      .get('/api/v1/remote-config/notifications?lang=hi&plan=FREE')
      .expect(200);
    expect(inAppFeed.body.some((n: { id: string }) => n.id === pushRes.body.id)).toBe(false);

    // 5. Scheduled PUSH dispatches atomically via scheduler service when scheduledFor <= now
    const schedPush = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: 'Scheduled Billing Promo',
        body: 'Tap to open New Bill',
        channel: 'PUSH',
        language: 'en',
        ctaTarget: '/new-bill',
        respectQuietHours: false,
        scheduledFor: new Date(Date.now() - 5000).toISOString(),
        publishNow: false,
      })
      .expect(201);
    expect(schedPush.body.status).toBe('SCHEDULED');

    const pushSvc = app.get(PushNotificationsService);
    const schedResults = await pushSvc.processScheduledPushes();
    expect(schedResults.some((r) => r.notificationId === schedPush.body.id && r.sentCount === 1)).toBe(true);
    expect(mockFcm.sentPayloads.some((p) => p.token === devBToken && p.payload.ctaTarget === '/new-bill')).toBe(true);

    // Unregister own device deactivates cleanly
    const ownUnreg = await request(app.getHttpServer())
      .post('/api/v1/notifications/devices/unregister')
      .set('Authorization', `Bearer ${ownerBTok}`)
      .send({ token: devBToken })
      .expect(201);
    expect(ownUnreg.body.deactivated).toBe(1);
  });

  test('7. Enterprise Notification Suite: Segments, Templates, Personalization, Localization, Rich Actions, Quiet Hours, Opt-Out, Approval, Hold Cancel, QoS Rate Limit & Analytics', async () => {
    mockFcm.ready = true;
    mockFcm.sentPayloads = [];
    mockFcm.transientTokens.clear();
    mockFcm.permanentFailTokens.clear();

    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'tok_owner_a' })
      .expect(201);
    const adminTok = adminLogin.body.accessToken as string;

    const ownerALogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'merchant1@dukansathi.in', password: 'StrongPassword#123' })
      .expect(201);
    const ownerATok = ownerALogin.body.accessToken as string;

    const ownerBLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'tok_owner_b' })
      .expect(201);
    const ownerBTok = ownerBLogin.body.accessToken as string;

    // Update profile names/cities so personalization tokens have distinct real DB values & clear stale Test #6 device rows
    const userA = await prisma.user.findUniqueOrThrow({ where: { email: 'merchant1@dukansathi.in' } });
    const userB = await prisma.user.findUniqueOrThrow({ where: { id: ownerBLogin.body.user.id } });
    await prisma.devicePushToken.updateMany({ data: { isActive: false } });
    await prisma.user.update({ where: { id: userA.id }, data: { firstName: 'Ramesh', notifyMarketing: true } });
    await prisma.user.update({ where: { id: userB.id }, data: { firstName: 'Suresh', notifyMarketing: true } });

    const tokDelhiHi = 'fcm_ent_delhi_hi_user_a_000111222333';
    const tokMumbaiEn = 'fcm_ent_mumbai_en_user_b_000111222444';

    await request(app.getHttpServer())
      .post('/api/v1/notifications/devices/register')
      .set('Authorization', `Bearer ${ownerATok}`)
      .send({ token: tokDelhiHi, platform: 'ANDROID', language: 'hi', timezone: 'Asia/Kolkata', city: 'Delhi' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/notifications/devices/register')
      .set('Authorization', `Bearer ${ownerBTok}`)
      .send({ token: tokMumbaiEn, platform: 'ANDROID', language: 'en', timezone: 'Asia/Kolkata', city: 'Mumbai' })
      .expect(201);

    // 1. Multi-dimensional Segment creation + Reach estimator
    const segRes = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications/segments')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        name: 'Delhi Hindi Merchants',
        rulesJson: { city: 'Delhi', languages: ['hi'] },
      })
      .expect(201);

    const previewRes = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications/segments/preview')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ rulesJson: segRes.body.rulesJson, category: 'MARKETING' })
      .expect(201);
    expect(previewRes.body.eligibleDevices).toBe(1);
    expect(previewRes.body.eligibleUsers).toBe(1);

    // 2. Template creation + Save + Personalization + Localization + Rich Image & 2 Action Buttons
    const tplRes = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications/templates')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        name: 'Festive Promo Template',
        category: 'MARKETING',
        titleTemplate: 'Hello {{FirstName}}!',
        bodyTemplate: 'Offer live for {{City}}',
        imageUrl: 'https://cdn.example.com/offer.png',
        actionsJson: [
          { label: 'New Bill', destination: '/new-bill' },
          { label: 'Plans', destination: '/subscription' },
        ],
        translationsJson: {
          hi: { title: 'नमस्ते {{FirstName}}!', body: '{{City}} में ऑफर चालू है' },
        },
      })
      .expect(201);

    const campaignRes = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: tplRes.body.titleTemplate,
        body: tplRes.body.bodyTemplate,
        channel: 'PUSH',
        category: 'MARKETING',
        priority: 'NORMAL',
        imageUrl: tplRes.body.imageUrl,
        actionsJson: tplRes.body.actionsJson,
        translationsJson: tplRes.body.translationsJson,
        segmentId: segRes.body.id,
        templateId: tplRes.body.id,
        respectQuietHours: false,
        syncInApp: true,
        abEnabled: true,
        abVariantBTitle: 'Variant B {{FirstName}}',
        abVariantBBody: 'Variant B Body {{City}}',
        abSplitPercent: 90, // Force A on index 0 cleanly within @Max(90) validation
        publishNow: true,
      })
      .expect(201);

    expect(campaignRes.body.dispatchSummary.sentCount).toBe(1);
    const delhiDelivery = mockFcm.sentPayloads.find((p) => p.token === tokDelhiHi);
    expect(delhiDelivery).toBeDefined();
    expect(delhiDelivery?.payload.title).toBe('नमस्ते Ramesh!');
    expect(delhiDelivery?.payload.body).toBe('Delhi में ऑफर चालू है');
    expect(delhiDelivery?.payload.imageUrl).toBe('https://cdn.example.com/offer.png');
    expect(delhiDelivery?.payload.actions?.length).toBe(2);
    expect(mockFcm.sentPayloads.some((p) => p.token === tokMumbaiEn)).toBe(false);

    // Unified In-App Sync surfaces syncInApp PUSH notification in remote-config bundle (localized to hi)
    const bundleAfterSync = await request(app.getHttpServer())
      .get('/api/v1/remote-config/bundle?lang=hi')
      .expect(200);
    const syncedItem = bundleAfterSync.body.notifications.find((n: { id: string }) => n.id === campaignRes.body.id);
    expect(syncedItem).toBeDefined();
    expect(syncedItem.title).toBe('नमस्ते {{FirstName}}!');

    // 3. Real Engagement Telemetry (DELIVERED -> OPENED -> CLICKED) + Analytics + CSV Export
    await request(app.getHttpServer())
      .post('/api/v1/notifications/events')
      .set('Authorization', `Bearer ${ownerATok}`)
      .send({ notificationId: campaignRes.body.id, event: 'DELIVERED', deviceToken: tokDelhiHi })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/notifications/events')
      .set('Authorization', `Bearer ${ownerATok}`)
      .send({ notificationId: campaignRes.body.id, event: 'CLICKED', deviceToken: tokDelhiHi })
      .expect(201);

    const analyticsRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/notifications/${campaignRes.body.id}/analytics`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(analyticsRes.body.overall.sent).toBe(1);
    expect(analyticsRes.body.overall.opened).toBe(1);
    expect(analyticsRes.body.overall.clicked).toBe(1);
    expect(analyticsRes.body.overall.openRatePct).toBe(100);
    expect(analyticsRes.body.overall.ctrPct).toBe(100);

    const csvRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/notifications/${campaignRes.body.id}/export.csv`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(csvRes.text).toContain('TokenMasked');
    expect(csvRes.text).toContain('CLICKED');

    // 4. Test Mode dispatches ONLY to specified test user
    mockFcm.sentPayloads = [];
    const testSend = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications/test-send')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ title: 'Test Ping {{FirstName}}', body: 'Preview test', targetEmail: userB.email! })
      .expect(201);
    expect(testSend.body.testedDevices).toBe(1);
    expect(testSend.body.sent).toBe(1);
    expect(mockFcm.sentPayloads.length).toBe(1);
    expect(mockFcm.sentPayloads[0].token).toBe(tokMumbaiEn);
    expect(mockFcm.sentPayloads[0].payload.title).toBe('Test Ping Suresh');

    // 5. User Opt-Out Preferences block MARKETING pushes while allowing ALERTS
    await request(app.getHttpServer())
      .patch('/api/v1/notifications/preferences')
      .set('Authorization', `Bearer ${ownerBTok}`)
      .send({ notifyMarketing: false, notifyAlerts: true })
      .expect(200);

    mockFcm.sentPayloads = [];
    const optedOutCampaign = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: 'Marketing Blast',
        body: 'Should skip opted out Mumbai user',
        channel: 'PUSH',
        category: 'MARKETING',
        targetSegmentJson: { userEmail: userB.email! },
        respectQuietHours: false,
        publishNow: true,
      })
      .expect(201);
    expect(optedOutCampaign.body.dispatchSummary.eligibleDevices).toBe(0);
    expect(optedOutCampaign.body.dispatchSummary.optedOutExcluded).toBe(1);
    expect(mockFcm.sentPayloads.length).toBe(0);

    // 6. Quiet Hours blocks immediate send inside active window [0..24? No: specify window covering current IST hour!]
    const nowLocalHour = Number(
      new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23' }).format(new Date()),
    ) % 24;
    const quietRes = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: 'Quiet Deferred',
        body: 'Waits for morning',
        channel: 'PUSH',
        category: 'ALERTS',
        respectQuietHours: true,
        quietStartHour: nowLocalHour,
        quietEndHour: (nowLocalHour + 2) % 24,
        targetSegmentJson: { userEmail: userB.email! },
        publishNow: true,
      })
      .expect(201);
    expect(quietRes.body.dispatchSummary.deferredQuietDevices).toBe(1);
    expect(quietRes.body.dispatchSummary.sentCount).toBe(0);
    expect(quietRes.body.status).toBe('SCHEDULED');

    // 7. 30-second Undo Hold + Cancel prevents dispatch
    const holdRes = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: 'Accidental Campaign',
        body: 'Undo me!',
        channel: 'PUSH',
        holdSeconds: 30,
        publishNow: true,
      })
      .expect(201);
    expect(holdRes.body.status).toBe('HOLD');
    await request(app.getHttpServer())
      .post(`/api/v1/admin/notifications/${holdRes.body.id}/cancel`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(201);
    const cancelledRow = await prisma.adminNotification.findUniqueOrThrow({ where: { id: holdRes.body.id } });
    expect(cancelledRow.status).toBe('CANCELLED');

    // 8. Approval Workflow: Marketing Manager without notifications:approve submitting URGENT enters PENDING_APPROVAL, Super Admin approves
    const mktRole = await request(app.getHttpServer())
      .post('/api/v1/admin/rbac/roles')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ code: 'JR_MARKETER', name: 'Junior Marketer', permissions: ['analytics:read', 'notifications:publish'] })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/admin/rbac/assign')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ userId: userA.id, roleId: mktRole.body.id })
      .expect(201);
    const jrLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'merchant1@dukansathi.in', password: 'StrongPassword#123' })
      .expect(201);
    const jrTok = jrLogin.body.accessToken as string;

    const pendingUrgent = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${jrTok}`)
      .send({
        title: 'Urgent Maintenance',
        body: 'Needs super admin approval',
        channel: 'PUSH',
        category: 'ALERTS',
        priority: 'URGENT',
        respectQuietHours: false,
        targetSegmentJson: { userEmail: userB.email! },
        publishNow: true,
      })
      .expect(201);
    expect(pendingUrgent.body.approvalStatus).toBe('PENDING_APPROVAL');
    expect(pendingUrgent.body.status).toBe('PENDING_APPROVAL');

    // Junior marketer CANNOT approve their own urgent push
    await request(app.getHttpServer())
      .post(`/api/v1/admin/notifications/${pendingUrgent.body.id}/approve`)
      .set('Authorization', `Bearer ${jrTok}`)
      .expect(403);

    // Super Admin approves & dispatches
    const approved = await request(app.getHttpServer())
      .post(`/api/v1/admin/notifications/${pendingUrgent.body.id}/approve`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(201);
    expect(approved.body.approvalStatus).toBe('APPROVED');
    expect(approved.body.dispatchSummary.sentCount).toBe(1);

    // 9. QoS Rate Limiting enforces maxPerHour cleanly
    await request(app.getHttpServer())
      .put('/api/v1/admin/notifications/settings')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ maxPerHour: 1, maxCampaignsPerHour: 100 })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: 'Rate Limit Blocked',
        body: 'Should hit hourly cap',
        channel: 'PUSH',
        category: 'ALERTS',
        respectQuietHours: false,
        targetSegmentJson: { userEmail: userB.email! },
        publishNow: true,
      })
      .expect(400);

    // Restore sensible default rate settings
    await request(app.getHttpServer())
      .put('/api/v1/admin/notifications/settings')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ maxPerHour: 1000, maxCampaignsPerHour: 10 })
      .expect(200);
  });

  test('8. Notification Image Upload (JPG/PNG), Public CORS Streaming, Private Asset Guard, URL Validation & Image Render Audit', async () => {
    mockFcm.ready = true;
    mockFcm.sentPayloads = [];

    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'tok_owner_a' })
      .expect(201);
    const adminTok = adminLogin.body.accessToken as string;

    const ownerBLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'tok_owner_b' })
      .expect(201);
    const ownerBTok = ownerBLogin.body.accessToken as string;
    const ownerBUser = await prisma.user.findUniqueOrThrow({ where: { id: ownerBLogin.body.user.id } });

    await prisma.devicePushToken.updateMany({ data: { isActive: false } });
    const tokImgDev = 'fcm_img_audit_device_000111222555';
    await request(app.getHttpServer())
      .post('/api/v1/notifications/devices/register')
      .set('Authorization', `Bearer ${ownerBTok}`)
      .send({ token: tokImgDev, platform: 'ANDROID', language: 'en', timezone: 'Asia/Kolkata', city: 'Pune' })
      .expect(201);

    // 1. Upload valid JPEG -> stored in S3 & streamed publicly via /public/media/:id.jpg with Cross-Origin headers
    const fakeJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0]);
    const jpgUp = await request(app.getHttpServer())
      .post('/api/v1/admin/media/upload-base64')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        category: 'NOTIFICATION_IMAGE',
        fileName: 'promo.jpg',
        contentType: 'image/jpeg',
        base64Data: fakeJpg.toString('base64'),
      })
      .expect(201);
    expect(jpgUp.body.publicUrl).toContain('/public/media/');

    const publicJpgRes = await request(app.getHttpServer())
      .get(`/api/v1/public/media/${jpgUp.body.id}.jpg`)
      .expect(200);
    expect(publicJpgRes.headers['content-type']).toContain('image/jpeg');
    expect(publicJpgRes.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(Buffer.compare(Buffer.from(publicJpgRes.body), fakeJpg)).toBe(0);

    // 2. Upload valid PNG + verify bad magic bytes rejected cleanly
    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
    const pngUp = await request(app.getHttpServer())
      .post('/api/v1/admin/media/upload-base64')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        category: 'NOTIFICATION_IMAGE',
        fileName: 'banner.png',
        contentType: 'image/png',
        base64Data: fakePng.toString('base64'),
      })
      .expect(201);
    expect(pngUp.body.publicUrl).toContain('.png');

    await request(app.getHttpServer())
      .post('/api/v1/admin/media/upload-base64')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        category: 'NOTIFICATION_IMAGE',
        fileName: 'corrupt.png',
        contentType: 'image/png',
        base64Data: Buffer.from('not-a-valid-png-file-at-all').toString('base64'),
      })
      .expect(400);

    // 3. Private DOC assets are NEVER exposed on /public/media/:id
    const privateDoc = await prisma.mediaAsset.create({
      data: {
        key: 'admin-media/doc/secret.pdf',
        bucket: 'dukan-sathi-test-bucket',
        fileName: 'secret.pdf',
        category: 'DOC',
        contentType: 'application/pdf',
      },
    });
    await request(app.getHttpServer()).get(`/api/v1/public/media/${privateDoc.id}`).expect(403);

    // 4. URL Validator rejects non-HTTPS and private/local IPs cleanly
    const badHttp = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications/validate-image')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ url: 'http://example.com/banner.jpg' })
      .expect(201);
    expect(badHttp.body.valid).toBe(false);

    const badLocal = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications/validate-image')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ url: 'https://127.0.0.1/secret.png' })
      .expect(201);
    expect(badLocal.body.valid).toBe(false);

    // 5. Image Push dispatches public HTTPS imageUrl -> audit initially shows FCM_ACCEPTED (NOT yet device RENDERED)
    const prodImgUrl = `https://dukan-sathi-api.ds-worker-proxy.workers.dev/api/v1/public/media/${jpgUp.body.id}.jpg`;
    const imgPush = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: 'Big Sale Image',
        body: 'Tap to claim!',
        channel: 'PUSH',
        category: 'ALERTS',
        imageUrl: prodImgUrl,
        respectQuietHours: false,
        targetSegmentJson: { userEmail: ownerBUser.email! },
        publishNow: true,
      })
      .expect(201);
    expect(mockFcm.sentPayloads.length).toBe(1);
    expect(mockFcm.sentPayloads[0].payload.imageUrl).toBe(prodImgUrl);

    const auditAccepted = await request(app.getHttpServer())
      .get(`/api/v1/admin/notifications/${imgPush.body.id}/deliveries`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(auditAccepted.body[0].imageUrl).toBe(prodImgUrl);
    expect(auditAccepted.body[0].imageStatus).toBe('FCM_ACCEPTED');

    // Device reports IMAGE_FAILED -> audit logs exact failure reason
    await request(app.getHttpServer())
      .post('/api/v1/notifications/events')
      .set('Authorization', `Bearer ${ownerBTok}`)
      .send({ notificationId: imgPush.body.id, event: 'IMAGE_FAILED', deviceToken: tokImgDev, imageError: 'Timeout 6s' })
      .expect(201);
    const auditFailed = await request(app.getHttpServer())
      .get(`/api/v1/admin/notifications/${imgPush.body.id}/deliveries`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(auditFailed.body[0].imageStatus).toBe('FAILED');
    expect(auditFailed.body[0].imageError).toBe('Timeout 6s');

    // Device reports IMAGE_RENDERED -> audit updates cleanly to RENDERED
    await request(app.getHttpServer())
      .post('/api/v1/notifications/events')
      .set('Authorization', `Bearer ${ownerBTok}`)
      .send({ notificationId: imgPush.body.id, event: 'IMAGE_RENDERED', deviceToken: tokImgDev })
      .expect(201);
    const auditRendered = await request(app.getHttpServer())
      .get(`/api/v1/admin/notifications/${imgPush.body.id}/deliveries`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(auditRendered.body[0].imageStatus).toBe('RENDERED');
    expect(auditRendered.body[0].imageError).toBe('');

    // 6. Text-only notification continues to work with imageStatus=NONE
    const textPush = await request(app.getHttpServer())
      .post('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: 'Text Only Alert',
        body: 'No image attached',
        channel: 'PUSH',
        category: 'ALERTS',
        respectQuietHours: false,
        targetSegmentJson: { userEmail: ownerBUser.email! },
        publishNow: true,
      })
      .expect(201);
    const textAudit = await request(app.getHttpServer())
      .get(`/api/v1/admin/notifications/${textPush.body.id}/deliveries`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(textAudit.body[0].imageStatus).toBe('NONE');
    expect(textAudit.body[0].imageUrl).toBe('');
  });

  test('9. Banner Slider, GIF/MP4 Media Safe-Delete, Campaigns, Master Ad Switch, Dynamic GIF Icons & Analytics', async () => {
    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'tok_owner_a' })
      .expect(201);
    const adminTok = adminLogin.body.accessToken as string;

    // 1. Upload GIF & MP4 media assets and test duplicate warning + Range header playback
    const gif1x1 = Buffer.from(
      'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      'base64',
    );
    const gifUp = await request(app.getHttpServer())
      .post('/api/v1/admin/media/upload-base64')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        category: 'ICON',
        fileName: 'sparkle_icon.gif',
        contentType: 'image/gif',
        base64Data: gif1x1.toString('base64'),
        widthPx: 36,
        heightPx: 36,
      })
      .expect(201);
    expect(gifUp.body.publicUrl).toContain(`/public/media/${gifUp.body.id}.gif`);

    const mp4Fake = Buffer.concat([
      Buffer.from([0x00, 0x00, 0x00, 0x18]),
      Buffer.from('ftypmp42', 'ascii'),
      Buffer.from([0, 0, 0, 0, 0x6d, 0x70, 0x34, 0x32, 0x01, 0x02, 0x03, 0x04]),
    ]);
    const mp4Up = await request(app.getHttpServer())
      .post('/api/v1/admin/media/upload-base64')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        category: 'VIDEO',
        fileName: 'promo_video.mp4',
        contentType: 'video/mp4',
        base64Data: mp4Fake.toString('base64'),
      })
      .expect(201);
    expect(mp4Up.body.publicUrl).toContain(`/public/media/${mp4Up.body.id}.mp4`);

    // Public media serves MP4 with 206 Partial Content when Range header is provided
    const rangeRes = await request(app.getHttpServer())
      .get(`/api/v1/public/media/${mp4Up.body.id}.mp4`)
      .set('Range', 'bytes=0-7')
      .expect(206);
    expect(rangeRes.headers['accept-ranges']).toBe('bytes');
    expect(rangeRes.headers['content-range']).toMatch(/^bytes 0-7\/\d+$/);

    // 2. Rename media asset cleanly
    const renamed = await request(app.getHttpServer())
      .patch(`/api/v1/admin/media/${gifUp.body.id}`)
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ title: 'Diwali Sparkle Icon' })
      .expect(200);
    expect(renamed.body.title).toBe('Diwali Sparkle Icon');

    // 3. Assign GIF to Dynamic Icon Manager, verify bundle + history + restore
    const prodGifUrl = `https://dukan-sathi-api.ds-worker-proxy.workers.dev/api/v1/public/media/${gifUp.body.id}.gif`;
    const prodMp4Url = `https://dukan-sathi-api.ds-worker-proxy.workers.dev/api/v1/public/media/${mp4Up.body.id}.mp4`;
    await request(app.getHttpServer())
      .put('/api/v1/admin/icons/tile_new_bill')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        assetId: gifUp.body.id,
        mediaUrl: prodGifUrl,
        mediaType: 'GIF',
        widthDp: 36,
        heightDp: 36,
        animationEnabled: true,
        displayMode: 'CIRCLE',
        sizeBytes: gifUp.body.sizeBytes,
      })
      .expect(200);

    const iconHist = await request(app.getHttpServer())
      .get('/api/v1/admin/icons/tile_new_bill/history')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(iconHist.body.length).toBeGreaterThanOrEqual(1);

    // Deleting GIF asset while referenced by DynamicIcon MUST fail with 409 Conflict
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/media/${gifUp.body.id}`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(409);

    // 4. Create Marketing Campaign, Banner, Reorder, Slider Config & MP4 Ad
    const camp = await request(app.getHttpServer())
      .post('/api/v1/admin/campaigns')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ name: 'Monsoon Mega Offer', description: 'Festive rollout', abTestingEnabled: true })
      .expect(201);

    const ban1 = await request(app.getHttpServer())
      .post('/api/v1/admin/banners')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: 'First Slide',
        body: 'Slide 1 body',
        placement: 'HOME_CAROUSEL',
        mediaType: 'MP4',
        fitMode: 'CONTAIN',
        showTextOverlay: false,
        imageUrl: prodMp4Url,
        ctaTarget: '/products',
        campaignId: camp.body.id,
        status: 'PUBLISHED',
        isActive: true,
      })
      .expect(201);

    const dup = await request(app.getHttpServer())
      .post(`/api/v1/admin/banners/${ban1.body.id}/duplicate`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(201);
    expect(dup.body.status).toBe('DRAFT');

    await request(app.getHttpServer())
      .post('/api/v1/admin/banners/reorder')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ orderedIds: [ban1.body.id, dup.body.id] })
      .expect(201);

    await request(app.getHttpServer())
      .put('/api/v1/admin/banners/slider-config')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ showHomeSlider: true, slideDurationMs: 3500, transitionAnimation: 'fade', heightDp: 130 })
      .expect(200);

    // 5. Public bundle contains sliderConfig, dynamicIcons, campaigns, and active banners
    const pubBundle = await request(app.getHttpServer())
      .get('/api/v1/remote-config/bundle?lang=en&plan=FREE')
      .expect(200);
    expect(pubBundle.body.sliderConfig.slideDurationMs).toBe(3500);
    expect(pubBundle.body.sliderConfig.transitionAnimation).toBe('fade');
    expect(pubBundle.body.sliderConfig.recommendedWidthPx).toBe(960);
    expect(pubBundle.body.sliderConfig.recommendedHeightPx).toBe(360);
    expect(pubBundle.body.sliderConfig.aspectRatio).toBe('8:3');
    expect(pubBundle.body.dynamicIcons.some((ic: { iconKey: string; mediaType: string }) => ic.iconKey === 'tile_new_bill' && ic.mediaType === 'GIF')).toBe(true);
    const fetchedBan = pubBundle.body.banners.find((b: { id: string }) => b.id === ban1.body.id);
    expect(fetchedBan).toBeDefined();
    expect(fetchedBan.fitMode).toBe('CONTAIN');
    expect(fetchedBan.showTextOverlay).toBe(false);

    // 6. Master Ad Switch toggles global ads visibility without deleting placement
    const adRec = await request(app.getHttpServer())
      .post('/api/v1/admin/ads')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        title: 'Managed Home Ad',
        description: 'Upgrade Pro',
        format: 'HORIZONTAL_BANNER',
        sourceType: 'INTERNAL',
        cooldownSeconds: 60,
        dismissible: true,
        status: 'ACTIVE',
      })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/admin/ad-placements')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ slotKey: 'home_below_summary', screenKey: 'home', position: 'INLINE', campaignId: adRec.body.id, enabled: true })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/admin/ads/master-switch')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ enabled: false })
      .expect(201);
    const swState = await request(app.getHttpServer())
      .get('/api/v1/admin/ads/master-switch')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(swState.body.enabled).toBe(false);

    // Restore Master Switch back on
    await request(app.getHttpServer())
      .post('/api/v1/admin/ads/master-switch')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({ enabled: true })
      .expect(201);

    // 7. Record telemetry (impression, click, media_error) and verify Date-Range Media Analytics
    await request(app.getHttpServer())
      .post('/api/v1/remote-config/telemetry')
      .send({ kind: 'banner', id: ban1.body.id, event: 'impression', placementKey: 'HOME_CAROUSEL', campaignId: camp.body.id })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/remote-config/telemetry')
      .send({ kind: 'banner', id: ban1.body.id, event: 'media_error', placementKey: 'HOME_CAROUSEL', campaignId: camp.body.id })
      .expect(201);

    const todayStr = new Date().toISOString().slice(0, 10);
    const mediaAnalytics = await request(app.getHttpServer())
      .get(`/api/v1/admin/media-analytics?from=${todayStr}&to=${todayStr}`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);
    expect(mediaAnalytics.body.summary.bannerImpressions).toBeGreaterThanOrEqual(1);
    expect(mediaAnalytics.body.summary.mediaErrors).toBeGreaterThanOrEqual(1);

    // 8. Restore original icon unlinks GIF asset so delete now succeeds cleanly!
    await request(app.getHttpServer())
      .post('/api/v1/admin/icons/tile_new_bill/restore')
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(201);
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/media/${gifUp.body.id}`)
      .set('Authorization', `Bearer ${adminTok}`)
      .expect(200);

    // 9. Creating a new custom future icon slot assigns full 56x56 slot defaults & rejects duplicates
    const newIconRes = await request(app.getHttpServer())
      .post('/api/v1/admin/icons')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        iconKey: 'tile_future_gst',
        label: 'Home Tile: Future GST Filing',
        groupName: 'QUICK_ACTION',
        defaultIconName: 'auto_awesome',
      })
      .expect(201);
    expect(newIconRes.body.widthDp).toBe(56);
    expect(newIconRes.body.heightDp).toBe(56);

    await request(app.getHttpServer())
      .post('/api/v1/admin/icons')
      .set('Authorization', `Bearer ${adminTok}`)
      .send({
        iconKey: 'tile_future_gst',
        label: 'Duplicate Slot',
        groupName: 'QUICK_ACTION',
      })
      .expect(409);
  });
});
