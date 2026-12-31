import { Body, Controller, Get, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { SuperAdminGuard } from '../admin/super-admin.guard';
import { AuthenticatedUser } from '../common/authenticated-user';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import {
  AddAuctionSlotsDto,
  AdminVerifyPaymentDto,
  CreateAuctionDto,
  CreateGeoLocationDto,
  ModerateAdDto,
  ProcessAdRefundDto,
  ReviewSlotRequestDto,
  SimulateDuplicateConflictDto,
  TargetAdNotifDto,
  UpdateAdNotifRuleDto,
  UpdateAuctionDto,
  UpdateGeoLocationDto,
  UpdatePaymentGatewayDto,
  UpsertAdCategoryDto,
  MergeGeoLocationDto,
  UpdateMarketplaceConfigDto,
  VerifyAdBadgeDto,
  ModerateCommentDto,
} from './marketplace.dto';
import { MarketplaceService } from './marketplace.service';

@Controller('admin/marketplace')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
export class MarketplaceAdminController {
  constructor(private readonly marketplace: MarketplaceService) {}

  @Get('dashboard')
  dashboard() {
    return this.marketplace.getAdminDashboard();
  }

  @Get('geo')
  listGeo() {
    return this.marketplace.adminListGeoLocations();
  }

  @Post('geo')
  createGeo(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateGeoLocationDto) {
    return this.marketplace.adminCreateGeoLocation(user.userId, dto);
  }

  @Patch('geo/:id')
  updateGeo(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpdateGeoLocationDto) {
    return this.marketplace.adminUpdateGeoLocation(user.userId, id, dto);
  }

  @Get('auctions')
  listAuctions() {
    return this.marketplace.adminListAuctions();
  }

  @Post('auctions')
  createAuction(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateAuctionDto) {
    return this.marketplace.adminCreateAuction(user.userId, dto);
  }

  @Patch('auctions/:id')
  updateAuction(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpdateAuctionDto) {
    return this.marketplace.adminUpdateAuction(user.userId, id, dto);
  }

  @Post('auctions/:id/transition')
  transitionAuction(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: { action: 'START' | 'PAUSE' | 'RESUME' | 'START_PROCESSING' | 'CLOSE' | 'CANCEL' | 'FINALIZE' },
  ) {
    return this.marketplace.adminTransitionAuction(user.userId, id, body.action);
  }

  @Post('geo/merge')
  mergeGeo(@CurrentUser() user: AuthenticatedUser, @Body() dto: MergeGeoLocationDto) {
    return this.marketplace.adminMergeGeoLocations(user.userId, dto);
  }

  @Get('geo/:id/users')
  geoUsers(@Param('id') id: string) {
    return this.marketplace.adminGetLocationUsers(id);
  }

  @Post('auctions/:id/slots/:slotNumber/block')
  blockSlot(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('slotNumber') slotNumber: string,
    @Body() body?: { reason?: string },
  ) {
    return this.marketplace.adminTemporarilyBlockSlot(user.userId, id, Number(slotNumber), body?.reason);
  }

  @Post('ads/:id/verify-badge')
  verifyBadge(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: VerifyAdBadgeDto) {
    return this.marketplace.adminToggleVerifiedBadge(user.userId, id, dto.verified);
  }

  @Get('config')
  getConfig() {
    return this.marketplace.adminGetMarketplaceConfig();
  }

  @Patch('config')
  updateConfig(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateMarketplaceConfigDto) {
    return this.marketplace.adminUpdateMarketplaceConfig(user.userId, dto);
  }

  @Get('comments')
  listComments(@Query('status') status?: string) {
    return this.marketplace.adminListComments(status);
  }

  @Post('comments/:id/moderate')
  moderateComment(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: ModerateCommentDto) {
    return this.marketplace.adminModerateComment(user.userId, id, dto);
  }

  @Get('analytics-charts')
  analyticsCharts() {
    return this.marketplace.adminGetAnalyticsCharts();
  }

  @Post('auctions/:id/slots')
  addAuctionSlots(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: AddAuctionSlotsDto) {
    return this.marketplace.adminAddSlotsToAuction(user.userId, id, dto);
  }

  @Get('auctions/:id/slots')
  getAuctionSlots(@Param('id') id: string) {
    return this.marketplace.adminGetAuctionSlots(id);
  }

  @Post('reservations/:id/confirm')
  confirmWinner(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.marketplace.adminConfirmWinnerReservation(user.userId, id);
  }

  @Post('reservations/:id/release')
  releaseReservation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body?: { reason?: string },
  ) {
    return this.marketplace.adminReleaseReservation(user.userId, id, body?.reason);
  }

  @Post('conflicts/simulate-or-check')
  checkOrSimulateConflict(@CurrentUser() user: AuthenticatedUser, @Body() dto: SimulateDuplicateConflictDto) {
    return this.marketplace.adminCheckOrSimulateDuplicateConflict(user.userId, dto);
  }

  @Get('ads')
  listAds(
    @Query('city') city?: string,
    @Query('category') category?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.marketplace.adminListAds(city, category, status, search);
  }

  @Post('ads/:id/approve')
  approveAd(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: ModerateAdDto) {
    return this.marketplace.adminApproveAndPublishAd(user.userId, id, dto);
  }

  @Post('ads/:id/reject')
  rejectAd(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: ModerateAdDto) {
    return this.marketplace.adminRejectAd(user.userId, id, dto);
  }

  @Post('ads/:id/state')
  setAdState(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: ModerateAdDto & { action: 'PAUSE' | 'RESUME' | 'TERMINATE' | 'RECOVER' | 'REPUBLISH' },
  ) {
    return this.marketplace.adminSetAdState(user.userId, id, body.action, body);
  }

  @Patch('ads/:id')
  editAd(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: ModerateAdDto) {
    return this.marketplace.adminEditAdContent(user.userId, id, dto);
  }

  @Get('slot-requests')
  listSlotRequests() {
    return this.marketplace.adminListSlotRequests();
  }

  @Post('slot-requests/:id/review')
  reviewSlotRequest(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: ReviewSlotRequestDto) {
    return this.marketplace.adminReviewSlotRequest(user.userId, id, dto);
  }

  @Get('payments')
  paymentsCenter() {
    return this.marketplace.adminGetPaymentsCenter();
  }

  @Patch('payments/gateway')
  updateGateway(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdatePaymentGatewayDto) {
    return this.marketplace.adminUpdatePaymentGateway(user.userId, dto);
  }

  @Post('payments/:id/verify')
  verifyUpiOrManual(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: AdminVerifyPaymentDto,
  ) {
    return this.marketplace.adminVerifyUpiOrManualTransaction(user.userId, id, dto);
  }

  @Post('refunds/:id/process')
  processRefund(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: ProcessAdRefundDto) {
    return this.marketplace.adminProcessRefund(user.userId, id, dto);
  }

  @Get('payments/export.csv')
  async exportCsv(@Res() res: { setHeader: (k: string, v: string) => void; send: (b: string) => void }) {
    const csv = await this.marketplace.adminExportTransactionsCsv();
    res?.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res?.setHeader('Content-Disposition', 'attachment; filename="ad_marketplace_transactions.csv"');
    res?.send(csv);
  }

  @Get('notifications')
  notificationsCenter() {
    return this.marketplace.adminGetNotificationsCenter();
  }

  @Patch('notifications/rules/:eventKey')
  updateNotifRule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventKey') eventKey: string,
    @Body() dto: UpdateAdNotifRuleDto,
  ) {
    return this.marketplace.adminUpdateNotificationRule(user.userId, eventKey, dto);
  }

  @Post('notifications/send')
  sendTargetedNotification(@CurrentUser() user: AuthenticatedUser, @Body() dto: TargetAdNotifDto) {
    return this.marketplace.adminSendTargetedNotification(user.userId, dto);
  }

  @Get('more')
  moreCenter() {
    return this.marketplace.adminGetMoreCenter();
  }

  @Post('categories')
  upsertCategory(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpsertAdCategoryDto) {
    return this.marketplace.adminUpsertCategory(user.userId, dto);
  }

  @Post('reports/:id/review')
  reviewReport(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: { status: 'REVIEWED' | 'DISMISSED' | 'ACTION_TAKEN' },
  ) {
    return this.marketplace.adminReviewReport(user.userId, id, body.status);
  }
}
