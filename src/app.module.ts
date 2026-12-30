import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './common/prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { BusinessesModule } from './businesses/businesses.module';
import { ProductsModule } from './products/products.module';
import { CustomersModule } from './customers/customers.module';
import { SuppliersModule } from './suppliers/suppliers.module';
import { ExpensesModule } from './expenses/expenses.module';
import { SalesModule } from './sales/sales.module';
import { PurchasesModule } from './purchases/purchases.module';
import { StaffModule } from './staff/staff.module';
import { AiModule } from './ai/ai.module';
import { RestaurantModule } from './restaurant/restaurant.module';
import { SubscriptionsModule } from './subscriptions/subscriptions.module';
import { SyncModule } from './sync/sync.module';
import { WhatsappModule } from './whatsapp/whatsapp.module';
import { MediaModule } from './media/media.module';
import { SupportModule } from './support/support.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AdminModule } from './admin/admin.module';
import { AdminControlModule } from './admin/admin-control.module';
import { MarketplaceModule } from './marketplace/marketplace.module';
import { RemoteConfigModule } from './remote-config/remote-config.module';
import { HealthController } from './health/health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 180 }]),
    PrismaModule,
    AuthModule,
    BusinessesModule,
    ProductsModule,
    CustomersModule,
    SuppliersModule,
    ExpensesModule,
    SalesModule,
    PurchasesModule,
    StaffModule,
    AiModule,
    RestaurantModule,
    SubscriptionsModule,
    SyncModule,
    WhatsappModule,
    MediaModule,
    SupportModule,
    NotificationsModule,
    RemoteConfigModule,
    AdminModule,
    AdminControlModule,
    MarketplaceModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
