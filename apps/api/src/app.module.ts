import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AllExceptionsFilter } from './common/http-exception.filter';
import { CoreModule } from './common/prisma.service';
import { SettingsModule } from './common/settings.service';
import { AppConfig } from './config/app-config';
import { AuditModule } from './modules/audit/audit.service';
import { AuthModule } from './modules/auth/auth.module';
import { AuthGuard, CsrfGuard, PermissionsGuard, RolesGuard } from './modules/auth/guards';
import { FilesModule } from './modules/files/files.module';
import { HealthModule } from './modules/health/health.module';
import { MembershipModule } from './modules/membership/membership.module';
import { PaymentsModule } from './modules/payments/payments.controller';
import { ProfilesModule } from './modules/profiles/profiles.controller';
import { MatchmakingModule } from './modules/matchmaking/matchmaking.module';
import { InterestsModule } from './modules/interests/interests.module';
import { MessagingModule } from './modules/messaging/messaging.module';
import { MarketplaceModule } from './modules/marketplace/marketplace.module';
import { PlannerModule } from './modules/planner/planner.module';
import { DealerModule } from './modules/dealer/dealer.module';
import { AdminModule } from './modules/admin/admin.module';
import { CmsModule } from './modules/cms/cms.module';
import { SupportModule } from './modules/support/support.module';
import { ReportsModule } from './modules/reports/reports.module';
import { PrivacyModule } from './modules/privacy/privacy.module';
import { NotificationsModule } from './modules/notifications/notifications.controller';

@Module({
  imports: [
    CoreModule,
    ScheduleModule.forRoot(),
    ThrottlerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: config.env.RATE_LIMIT_PER_MINUTE }],
        // Automated tests drive many sign-ups from one address; limits are exercised by unit tests instead.
        skipIf: () => config.env.NODE_ENV === 'test',
      }),
    }),
    SettingsModule,
    AuditModule,
    AuthModule,
    NotificationsModule,
    FilesModule,
    PaymentsModule,
    MembershipModule,
    ProfilesModule,
    MatchmakingModule,
    InterestsModule,
    MessagingModule,
    MarketplaceModule,
    PlannerModule,
    DealerModule,
    AdminModule,
    CmsModule,
    SupportModule,
    ReportsModule,
    PrivacyModule,
    HealthModule,
  ],
  providers: [
    // Order matters: rate limit, then authenticate, then CSRF, then role, then staff permission.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
