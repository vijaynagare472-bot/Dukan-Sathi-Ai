import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';

export interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
  status: string;
}

@Injectable()
export class RazorpayService {
  private readonly logger = new Logger(RazorpayService.name);
  private readonly keyId: string | undefined;
  private readonly keySecret: string | undefined;
  private readonly webhookSecret: string | undefined;

  constructor(config: ConfigService) {
    this.keyId = config.get<string>('RAZORPAY_KEY_ID');
    this.keySecret = config.get<string>('RAZORPAY_KEY_SECRET');
    this.webhookSecret = config.get<string>('RAZORPAY_WEBHOOK_SECRET');
  }

  get enabled(): boolean {
    return !!this.keyId && !!this.keySecret;
  }

  get publicKeyId(): string | undefined {
    return this.keyId;
  }

  private authHeader(): string {
    return `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}`;
  }

  async createOrder(amountInRupees: number, receipt: string): Promise<RazorpayOrder> {
    if (!this.enabled) throw new Error('Razorpay not configured');
    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: this.authHeader() },
      body: JSON.stringify({
        amount: Math.round(amountInRupees * 100),
        currency: 'INR',
        receipt,
      }),
    });
    if (!response.ok) {
      const body = await response.text();
      this.logger.warn(`Razorpay order failed ${response.status}: ${body.slice(0, 200)}`);
      throw new Error('Razorpay order creation failed');
    }
    return (await response.json()) as RazorpayOrder;
  }

  verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean {
    if (!this.keySecret) return false;
    const expected = crypto
      .createHmac('sha256', this.keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
    } catch {
      return false;
    }
  }

  verifyWebhookSignature(rawBody: Buffer | string, signature: string | undefined): boolean {
    if (!this.webhookSecret || !signature) return false;
    const expected = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(rawBody)
      .digest('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
    } catch {
      return false;
    }
  }

  async refundPayment(paymentId: string, amountInRupees: number, notes: Record<string, string> = {}): Promise<{ id: string; status: string }> {
    if (!this.enabled) throw new Error('Razorpay not configured');
    const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: this.authHeader() },
      body: JSON.stringify({
        amount: Math.round(amountInRupees * 100),
        speed: 'normal',
        notes,
      }),
    });
    if (!response.ok) {
      const body = await response.text();
      this.logger.warn(`Razorpay refund failed ${response.status}: ${body.slice(0, 200)}`);
      throw new Error('Razorpay refund failed');
    }
    return (await response.json()) as { id: string; status: string };
  }
}
