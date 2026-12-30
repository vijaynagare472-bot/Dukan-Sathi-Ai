import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { BadRequestException, ForbiddenException, Injectable, Module, NotFoundException } from '@nestjs/common';
import { IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import { AuditService } from '../common/audit/audit.service';
import { RazorpayService } from './razorpay.service';

export const PLAN_PRICES: Record<string, number> = {
  FREE: 0,
  STARTER: 199,
  PRO: 499,
  PREMIUM_AI: 999,
};

export class CheckoutDto {
  @IsEnum(['STARTER', 'PRO', 'PREMIUM_AI', 'ENTERPRISE'])
  plan: string;

  @IsOptional()
  @IsEnum(['MONTHLY', 'YEARLY'])
  billingCycle?: 'MONTHLY' | 'YEARLY';

  @IsOptional()
  @IsString()
  couponCode?: string;
}

export class VerifyDto {
  @IsString()
  razorpayOrderId: string;

  @IsString()
  razorpayPaymentId: string;

  @IsString()
  @MinLength(10)
  razorpaySignature: string;
}

@Injectable()
export class SubscriptionsService {
  private adWebhookHandler?: (orderId: string, paymentId?: string, failed?: boolean) => Promise<boolean>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly razorpay: RazorpayService,
    private readonly audit: AuditService,
  ) {}

  registerAdWebhook(handler: (orderId: string, paymentId?: string, failed?: boolean) => Promise<boolean>) {
    this.adWebhookHandler = handler;
  }

  async plans() {
    const configured = await this.prisma.subscriptionPlanConfig.findMany({
      where: { isActive: true },
      orderBy: { monthlyPrice: 'asc' },
    });
    if (configured.length > 0) {
      return configured.map((p) => ({
        plan: p.code,
        name: p.name,
        description: p.description,
        pricePerMonth: Number(p.monthlyPrice),
        pricePerYear: Number(p.yearlyPrice),
        trialDays: p.trialDays,
        features: p.featuresJson,
        limits: p.limitsJson,
      }));
    }
    return Object.entries(PLAN_PRICES).map(([plan, price]) => ({
      plan,
      name: plan,
      pricePerMonth: price,
      pricePerYear: price * 10,
      trialDays: plan === 'FREE' ? 0 : 14,
      aiMessagesPerDay: { FREE: 20, STARTER: 100, PRO: 300, PREMIUM_AI: 1000, ENTERPRISE: null }[plan] ?? null,
    }));
  }

  async current(businessId: string) {
    return this.prisma.subscription.findFirst({
      where: { businessId, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async checkout(user: AuthenticatedUser, dto: CheckoutDto) {
    const planCfg = await this.prisma.subscriptionPlanConfig.findUnique({ where: { code: dto.plan } });
    const isYearly = dto.billingCycle === 'YEARLY';
    const basePrice = planCfg
      ? Number(isYearly ? planCfg.yearlyPrice : planCfg.monthlyPrice)
      : (isYearly ? (PLAN_PRICES[dto.plan] ?? 0) * 10 : (PLAN_PRICES[dto.plan] ?? 0));
    if (!basePrice || basePrice <= 0) throw new BadRequestException('Invalid plan');

    let discountAmount = 0;
    let appliedCoupon: string | undefined;
    if (dto.couponCode?.trim()) {
      const code = dto.couponCode.trim().toUpperCase();
      const coupon = await this.prisma.coupon.findUnique({ where: { code } });
      if (!coupon || !coupon.isActive) throw new BadRequestException('Coupon not found or inactive');
      if (coupon.expiresAt && coupon.expiresAt < new Date()) throw new BadRequestException('Coupon has expired');
      if (coupon.usedCount >= coupon.maxUses) throw new BadRequestException('Coupon usage limit reached');
      if (coupon.applicablePlan && coupon.applicablePlan !== dto.plan) {
        throw new BadRequestException(`Coupon applies only to ${coupon.applicablePlan} plan`);
      }
      const val = Number(coupon.discountValue);
      discountAmount = coupon.discountType === 'PERCENT' ? Number(((basePrice * val) / 100).toFixed(2)) : val;
      discountAmount = Math.min(discountAmount, Math.max(0, basePrice - 1));
      appliedCoupon = coupon.code;
    }

    const finalPrice = Math.max(1, Number((basePrice - discountAmount).toFixed(2)));

    const current = await this.current(user.businessId);
    if (current?.plan === dto.plan && current.status === 'ACTIVE') {
      throw new BadRequestException('Already on this plan');
    }

    if (!this.razorpay.enabled) {
      throw new ForbiddenException('Razorpay not configured (set RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)');
    }

    const order = await this.razorpay.createOrder(finalPrice, `sub_${user.businessId.slice(-8)}_${Date.now()}`);
    const record = await this.prisma.paymentRecord.create({
      data: {
        businessId: user.businessId,
        razorpayOrderId: order.id,
        couponCode: appliedCoupon,
        discountAmount,
        amount: finalPrice,
        currency: 'INR',
        status: 'CREATED',
      },
    });

    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'CREATE',
      entityType: 'PaymentRecord',
      entityId: record.id,
      after: { plan: dto.plan, orderId: order.id, amount: finalPrice, couponCode: appliedCoupon, discountAmount },
    });

    return {
      orderId: order.id,
      amount: order.amount,
      basePrice,
      discountAmount,
      finalPrice,
      couponCode: appliedCoupon,
      currency: order.currency,
      keyId: this.razorpay.publicKeyId,
      plan: dto.plan,
    };
  }

  async verify(user: AuthenticatedUser, dto: VerifyDto) {
    const valid = this.razorpay.verifyPaymentSignature(dto.razorpayOrderId, dto.razorpayPaymentId, dto.razorpaySignature);
    if (!valid) throw new BadRequestException('Invalid payment signature');

    const record = await this.prisma.paymentRecord.findFirst({
      where: { businessId: user.businessId, razorpayOrderId: dto.razorpayOrderId },
    });
    if (!record) throw new NotFoundException('Payment record not found');

    const planAmount = Number(record.amount);
    const grossAmount = planAmount + Number(record.discountAmount ?? 0);
    const dbPlans = await this.prisma.subscriptionPlanConfig.findMany({ where: { isActive: true } });
    const matchedCfg = dbPlans.find(
      (p) => Math.abs(Number(p.monthlyPrice) - grossAmount) < 1 || Math.abs(Number(p.yearlyPrice) - grossAmount) < 1,
    );
    const plan = matchedCfg?.code ?? (Object.entries(PLAN_PRICES).find(([, p]) => Math.abs(p - grossAmount) < 1)?.[0] ?? 'STARTER');
    const isYearly = matchedCfg ? Math.abs(Number(matchedCfg.yearlyPrice) - grossAmount) < 1 : false;
    const now = new Date();
    const endsAt = new Date(now);
    if (isYearly) {
      endsAt.setFullYear(endsAt.getFullYear() + 1);
    } else {
      endsAt.setMonth(endsAt.getMonth() + 1);
    }

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.paymentRecord.update({
        where: { id: record.id },
        data: {
          status: 'PAID',
          razorpayPaymentId: dto.razorpayPaymentId,
          razorpaySignature: dto.razorpaySignature,
        },
      });

      if (record.couponCode) {
        await tx.coupon.updateMany({
          where: { code: record.couponCode },
          data: { usedCount: { increment: 1 } },
        });
      }

      const existing = await tx.subscription.findFirst({
        where: { businessId: user.businessId, status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
      });
      if (existing) {
        return tx.subscription.update({
          where: { id: existing.id },
          data: { plan: plan as never, startsAt: now, endsAt },
        });
      }
      return tx.subscription.create({
        data: {
          businessId: user.businessId,
          userId: user.userId,
          plan: plan as never,
          status: 'ACTIVE',
          amount: planAmount,
          startsAt: now,
          endsAt,
        },
      });
    });

    await this.audit.log({
      businessId: user.businessId,
      userId: user.userId,
      action: 'UPDATE',
      entityType: 'Subscription',
      entityId: result.id,
      after: { plan, status: 'ACTIVE', paymentId: dto.razorpayPaymentId },
    });

    return result;
  }

  async handleWebhook(rawBody: Buffer, signature: string | undefined) {
    if (!this.razorpay.verifyWebhookSignature(rawBody, signature)) {
      throw new ForbiddenException('Invalid webhook signature');
    }

    const event = JSON.parse(rawBody.toString()) as {
      event: string;
      payload?: { payment?: { entity?: { id?: string; order_id?: string } } };
    };

    const paymentEntity = event.payload?.payment?.entity;
    if (event.event === 'payment.captured' && paymentEntity?.order_id) {
      const record = await this.prisma.paymentRecord.findFirst({
        where: { razorpayOrderId: paymentEntity.order_id },
      });
      if (record && record.status !== 'PAID') {
        await this.prisma.paymentRecord.update({
          where: { id: record.id },
          data: { status: 'PAID', razorpayPaymentId: paymentEntity.id },
        });
        await this.audit.log({
          businessId: record.businessId,
          action: 'UPDATE',
          entityType: 'PaymentRecord',
          entityId: record.id,
          after: { status: 'PAID', via: 'webhook' },
        });
      }

      const saleOrder = await this.prisma.salePaymentOrder.findFirst({
        where: { razorpayOrderId: paymentEntity.order_id },
      });
      if (saleOrder && saleOrder.status !== 'VERIFIED') {
        await this.prisma.salePaymentOrder.update({
          where: { id: saleOrder.id },
          data: {
            status: 'VERIFIED',
            verifiedViaWebhook: true,
            razorpayPaymentId: paymentEntity.id,
          },
        });
        await this.audit.log({
          businessId: saleOrder.businessId,
          action: 'UPDATE',
          entityType: 'SalePaymentOrder',
          entityId: saleOrder.id,
          after: { status: 'VERIFIED', paymentId: paymentEntity.id },
        });
      }
      if (this.adWebhookHandler) {
        await this.adWebhookHandler(paymentEntity.order_id, paymentEntity.id, false);
      }
    }

    if (event.event === 'payment.failed' && paymentEntity?.order_id) {
      await this.prisma.salePaymentOrder.updateMany({
        where: { razorpayOrderId: paymentEntity.order_id, status: 'PENDING' },
        data: { status: 'FAILED' },
      });
      if (this.adWebhookHandler) {
        await this.adWebhookHandler(paymentEntity.order_id, paymentEntity.id, true);
      }
    }

    return { received: true };
  }
}

@Controller('subscriptions')
@UseGuards(JwtAuthGuard, BusinessContextGuard, RolesGuard)
export class SubscriptionsController {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  @Get('plans')
  @Roles('OWNER', 'MANAGER')
  plans() {
    return this.subscriptions.plans();
  }

  @Get('current')
  @Roles('OWNER', 'MANAGER')
  current(@CurrentUser() user: AuthenticatedUser) {
    return this.subscriptions.current(user.businessId);
  }

  @Post('checkout')
  @Roles('OWNER')
  checkout(@CurrentUser() user: AuthenticatedUser, @Body() dto: CheckoutDto) {
    return this.subscriptions.checkout(user, dto);
  }

  @Post('verify')
  @Roles('OWNER')
  verify(@CurrentUser() user: AuthenticatedUser, @Body() dto: VerifyDto) {
    return this.subscriptions.verify(user, dto);
  }
}

@Controller('webhooks/razorpay')
export class RazorpayWebhookController {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  @Post()
  webhook(@Req() req: { rawBody: Buffer; headers: Record<string, string | undefined> }) {
    return this.subscriptions.handleWebhook(req.rawBody, req.headers['x-razorpay-signature']);
  }
}

@Module({
  controllers: [SubscriptionsController, RazorpayWebhookController],
  providers: [SubscriptionsService, RazorpayService],
  exports: [SubscriptionsService, RazorpayService],
})
export class SubscriptionsModule {}
