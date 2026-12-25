import { Global, Injectable, Module } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service';

/** Typed defaults for every platform setting. Admin edits persist in PlatformSetting. */
export const SETTING_DEFAULTS = {
  'security.maxLoginAttempts': 5,
  'security.lockoutMinutes': 15,
  'security.sessionHoursDefault': 12,
  'security.sessionDaysRememberMe': 30,
  'billing.gstRatePct': 18,
  'billing.sellerGstin': '',
  'billing.legalName': '',
  'billing.pricesIncludeGst': true,
  'billing.address': '',
  'marketplace.defaultVendorCommissionPct': 0,
  'marketplace.defaultDealerCommissionPct': 8,
  'profiles.requireManualApproval': true,
  'contact.supportEmail': '',
  'contact.supportPhone': '',
  'contact.whatsapp': '',
  'contact.address': '',
  'contact.serviceCities': ['Coimbatore', 'Tirupur', 'Erode', 'Namakkal', 'Salem', 'Dindigul'],
  'social.instagram': '',
  'social.facebook': '',
  'social.youtube': '',
  'notifications.renewalReminderDays': [7, 1],
} as const;
export type SettingKey = keyof typeof SETTING_DEFAULTS;
type SettingValue<K extends SettingKey> = (typeof SETTING_DEFAULTS)[K] extends number
  ? number
  : (typeof SETTING_DEFAULTS)[K] extends boolean
    ? boolean
    : (typeof SETTING_DEFAULTS)[K] extends string
      ? string
      : (typeof SETTING_DEFAULTS)[K];

@Injectable()
export class SettingsService {
  private cache = new Map<string, { value: unknown; at: number }>();
  constructor(private readonly prisma: PrismaService) {}

  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < 30_000) return hit.value as SettingValue<K>;
    const row = await this.prisma.platformSetting.findUnique({ where: { key } });
    const value = (row?.value ?? SETTING_DEFAULTS[key]) as SettingValue<K>;
    this.cache.set(key, { value, at: Date.now() });
    return value;
  }

  async set(key: string, value: Prisma.InputJsonValue, actorId?: string) {
    await this.prisma.platformSetting.upsert({
      where: { key },
      create: { key, value, updatedById: actorId, needsAdminReview: false },
      update: { value, updatedById: actorId, needsAdminReview: false },
    });
    this.cache.delete(key);
  }

  invalidate() {
    this.cache.clear();
  }
}

@Global()
@Module({ providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
