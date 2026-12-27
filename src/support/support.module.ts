import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsOptional, IsString, MinLength } from 'class-validator';
import * as crypto from 'crypto';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';

export class CreateTicketDto {
  @IsString()
  @MinLength(4)
  problemDescription: string;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @IsString()
  customerMobile?: string;

  @IsOptional()
  @IsString()
  errorRefId?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  feature?: string;

  @IsOptional()
  @IsString()
  additionalDetails?: string;

  @IsOptional()
  @IsString()
  appVersion?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

export class LogDiagnosticDto {
  @IsString()
  internalMessage: string;

  @IsOptional()
  @IsString()
  feature?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  appVersion?: string;

  @IsOptional()
  @IsString()
  deviceInfo?: string;
}

export class ValidateCouponDto {
  @IsString()
  code: string;

  @IsOptional()
  @IsString()
  plan?: string;
}

@Injectable()
export class SupportService {
  constructor(private readonly prisma: PrismaService) {}

  private sanitizeTicket(t: Record<string, unknown>) {
    const { internalNotes, ...safe } = t;
    return safe;
  }

  async logDiagnostic(actor: AuthenticatedUser, dto: LogDiagnosticDto) {
    const refId = `ERR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    await this.prisma.errorDiagnostic.create({
      data: {
        refId,
        businessId: actor.businessId,
        userId: actor.userId,
        feature: (dto.feature ?? 'general').slice(0, 64),
        category: (dto.category ?? 'general').slice(0, 48),
        internalMessage: dto.internalMessage.slice(0, 2000),
        appVersion: (dto.appVersion ?? '').slice(0, 32),
        deviceInfo: (dto.deviceInfo ?? '').slice(0, 120),
      },
    });
    return { errorRefId: refId };
  }

  async createTicket(actor: AuthenticatedUser, dto: CreateTicketDto) {
    if (dto.idempotencyKey) {
      const existing = await this.prisma.supportTicket.findFirst({
        where: { businessId: actor.businessId, idempotencyKey: dto.idempotencyKey },
      });
      if (existing) return { ...this.sanitizeTicket(existing as never), duplicate: true };
    }

    const created = await this.prisma.supportTicket.create({
      data: {
        businessId: actor.businessId,
        userId: actor.userId,
        customerName: dto.customerName ?? '',
        customerMobile: dto.customerMobile ?? '',
        errorRefId: dto.errorRefId ?? '',
        category: dto.category ?? 'general',
        feature: dto.feature ?? 'general',
        problemDescription: dto.problemDescription.trim(),
        additionalDetails: dto.additionalDetails ?? '',
        appVersion: dto.appVersion ?? '',
        idempotencyKey: dto.idempotencyKey,
      },
    });
    return this.sanitizeTicket(created as never);
  }

  async listTickets(businessId: string) {
    const rows = await this.prisma.supportTicket.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => this.sanitizeTicket(r as never));
  }

  async bootstrapConfig() {
    const now = new Date();
    const [banners, versions, features] = await Promise.all([
      this.prisma.notificationBanner.findMany({
        where: {
          isActive: true,
          OR: [{ endsAt: null }, { endsAt: { gte: now } }],
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      this.prisma.appVersionConfig.findMany(),
      this.prisma.featureFlag.findMany({ where: { enabled: true } }),
    ]);
    return { banners, versions, features };
  }

  async validateCoupon(dto: ValidateCouponDto) {
    const coupon = await this.prisma.coupon.findUnique({
      where: { code: dto.code.trim().toUpperCase() },
    });
    if (!coupon || !coupon.isActive) throw new NotFoundException('Coupon not found or inactive');
    if (coupon.expiresAt && coupon.expiresAt < new Date()) {
      throw new BadRequestException('Coupon has expired');
    }
    if (coupon.usedCount >= coupon.maxUses) {
      throw new BadRequestException('Coupon usage limit reached');
    }
    if (coupon.applicablePlan && dto.plan && coupon.applicablePlan !== dto.plan) {
      throw new BadRequestException(`Coupon applies only to ${coupon.applicablePlan} plan`);
    }
    return {
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: Number(coupon.discountValue),
      applicablePlan: coupon.applicablePlan,
    };
  }
}

@Controller('support')
@UseGuards(JwtAuthGuard, BusinessContextGuard, RolesGuard)
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post('diagnostics')
  logDiagnostic(@CurrentUser() user: AuthenticatedUser, @Body() dto: LogDiagnosticDto) {
    return this.support.logDiagnostic(user, dto);
  }

  @Get('tickets')
  listTickets(@CurrentUser() user: AuthenticatedUser) {
    return this.support.listTickets(user.businessId);
  }

  @Post('tickets')
  createTicket(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateTicketDto) {
    return this.support.createTicket(user, dto);
  }

  @Post('coupons/validate')
  validateCoupon(@Body() dto: ValidateCouponDto) {
    return this.support.validateCoupon(dto);
  }
}

@Controller('app-config')
export class AppConfigController {
  constructor(private readonly support: SupportService) {}

  @Get('bootstrap')
  bootstrap() {
    return this.support.bootstrapConfig();
  }
}

@Module({
  controllers: [SupportController, AppConfigController],
  providers: [SupportService],
  exports: [SupportService],
})
export class SupportModule {}
