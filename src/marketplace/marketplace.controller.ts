import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthenticatedUser } from '../common/authenticated-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import {
  AdMediaUploadDto,
  CreateMarketplaceAdDto,
  InitAdPaymentDto,
  PlaceBidDto,
  ReportAdDto,
  RequestAdRefundDto,
  SubmitSlotRequestDto,
  SubmitUpiPaymentDto,
  TrackAdEventDto,
  VerifyRazorpayAdPaymentDto,
} from './marketplace.dto';
import { MarketplaceService } from './marketplace.service';

@Controller('ad-marketplace/public')
export class MarketplacePublicController {
  constructor(private readonly marketplace: MarketplaceService) {}

  @Get('geo/search')
  searchGeo(@Query('q') q?: string, @Query('level') level?: string) {
    return this.marketplace.searchGeoLocations(q, level);
  }

  @Post('geo/resolve')
  resolveGeo(
    @Body() body: { geoLocationId?: string; state?: string; district?: string; city?: string; village?: string },
  ) {
    return this.marketplace.resolveCityLocation(body ?? {});
  }

  @Get('carousel')
  carousel(
    @Query('geoLocationId') geoLocationId?: string,
    @Query('city') city?: string,
    @Query('state') state?: string,
    @Query('district') district?: string,
    @Query('village') village?: string,
  ) {
    return this.marketplace.getCityTop5Carousel({ geoLocationId, city, state, district, village });
  }

  @Get('ads/:adId')
  publicAdDetails(@Param('adId') adId: string) {
    return this.marketplace.getPublicAdDetails(adId);
  }

  @Post('events')
  trackPublicEvent(@Body() dto: TrackAdEventDto) {
    return this.marketplace.trackEvent(dto);
  }

  @Get('gateway')
  gatewayInfo() {
    return this.marketplace.getGatewayInfoForClient();
  }
}

@Controller('ad-marketplace')
@UseGuards(JwtAuthGuard, BusinessContextGuard, RolesGuard)
export class MarketplaceController {
  constructor(private readonly marketplace: MarketplaceService) {}

  @Get('home')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  home(
    @CurrentUser() user: AuthenticatedUser,
    @Query('geoLocationId') geoLocationId?: string,
    @Query('city') city?: string,
    @Query('state') state?: string,
    @Query('district') district?: string,
    @Query('village') village?: string,
  ) {
    return this.marketplace.getMarketplaceHome(user, { geoLocationId, city, state, district, village });
  }

  @Get('auctions/:auctionId')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  auctionLive(@CurrentUser() user: AuthenticatedUser, @Param('auctionId') auctionId: string) {
    return this.marketplace.getAuctionLive(user, auctionId);
  }

  @Post('ads')
  @Roles('OWNER', 'MANAGER')
  createAd(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateMarketplaceAdDto) {
    return this.marketplace.createMarketplaceAd(user, dto);
  }

  @Post('auctions/:auctionId/bids')
  @Roles('OWNER', 'MANAGER')
  placeBid(
    @CurrentUser() user: AuthenticatedUser,
    @Param('auctionId') auctionId: string,
    @Body() dto: PlaceBidDto,
  ) {
    return this.marketplace.placeBid(user, auctionId, dto);
  }

  @Post('slot-requests')
  @Roles('OWNER', 'MANAGER')
  requestMoreSlots(@CurrentUser() user: AuthenticatedUser, @Body() dto: SubmitSlotRequestDto) {
    return this.marketplace.submitSlotRequest(user, dto);
  }

  @Get('portfolio')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  portfolio(@CurrentUser() user: AuthenticatedUser) {
    return this.marketplace.getMyMarketplacePortfolio(user);
  }

  @Get('ads/:adId/performance')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  adPerformance(@CurrentUser() user: AuthenticatedUser, @Param('adId') adId: string) {
    return this.marketplace.getAdPerformance(user, adId);
  }

  @Post('events/tracked')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  trackAuthenticatedEvent(@CurrentUser() user: AuthenticatedUser, @Body() dto: TrackAdEventDto) {
    return this.marketplace.trackEvent(dto, user.userId);
  }

  @Post('reports')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  reportAd(@CurrentUser() user: AuthenticatedUser, @Body() dto: ReportAdDto) {
    return this.marketplace.reportAd(user, dto);
  }

  @Post('media/upload')
  @Roles('OWNER', 'MANAGER')
  uploadMedia(@CurrentUser() user: AuthenticatedUser, @Body() dto: AdMediaUploadDto) {
    return this.marketplace.uploadAdMediaBase64(user, dto);
  }

  @Post('payments/init')
  @Roles('OWNER', 'MANAGER')
  initPayment(@CurrentUser() user: AuthenticatedUser, @Body() dto: InitAdPaymentDto) {
    return this.marketplace.initAdPayment(user, dto);
  }

  @Post('payments/verify-razorpay')
  @Roles('OWNER', 'MANAGER')
  verifyRazorpay(@CurrentUser() user: AuthenticatedUser, @Body() dto: VerifyRazorpayAdPaymentDto) {
    return this.marketplace.verifyRazorpayAdPayment(user, dto);
  }

  @Post('payments/submit-upi')
  @Roles('OWNER', 'MANAGER')
  submitUpi(@CurrentUser() user: AuthenticatedUser, @Body() dto: SubmitUpiPaymentDto) {
    return this.marketplace.submitUpiAdPayment(user, dto);
  }

  @Post('refunds/request')
  @Roles('OWNER', 'MANAGER')
  requestRefund(@CurrentUser() user: AuthenticatedUser, @Body() dto: RequestAdRefundDto) {
    return this.marketplace.requestRefund(user, dto);
  }
}
