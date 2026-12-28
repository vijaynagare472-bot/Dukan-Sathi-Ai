import {
  BadRequestException,
  Body,
  Controller,
  Injectable,
  Module,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { IsEnum, IsString, MinLength } from 'class-validator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/authenticated-user';

const FOLDERS = ['product_photo', 'avatar', 'invoice_pdf', 'backup_db'] as const;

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

@Module({
  controllers: [MediaController],
  providers: [MediaService, AwsS3Signer, { provide: S3Signer, useExisting: AwsS3Signer }],
  exports: [MediaService, S3Signer],
})
export class MediaModule {}
