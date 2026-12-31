import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
} from 'class-validator';

export class CreateGeoLocationDto {
  @IsEnum(['STATE', 'DISTRICT', 'CITY', 'VILLAGE'])
  level: string;

  @IsString()
  @MinLength(2)
  state: string;

  @IsString()
  @MinLength(2)
  district: string;

  @IsString()
  @MinLength(2)
  city: string;

  @IsOptional()
  @IsString()
  village?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  defaultSlotCapacity?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  startingBid?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  minBidIncrement?: number;

  @IsOptional()
  @IsBoolean()
  villageAuctionsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  pinCodes?: string[];
}

export class UpdateGeoLocationDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  defaultSlotCapacity?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  startingBid?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  minBidIncrement?: number;

  @IsOptional()
  @IsBoolean()
  villageAuctionsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsArray()
  pinCodes?: string[];
}

export class MergeGeoLocationDto {
  @IsString()
  sourceId: string;

  @IsString()
  targetId: string;
}

export class CreateAuctionDto {
  @IsString()
  @MinLength(3)
  title: string;

  @IsString()
  geoLocationId: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  slotCapacity?: number;

  @IsNumber()
  @Min(1)
  startingBid: number;

  @IsNumber()
  @Min(1)
  minBidIncrement: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  adDurationDays?: number;

  @IsDateString()
  startsAt: string;

  @IsDateString()
  endsAt: string;

  @IsOptional()
  @IsDateString()
  paymentDeadlineAt?: string;

  @IsOptional()
  @IsBoolean()
  paymentRequired?: boolean;

  @IsOptional()
  @IsEnum(['DRAFT', 'SCHEDULED', 'REGISTRATION_OPEN', 'BIDDING_LIVE'])
  lifecycleStatus?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1800)
  lateBidExtensionTriggerSec?: number;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(1800)
  extensionDurationSec?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  maxExtensions?: number;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(7200)
  resultProcessingDurationSec?: number;

  @IsOptional()
  @IsBoolean()
  autoWinnerConfirm?: boolean;

  @IsOptional()
  @IsDateString()
  publicationScheduledAt?: string;
}

export class UpdateAuctionDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  startingBid?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  minBidIncrement?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  adDurationDays?: number;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsDateString()
  paymentDeadlineAt?: string;

  @IsOptional()
  @IsBoolean()
  paymentRequired?: boolean;

  @IsOptional()
  @IsString()
  cancelledReason?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1800)
  lateBidExtensionTriggerSec?: number;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(1800)
  extensionDurationSec?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  maxExtensions?: number;

  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(7200)
  resultProcessingDurationSec?: number;

  @IsOptional()
  @IsBoolean()
  autoWinnerConfirm?: boolean;

  @IsOptional()
  @IsDateString()
  publicationScheduledAt?: string;
}

export class AddAuctionSlotsDto {
  @IsInt()
  @Min(1)
  @Max(200)
  addSlots: number;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class CreateMarketplaceAdDto {
  @IsString()
  auctionId: string;

  @IsString()
  geoLocationId: string;

  @IsString()
  @MinLength(2)
  state: string;

  @IsString()
  @MinLength(2)
  district: string;

  @IsString()
  @MinLength(2)
  city: string;

  @IsOptional()
  @IsString()
  village?: string;

  @IsString()
  @Matches(/^[1-9][0-9]{5}$/, { message: 'Valid 6-digit Indian PIN code is required.' })
  pinCode: string;

  @IsString()
  @MinLength(2)
  businessName: string;

  @IsString()
  @MinLength(2)
  businessCategory: string;

  @IsString()
  @MinLength(5)
  businessDescription: string;

  @IsString()
  @MinLength(2)
  ownerName: string;

  @IsString()
  @MinLength(5)
  businessAddress: string;

  @IsOptional()
  @IsString()
  logoUrl?: string;

  @IsString()
  @MinLength(5)
  coverImageUrl: string;

  @IsOptional()
  @IsString()
  bannerImageUrl?: string;

  @IsOptional()
  @IsArray()
  mediaGallery?: string[];

  @IsOptional()
  @IsArray()
  videoUrls?: Array<{ videoUrl: string; thumbnailUrl?: string }>;

  @IsString()
  @Matches(/^[6-9][0-9]{9}$/, { message: 'Valid 10-digit mobile number is required.' })
  mobile: string;

  @IsString()
  @Matches(/^[6-9][0-9]{9}$/, { message: 'Valid 10-digit WhatsApp number is required.' })
  whatsappNumber: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  website?: string;

  @IsOptional()
  @IsString()
  mapLink?: string;

  @IsString()
  @MinLength(3)
  title: string;

  @IsString()
  @MinLength(3)
  offerHeadline: string;

  @IsString()
  @MinLength(5)
  offerDescription: string;

  @IsOptional()
  @IsString()
  productDetails?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  originalPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  offerPrice?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  discountPercent?: number;

  @IsOptional()
  @IsDateString()
  offerStartsAt?: string;

  @IsOptional()
  @IsDateString()
  offerExpiresAt?: string;

  @IsOptional()
  @IsString()
  termsAndConditions?: string;

  @IsOptional()
  @IsString()
  businessSubcategory?: string;

  @IsOptional()
  @IsArray()
  gifUrls?: string[];

  @IsOptional()
  @IsArray()
  videoThumbnails?: string[];

  @IsOptional()
  @IsBoolean()
  showCallButton?: boolean;

  @IsOptional()
  @IsBoolean()
  showWhatsappButton?: boolean;

  @IsOptional()
  @IsBoolean()
  showDirections?: boolean;

  @IsOptional()
  @IsString()
  openingTime?: string;

  @IsOptional()
  @IsString()
  closingTime?: string;

  @IsOptional()
  @IsString()
  weeklyHoliday?: string;

  @IsOptional()
  @IsEnum(['AUTO', 'OPEN', 'CLOSED'])
  isOpenOverride?: string;

  @IsOptional()
  @IsString()
  offerTitle?: string;

  @IsOptional()
  @IsArray()
  offerDetails?: string[];

  @IsOptional()
  @IsString()
  buyXGetY?: string;

  @IsOptional()
  @IsInt()
  formSchemaVersion?: number;

  @IsOptional()
  @IsObject()
  customFields?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  saveAsDraft?: boolean;
}

export class PlaceBidDto {
  @IsString()
  adId: string;

  @IsNumber()
  @Min(1)
  amount: number;

  @IsOptional()
  @IsNumber()
  expectedHighestBid?: number;

  @IsOptional()
  @IsString()
  clientRequestId?: string;
}

export class SubmitSlotRequestDto {
  @IsString()
  geoLocationId: string;

  @IsOptional()
  @IsString()
  auctionId?: string;

  @IsString()
  @MinLength(2)
  cityName: string;

  @IsString()
  @MinLength(2)
  businessName: string;

  @IsString()
  @Matches(/^[6-9][0-9]{9}$/, { message: 'Valid 10-digit contact number required.' })
  contactNumber: string;

  @IsInt()
  @Min(1)
  @Max(100)
  requestedSlots: number;

  @IsString()
  @MinLength(5)
  reason: string;
}

export class ReviewSlotRequestDto {
  @IsEnum(['APPROVED', 'REJECTED'])
  status: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(200)
  addSlots?: number;

  @IsOptional()
  @IsString()
  adminNote?: string;
}

export class InitAdPaymentDto {
  @IsString()
  adId: string;

  @IsEnum(['RAZORPAY', 'UPI'])
  method: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

export class VerifyRazorpayAdPaymentDto {
  @IsString()
  transactionId: string;

  @IsString()
  razorpayOrderId: string;

  @IsString()
  razorpayPaymentId: string;

  @IsString()
  @MinLength(10)
  razorpaySignature: string;
}

export class SubmitUpiPaymentDto {
  @IsString()
  transactionId: string;

  @IsString()
  @MinLength(6)
  upiReferenceId: string;

  @IsOptional()
  @IsString()
  upiPayerVpa?: string;

  @IsOptional()
  @IsString()
  upiScreenshotUrl?: string;
}

export class AdminVerifyPaymentDto {
  @IsEnum(['SUCCESS', 'FAILED', 'DISPUTED'])
  status: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class UpdatePaymentGatewayDto {
  @IsOptional()
  @IsEnum(['RAZORPAY_ONLY', 'UPI_ONLY', 'BOTH', 'DISABLED'])
  mode?: string;

  @IsOptional()
  @IsBoolean()
  razorpayEnabled?: boolean;

  @IsOptional()
  @IsString()
  razorpayKeyId?: string;

  @IsOptional()
  @IsBoolean()
  upiEnabled?: boolean;

  @IsOptional()
  @IsString()
  upiId?: string;

  @IsOptional()
  @IsString()
  upiPayeeName?: string;

  @IsOptional()
  @IsString()
  upiQrUrl?: string;

  @IsOptional()
  @IsString()
  upiInstructions?: string;

  @IsOptional()
  @IsBoolean()
  requireUpiScreenshot?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(720)
  paymentDeadlineHours?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(720)
  winnerConfirmHours?: number;

  @IsOptional()
  @IsArray()
  allowedGeoLevels?: string[];

  @IsOptional()
  @IsString()
  termsAndConditions?: string;

  @IsOptional()
  @IsString()
  refundPolicy?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3600)
  notificationCooldownSec?: number;
}

export class RequestAdRefundDto {
  @IsString()
  transactionId: string;

  @IsString()
  @MinLength(4)
  reason: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

export class ProcessAdRefundDto {
  @IsEnum(['APPROVED', 'REJECTED'])
  decision: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsString()
  manualRefundReference?: string;
}

export class ModerateAdDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  offerHeadline?: string;

  @IsOptional()
  @IsString()
  offerDescription?: string;

  @IsOptional()
  @IsDateString()
  publishedAt?: string;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @IsOptional()
  @IsString()
  rejectionReason?: string;

  @IsOptional()
  @IsString()
  adminAuditNote?: string;
}

export class TrackAdEventDto {
  @IsString()
  adId: string;

  @IsEnum([
    'IMPRESSION',
    'UNIQUE_VIEW',
    'CLICK',
    'WHATSAPP_CLICK',
    'CALL_CLICK',
    'WEBSITE_CLICK',
    'MAP_CLICK',
    'VIDEO_VIEW',
    'OFFER_INTERACTION',
  ])
  eventType: string;

  @IsOptional()
  @IsString()
  viewerBusinessId?: string;
}

export class ReportAdDto {
  @IsString()
  adId: string;

  @IsString()
  @MinLength(3)
  reason: string;

  @IsOptional()
  @IsString()
  details?: string;
}

export class UpdateAdNotifRuleDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(86400)
  cooldownSec?: number;

  @IsOptional()
  @IsString()
  titleEn?: string;

  @IsOptional()
  @IsString()
  bodyEn?: string;

  @IsOptional()
  @IsString()
  titleHi?: string;

  @IsOptional()
  @IsString()
  bodyHi?: string;

  @IsOptional()
  @IsString()
  titleMr?: string;

  @IsOptional()
  @IsString()
  bodyMr?: string;
}

export class TargetAdNotifDto {
  @IsString()
  @MinLength(2)
  title: string;

  @IsString()
  @MinLength(3)
  body: string;

  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  auctionId?: string;

  @IsOptional()
  @IsString()
  ctaTarget?: string;
}

export class UpsertAdCategoryDto {
  @IsEnum(['BUSINESS', 'OFFER'])
  kind: string;

  @IsString()
  @MinLength(2)
  nameEn: string;

  @IsString()
  @MinLength(1)
  nameHi: string;

  @IsString()
  @MinLength(1)
  nameMr: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

export class AdMediaUploadDto {
  @IsString()
  @MinLength(3)
  fileName: string;

  @IsString()
  contentType: string;

  @IsString()
  @MinLength(8)
  base64Data: string;

  @IsOptional()
  @IsEnum(['AD_CREATIVE', 'LOGO', 'VIDEO'])
  category?: string;
}

export class SimulateDuplicateConflictDto {
  @IsString()
  auctionId: string;

  @IsInt()
  @Min(1)
  slotNumber: number;

  @IsString()
  secondAdId: string;
}

export class RateAdDto {
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @IsString()
  reviewText?: string;
}

export class CreateAdCommentDto {
  @IsString()
  @MinLength(1)
  text: string;

  @IsOptional()
  @IsString()
  parentId?: string;
}

export class ReportAdCommentDto {
  @IsString()
  @MinLength(3)
  reason: string;
}

export class UpdateMarketplaceConfigDto {
  @IsOptional()
  @IsObject()
  pageBuilderJson?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  formSchemaJson?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  top5ConfigJson?: Record<string, unknown>;
}

export class VerifyAdBadgeDto {
  @IsBoolean()
  verified: boolean;
}

export class ModerateCommentDto {
  @IsEnum(['ACTIVE', 'HIDDEN', 'DELETED'])
  status: string;
}
