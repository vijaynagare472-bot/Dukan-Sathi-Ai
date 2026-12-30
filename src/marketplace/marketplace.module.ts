import { Module } from '@nestjs/common';
import { SuperAdminGuard } from '../admin/super-admin.guard';
import { AuthModule } from '../auth/auth.module';
import { MediaModule } from '../media/media.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { MarketplaceAdminController } from './marketplace-admin.controller';
import { MarketplaceController, MarketplacePublicController } from './marketplace.controller';
import { MarketplaceNotificationsService } from './marketplace-notifications.service';
import { MarketplaceService } from './marketplace.service';

@Module({
  imports: [AuthModule, NotificationsModule, MediaModule, SubscriptionsModule],
  controllers: [MarketplacePublicController, MarketplaceController, MarketplaceAdminController],
  providers: [MarketplaceService, MarketplaceNotificationsService, SuperAdminGuard],
  exports: [MarketplaceService, MarketplaceNotificationsService],
})
export class MarketplaceModule {}
