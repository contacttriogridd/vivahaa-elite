import { Module } from '@nestjs/common';
import { MarketplaceModule } from '../marketplace/marketplace.module';
import { AdminBookingsController, AdminBusinessService, AdminDealersController, AdminMarketplaceController, AdminVendorsController } from './admin-business';
import { AdminCustomersController, AdminModerationController, AdminOverviewController, AdminPeopleService } from './admin-people';
import { AdminAuditController, AdminGiftsController, AdminSettingsController, AdminStaffController, AdminSystemService } from './admin-system';

@Module({
  imports: [MarketplaceModule],
  controllers: [
    AdminOverviewController,
    AdminCustomersController,
    AdminModerationController,
    AdminVendorsController,
    AdminDealersController,
    AdminMarketplaceController,
    AdminBookingsController,
    AdminStaffController,
    AdminAuditController,
    AdminSettingsController,
    AdminGiftsController,
  ],
  providers: [AdminPeopleService, AdminBusinessService, AdminSystemService],
})
export class AdminModule {}
