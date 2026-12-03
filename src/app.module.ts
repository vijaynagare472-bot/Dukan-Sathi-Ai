import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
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
import { AdminModule } from './admin/admin.module';
import { HealthController } from './health/health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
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
    AdminModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
