import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsBoolean, IsInt, IsOptional, IsString, Min } from 'class-validator';
import * as crypto from 'crypto';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';
import { AuditService } from '../common/audit/audit.service';

export class UpsertWhatsappConfigDto {
  @IsString()
  phoneNumberId: string;

  @IsString()
  wabaId: string;

  @IsOptional()
  @IsString()
  displayPhoneNumber?: string;

  @IsOptional()
  @IsString()
  verifiedName?: string;

  @IsOptional()
  @IsString()
  accessToken?: string;

  @IsOptional()
  @IsBoolean()
  autoBillSend?: boolean;

  @IsOptional()
  @IsBoolean()
  autoPaymentReminder?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  reminderIntervalDays?: number;
}

export class SendWhatsappTemplateDto {
  @IsOptional()
  @IsString()
  customerId?: string;

  @IsOptional()
  @IsString()
  saleId?: string;

  @IsString()
  recipientPhone: string;

  @IsOptional()
  @IsString()
  templateName?: string;

  @IsOptional()
  @IsString()
  language?: string;

  @IsString()
  bodyPreview: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

@Injectable()
export class WhatsappService {
  private readonly graphVersion: string;
  private readonly appSecret: string;
  private readonly verifyToken: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {
    this.graphVersion = config.get<string>('WHATSAPP_GRAPH_VERSION', 'v21.0');
    this.appSecret = (config.get<string>('WHATSAPP_APP_SECRET') ?? '').trim();
    this.verifyToken = (config.get<string>('WHATSAPP_WEBHOOK_VERIFY_TOKEN') ?? '').trim();
  }

  private normalizePhone(phone: string): string {
    const digits = phone.replace(/\D/g, '');
    if (digits.length === 10) return `91${digits}`;
    if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
    return digits;
  }

  async getConfig(businessId: string) {
    const cfg = await this.prisma.whatsappShopConfig.findUnique({ where: { businessId } });
    if (!cfg) {
      return {
        businessId,
        connectionStatus: 'DISCONNECTED',
        phoneNumberId: '',
        wabaId: '',
        hasToken: false,
      };
    }
    const { accessTokenEnc, ...safe } = cfg;
    return { ...safe, hasToken: accessTokenEnc.length > 0 };
  }

  async upsertConfig(actor: AuthenticatedUser, dto: UpsertWhatsappConfigDto) {
    const data = {
      phoneNumberId: dto.phoneNumberId.trim(),
      wabaId: dto.wabaId.trim(),
      displayPhoneNumber: dto.displayPhoneNumber?.trim() ?? '',
      verifiedName: dto.verifiedName?.trim() ?? '',
      autoBillSend: dto.autoBillSend ?? true,
      autoPaymentReminder: dto.autoPaymentReminder ?? true,
      reminderIntervalDays: dto.reminderIntervalDays ?? 3,
      connectionStatus: dto.phoneNumberId && (dto.accessToken ?? '').length > 0 ? 'CONFIGURED' : 'DISCONNECTED',
      ...(dto.accessToken ? { accessTokenEnc: dto.accessToken.trim() } : {}),
    };

    const saved = await this.prisma.whatsappShopConfig.upsert({
      where: { businessId: actor.businessId },
      update: data,
      create: { businessId: actor.businessId, ...data },
    });

    await this.audit.log({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'UPDATE',
      entityType: 'WhatsappShopConfig',
      entityId: saved.id,
      after: { phoneNumberId: saved.phoneNumberId, connectionStatus: saved.connectionStatus },
    });

    const { accessTokenEnc, ...safe } = saved;
    return { ...safe, hasToken: accessTokenEnc.length > 0 };
  }

  listTemplates(businessId: string) {
    return this.prisma.whatsappTemplate.findMany({
      where: { businessId },
      orderBy: { updatedAt: 'desc' },
    });
  }

  listMessages(businessId: string) {
    return this.prisma.whatsappMessage.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async sendMessage(actor: AuthenticatedUser, dto: SendWhatsappTemplateDto) {
    if (dto.idempotencyKey) {
      const replay = await this.prisma.whatsappMessage.findFirst({
        where: { businessId: actor.businessId, idempotencyKey: dto.idempotencyKey },
      });
      if (replay) return { ...replay, duplicate: true };
    }

    if (dto.customerId) {
      const cust = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, businessId: actor.businessId },
      });
      if (cust?.whatsappOptedOut) {
        throw new BadRequestException('Customer has opted out of WhatsApp notifications.');
      }
    }

    const recipient = this.normalizePhone(dto.recipientPhone);
    if (recipient.length < 10) {
      throw new BadRequestException('Valid recipient mobile number required.');
    }

    const cfg = await this.prisma.whatsappShopConfig.findUnique({ where: { businessId: actor.businessId } });
    const templateName = dto.templateName || cfg?.reminderTemplateName || 'dukan_sathi_payment_reminder';

    if (!cfg || !cfg.phoneNumberId || !cfg.accessTokenEnc) {
      return this.prisma.whatsappMessage.create({
        data: {
          businessId: actor.businessId,
          customerId: dto.customerId,
          saleId: dto.saleId,
          recipientPhone: recipient,
          templateName,
          bodyPreview: dto.bodyPreview,
          status: 'FAILED',
          errorCode: 'NOT_CONFIGURED',
          errorMessage: 'WhatsApp Cloud API credentials not configured for this shop.',
          idempotencyKey: dto.idempotencyKey,
        },
      });
    }

    let status = 'SENT';
    let providerMessageId = '';
    let errorCode = '';
    let errorMessage = '';

    try {
      const resp = await fetch(
        `https://graph.facebook.com/${this.graphVersion}/${cfg.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.accessTokenEnc}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: recipient,
            type: 'template',
            template: {
              name: templateName,
              language: { code: dto.language || 'hi' },
            },
          }),
        },
      );
      const json = (await resp.json()) as {
        messages?: Array<{ id?: string }>;
        error?: { code?: number; message?: string };
      };
      if (!resp.ok) {
        status = 'FAILED';
        errorCode = String(json.error?.code ?? resp.status);
        errorMessage = json.error?.message ?? 'Meta Graph API rejected request';
      } else {
        providerMessageId = json.messages?.[0]?.id ?? '';
      }
    } catch (err) {
      status = 'FAILED';
      errorCode = 'NETWORK_ERROR';
      errorMessage = err instanceof Error ? err.message : 'Network error';
    }

    return this.prisma.whatsappMessage.create({
      data: {
        businessId: actor.businessId,
        customerId: dto.customerId,
        saleId: dto.saleId,
        recipientPhone: recipient,
        templateName,
        bodyPreview: dto.bodyPreview,
        providerMessageId,
        status,
        errorCode,
        errorMessage,
        idempotencyKey: dto.idempotencyKey,
      },
    });
  }

  verifyChallenge(mode: string, token: string, challenge: string): string {
    if (!this.verifyToken || mode !== 'subscribe' || token !== this.verifyToken) {
      throw new ForbiddenException('Invalid Meta webhook verify token');
    }
    return challenge;
  }

  verifySignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
    if (!this.appSecret || !signatureHeader) return false;
    const incoming = signatureHeader.replace(/^sha256=/, '');
    const expected = crypto.createHmac('sha256', this.appSecret).update(rawBody).digest('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(incoming), Buffer.from(expected));
    } catch {
      return false;
    }
  }

  async handleWebhook(rawBody: Buffer, signature: string | undefined) {
    if (!this.verifySignature(rawBody, signature)) {
      throw new ForbiddenException('Invalid X-Hub-Signature-256');
    }
    const payload = JSON.parse(rawBody.toString('utf8')) as {
      entry?: Array<{
        changes?: Array<{
          value?: {
            metadata?: { phone_number_id?: string };
            statuses?: Array<{ id?: string; status?: string }>;
          };
        }>;
      }>;
    };

    const dedupeKey = crypto.createHash('sha256').update(rawBody).digest('hex');
    const existing = await this.prisma.whatsappWebhookEvent.findUnique({
      where: { eventDedupeKey: dedupeKey },
    });
    if (existing) return { received: true, duplicate: true };

    const phoneNumberId = payload.entry?.[0]?.changes?.[0]?.value?.metadata?.phone_number_id ?? '';
    await this.prisma.whatsappWebhookEvent.create({
      data: {
        eventDedupeKey: dedupeKey,
        phoneNumberId,
        eventType: 'status_or_message',
        payload: payload as never,
        processed: true,
      },
    });

    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const st of change.value?.statuses ?? []) {
          if (st.id && st.status) {
            await this.prisma.whatsappMessage.updateMany({
              where: { providerMessageId: st.id },
              data: { status: st.status.toUpperCase() },
            });
          }
        }
      }
    }

    return { received: true };
  }
}

@Controller('whatsapp')
@UseGuards(JwtAuthGuard, BusinessContextGuard, RolesGuard)
export class WhatsappController {
  constructor(private readonly wa: WhatsappService) {}

  @Get('config')
  getConfig(@CurrentUser() user: AuthenticatedUser) {
    return this.wa.getConfig(user.businessId);
  }

  @Put('config')
  @Roles('OWNER', 'MANAGER')
  upsertConfig(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpsertWhatsappConfigDto) {
    return this.wa.upsertConfig(user, dto);
  }

  @Get('templates')
  templates(@CurrentUser() user: AuthenticatedUser) {
    return this.wa.listTemplates(user.businessId);
  }

  @Get('messages')
  messages(@CurrentUser() user: AuthenticatedUser) {
    return this.wa.listMessages(user.businessId);
  }

  @Post('send')
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  send(@CurrentUser() user: AuthenticatedUser, @Body() dto: SendWhatsappTemplateDto) {
    return this.wa.sendMessage(user, dto);
  }
}

@Controller('webhooks/whatsapp')
export class WhatsappWebhookController {
  constructor(private readonly wa: WhatsappService) {}

  @Get()
  verify(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
  ) {
    return this.wa.verifyChallenge(mode, token, challenge);
  }

  @Post()
  receive(@Req() req: { rawBody: Buffer; headers: Record<string, string | undefined> }) {
    return this.wa.handleWebhook(req.rawBody, req.headers['x-hub-signature-256']);
  }
}

@Module({
  controllers: [WhatsappController, WhatsappWebhookController],
  providers: [WhatsappService],
  exports: [WhatsappService],
})
export class WhatsappModule {}
