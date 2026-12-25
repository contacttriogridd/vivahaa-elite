import { Body, Controller, Get, Global, Module, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../../common/decorators';
import { pageQuerySchema, paginate, skipTake } from '../../common/pagination';
import { PrismaService } from '../../common/prisma.service';
import { ZBody, ZQuery } from '../../common/zod';
import { AppConfig } from '../../config/app-config';
import { NOTIFICATION_CATEGORIES, NOTIFICATION_DEFAULTS, NotificationsService } from './notifications.service';
import { EmailProvider, SmsProvider, WhatsAppProvider } from './providers';
import { RealtimeService } from './realtime.service';

const prefsSchema = z.object({
  preferences: z
    .array(z.object({ category: z.enum(NOTIFICATION_CATEGORIES), channel: z.enum(['EMAIL', 'SMS', 'WHATSAPP']), enabled: z.boolean() }))
    .max(30),
});

@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly prisma: PrismaService, private readonly config: AppConfig) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @ZQuery(pageQuerySchema.extend({ unread: z.coerce.boolean().optional() })) q: { page: number; pageSize: number; unread?: boolean }) {
    const where = { userId: user.id, ...(q.unread ? { readAt: null } : {}) };
    const [items, total, unread] = await Promise.all([
      this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q.page, q.pageSize) }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    ]);
    return { ...paginate(items, total, q.page, q.pageSize), unread };
  }

  @Patch(':id/read')
  async markRead(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.prisma.notification.updateMany({ where: { id, userId: user.id, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }

  @Post('read-all')
  async readAll(@CurrentUser() user: AuthUser) {
    const r = await this.prisma.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
    return { updated: r.count };
  }

  @Get('preferences')
  async getPrefs(@CurrentUser() user: AuthUser) {
    const prefs = await this.prisma.notificationPreference.findMany({ where: { userId: user.id } });
    return {
      categories: NOTIFICATION_CATEGORIES,
      defaults: NOTIFICATION_DEFAULTS,
      channels: {
        EMAIL: this.config.emailConfigured,
        SMS: this.config.smsConfigured || !!this.config.env.MSG91_AUTH_KEY,
        WHATSAPP: this.config.whatsappConfigured,
      },
      preferences: prefs,
    };
  }

  @Put('preferences')
  async setPrefs(@CurrentUser() user: AuthUser, @ZBody(prefsSchema) body: z.infer<typeof prefsSchema>) {
    await this.prisma.$transaction(
      body.preferences.map((p) =>
        this.prisma.notificationPreference.upsert({
          where: { userId_category_channel: { userId: user.id, category: p.category, channel: p.channel } },
          create: { userId: user.id, ...p },
          update: { enabled: p.enabled },
        }),
      ),
    );
    return this.getPrefs(user);
  }
}

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, RealtimeService, EmailProvider, SmsProvider, WhatsAppProvider],
  exports: [NotificationsService, RealtimeService, SmsProvider],
})
export class NotificationsModule {}
