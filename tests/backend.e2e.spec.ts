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
  async getUploadUrl(bucket: string, key: string, contentType: string) {
    return `https://${bucket}.s3.ap-south-1.amazonaws.com/${key}?upload=1&ct=${encodeURIComponent(contentType)}`;
  }
  async getDownloadUrl(bucket: string, key: string) {
    return `https://${bucket}.s3.ap-south-1.amazonaws.com/${key}?download=1`;
  }
  async deleteObject() {}
}

describe('Dukan Sathi Production Backend (PostgreSQL Disposable DB)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const mockGoogle = new MockGoogleVerifier();
  const mockFirebase = new MockFirebaseVerifier();
  const mockS3 = new MockS3Signer();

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
});
