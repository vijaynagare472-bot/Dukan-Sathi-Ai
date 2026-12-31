import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthenticatedUser } from '../common/authenticated-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { BusinessContextGuard } from '../common/guards/business-context.guard';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import {
  AdMediaUploadDto,
  CreateAdCommentDto,
  CreateMarketplaceAdDto,
  InitAdPaymentDto,
  PlaceBidDto,
  RateAdDto,
  ReportAdCommentDto,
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

  @Get('feed')
  publicCityFeed(
    @Query('geoLocationId') geoLocationId?: string,
    @Query('city') city?: string,
    @Query('state') state?: string,
    @Query('district') district?: string,
    @Query('village') village?: string,
    @Query('auctionId') auctionId?: string,
  ) {
    return this.marketplace.getCityFeed50({
      geoLocationId,
      city,
      state,
      district,
      village,
      auctionId,
    });
  }

  @Get('ads/:adId/comments')
  publicAdComments(
    @Param('adId') adId: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.marketplace.listAdComments(adId, limit ? Number(limit) : 30, offset ? Number(offset) : 0);
  }

  @Get('config')
  publicBuilderConfig() {
    return this.marketplace.adminGetMarketplaceConfig();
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

  @Get('ads/:adId/detail')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  authAdDetail(@CurrentUser() user: AuthenticatedUser, @Param('adId') adId: string) {
    return this.marketplace.getPublicAdDetails(adId, user.userId);
  }

  @Post('ads/:adId/like')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  likeAd(@CurrentUser() user: AuthenticatedUser, @Param('adId') adId: string) {
    return this.marketplace.toggleAdLike(user, adId);
  }

  @Post('ads/:adId/save')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  saveAd(@CurrentUser() user: AuthenticatedUser, @Param('adId') adId: string) {
    return this.marketplace.toggleAdSave(user, adId);
  }

  @Get('saved')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  mySavedAds(@CurrentUser() user: AuthenticatedUser) {
    return this.marketplace.getMySavedAds(user);
  }

  @Post('ads/:adId/rate')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  rateAd(
    @CurrentUser() user: AuthenticatedUser,
    @Param('adId') adId: string,
    @Body() dto: RateAdDto,
  ) {
    return this.marketplace.rateAd(user, adId, dto);
  }

  @Post('ads/:adId/comments')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  createComment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('adId') adId: string,
    @Body() dto: CreateAdCommentDto,
  ) {
    return this.marketplace.createAdComment(user, adId, dto);
  }

  @Post('comments/:commentId/like')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  likeComment(@CurrentUser() user: AuthenticatedUser, @Param('commentId') commentId: string) {
    return this.marketplace.toggleCommentLike(user, commentId);
  }

  @Post('comments/:commentId/delete')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  deleteComment(@CurrentUser() user: AuthenticatedUser, @Param('commentId') commentId: string) {
    return this.marketplace.deleteOwnComment(user, commentId);
  }

  @Post('comments/:commentId/report')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  reportComment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('commentId') commentId: string,
    @Body() dto: ReportAdCommentDto,
  ) {
    return this.marketplace.reportComment(user, commentId, dto);
  }
}
