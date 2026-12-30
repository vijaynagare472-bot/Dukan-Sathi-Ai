import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { IsEnum, IsString, MinLength } from 'class-validator';
import { PrismaService } from '../common/prisma/prisma.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';

const FOLDERS = ['product_photo', 'avatar', 'invoice_pdf', 'backup_db'] as const;

export const PUBLIC_SAFE_MEDIA_CATEGORIES = new Set([
  'NOTIFICATION_IMAGE',
  'BANNER',
  'AD_CREATIVE',
  'LOGO',
  'BACKGROUND',
  'ICON',
  'VIDEO',
]);

export class PresignUploadDto {
  @IsEnum(FOLDERS)
  folder: string;

  @IsString()
  @MinLength(1)
  fileName: string;

  @IsString()
  contentType: string;
}

export class ObjectKeyDto {
  @IsString()
  @MinLength(3)
  key: string;
}

export abstract class S3Signer {
  abstract getUploadUrl(bucket: string, key: string, contentType: string): Promise<string>;
  abstract getDownloadUrl(bucket: string, key: string): Promise<string>;
  abstract deleteObject(bucket: string, key: string): Promise<void>;
  abstract putObjectBytes(bucket: string, key: string, body: Buffer, contentType: string): Promise<void>;
  abstract getObjectBytes(bucket: string, key: string): Promise<Buffer>;
}

@Injectable()
export class AwsS3Signer extends S3Signer {
  private readonly client: S3Client;

  constructor(config: ConfigService) {
    super();
    this.client = new S3Client({
      region: config.get<string>('AWS_REGION', 'ap-south-1'),
    });
  }

  getUploadUrl(bucket: string, key: string, contentType: string) {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }),
      { expiresIn: 300 },
    );
  }

  getDownloadUrl(bucket: string, key: string) {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: bucket, Key: key }), {
      expiresIn: 300,
    });
  }

  async deleteObject(bucket: string, key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }

  async putObjectBytes(bucket: string, key: string, body: Buffer, contentType: string) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async getObjectBytes(bucket: string, key: string): Promise<Buffer> {
    const out = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!out.Body) {
      throw new NotFoundException('Empty S3 object body');
    }
    const bytes = await out.Body.transformToByteArray();
    return Buffer.from(bytes);
  }
}

@Injectable()
export class MediaService {
  private readonly bucket: string;

  constructor(
    config: ConfigService,
    private readonly signer: S3Signer,
  ) {
    this.bucket = (config.get<string>('S3_BUCKET') ?? '').trim();
  }

  private assertBucket(): string {
    if (!this.bucket) {
      throw new ServiceUnavailableException('AWS S3 storage is not configured (set S3_BUCKET).');
    }
    return this.bucket;
  }

  private sanitizeKey(businessId: string, folder: string, fileName: string): string {
    const clean = fileName.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
    if (!clean) throw new BadRequestException('Invalid fileName');
    return `shops/${businessId}/${folder}/${Date.now()}_${clean}`;
  }

  async presignUpload(businessId: string, dto: PresignUploadDto) {
    const bucket = this.assertBucket();
    if (!/^(image\/(jpeg|png|webp)|application\/(pdf|octet-stream))$/.test(dto.contentType)) {
      throw new BadRequestException('Unsupported media content type');
    }
    const key = this.sanitizeKey(businessId, dto.folder, dto.fileName);
    const url = await this.signer.getUploadUrl(bucket, key, dto.contentType);
    return { bucket, key, uploadUrl: url, expiresInSeconds: 300 };
  }

  async presignDownload(businessId: string, key: string) {
    const bucket = this.assertBucket();
    if (!key.startsWith(`shops/${businessId}/`) || key.includes('..')) {
      throw new BadRequestException('Access denied for object key outside tenant prefix.');
    }
    const url = await this.signer.getDownloadUrl(bucket, key);
    return { bucket, key, downloadUrl: url, expiresInSeconds: 300 };
  }
}

@Controller('media')
@UseGuards(JwtAuthGuard, BusinessContextGuard, RolesGuard)
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post('presign-upload')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  presignUpload(@CurrentUser() user: AuthenticatedUser, @Body() dto: PresignUploadDto) {
    return this.media.presignUpload(user.businessId, dto);
  }

  @Post('presign-download')
  presignDownload(@CurrentUser() user: AuthenticatedUser, @Body() dto: ObjectKeyDto) {
    return this.media.presignDownload(user.businessId, dto.key);
  }
}

/**
 * Public unauthenticated read-only image streaming endpoint for safe marketing/CMS assets ONLY
 * (notification images, banners, ads, logos). Keeps the S3 bucket completely private while
 * giving FCM, Android NotificationCompat, and browser previews a permanent HTTPS URL.
 */
@Controller('public/media')
export class PublicMediaController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly signer: S3Signer,
  ) {}

  @Get(':assetRef')
  async servePublicAsset(
    @Param('assetRef') assetRef: string,
    @Headers('range') rangeHeader?: string,
    @Res() res?: { setHeader: (k: string, v: string) => void; status?: (code: number) => unknown; send: (buf: Buffer) => void },
  ) {
    const cleanId = assetRef.replace(/\.[A-Za-z0-9]{2,5}$/, '').trim();
    if (!cleanId) throw new NotFoundException('Media asset not found');

    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: cleanId } });
    if (!asset) throw new NotFoundException('Media asset not found');
    if (!PUBLIC_SAFE_MEDIA_CATEGORIES.has(asset.category)) {
      throw new ForbiddenException('Asset is not marked public');
    }
    if (!asset.bucket || asset.bucket === 'local') {
      throw new NotFoundException('Media storage unavailable');
    }

    const bytes = await this.signer.getObjectBytes(asset.bucket, asset.key);
    const total = bytes.length;
    res?.setHeader('Content-Type', asset.contentType || 'application/octet-stream');
    res?.setHeader('Accept-Ranges', 'bytes');
    res?.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res?.setHeader('Access-Control-Allow-Origin', '*');
    res?.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

    const rangeMatch = typeof rangeHeader === 'string' ? rangeHeader.match(/^bytes=(\d*)-(\d*)$/i) : null;
    if (rangeMatch && total > 0) {
      const start = rangeMatch[1] ? Math.min(Number(rangeMatch[1]), total - 1) : 0;
      const end = rangeMatch[2] ? Math.min(Number(rangeMatch[2]), total - 1) : total - 1;
      if (Number.isFinite(start) && Number.isFinite(end) && start <= end) {
        const chunk = bytes.subarray(start, end + 1);
        res?.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res?.setHeader('Content-Length', String(chunk.length));
        res?.status?.(206);
        res?.send(chunk);
        return;
      }
    }

    res?.setHeader('Content-Length', String(total));
    res?.send(bytes);
  }
}

@Module({
  controllers: [MediaController, PublicMediaController],
  providers: [MediaService, AwsS3Signer, { provide: S3Signer, useExisting: AwsS3Signer }],
  exports: [MediaService, S3Signer],
})
export class MediaModule {}
