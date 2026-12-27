import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { BadRequestException, ForbiddenException, Injectable, Module, NotFoundException } from '@nestjs/common';
import { IsEnum, IsOptional, IsString, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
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
  @IsEnum(['STARTER', 'PRO', 'PREMIUM_AI'])
  plan: string;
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly razorpay: RazorpayService,
    private readonly audit: AuditService,
  ) {}

  plans() {
    return Object.entries(PLAN_PRICES).map(([plan, price]) => ({
      plan,
      pricePerMonth: price,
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
    const price = PLAN_PRICES[dto.plan];
    if (!price) throw new BadRequestException('Invalid plan');

    const current = await this.current(user.businessId);
    if (current?.plan === dto.plan && current.status === 'ACTIVE') {
      throw new BadRequestException('Already on this plan');
    }

    if (!this.razorpay.enabled) {
      throw new ForbiddenException('Razorpay not configured (set RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)');
    }

    const order = await this.razorpay.createOrder(price, `sub_${user.businessId.slice(-8)}_${Date.now()}`);
    const record = await this.prisma.paymentRecord.create({
      data: {
        businessId: user.businessId,
        razorpayOrderId: order.id,
        amount: price,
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
      after: { plan: dto.plan, orderId: order.id, amount: price },
    });

    return {
      orderId: order.id,
      amount: order.amount,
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
    const plan = (Object.entries(PLAN_PRICES).find(([, p]) => p === planAmount)?.[0] ?? 'STARTER') as string;
    const now = new Date();
    const endsAt = new Date(now);
    endsAt.setMonth(endsAt.getMonth() + 1);

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.paymentRecord.update({
        where: { id: record.id },
        data: {
          status: 'PAID',
          razorpayPaymentId: dto.razorpayPaymentId,
          razorpaySignature: dto.razorpaySignature,
        },
      });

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
    }

    if (event.event === 'payment.failed' && paymentEntity?.order_id) {
      await this.prisma.salePaymentOrder.updateMany({
        where: { razorpayOrderId: paymentEntity.order_id, status: 'PENDING' },
        data: { status: 'FAILED' },
      });
    }

    return { received: true };
  }
}

@Controller('subscriptions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('OWNER')
export class SubscriptionsController {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  @Get('plans')
  plans() {
    return this.subscriptions.plans();
  }

  @Get('current')
  current(@CurrentUser() user: AuthenticatedUser) {
    return this.subscriptions.current(user.businessId);
  }

  @Post('checkout')
  checkout(@CurrentUser() user: AuthenticatedUser, @Body() dto: CheckoutDto) {
    return this.subscriptions.checkout(user, dto);
  }

  @Post('verify')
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
