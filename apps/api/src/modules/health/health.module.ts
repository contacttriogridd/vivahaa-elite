import { Controller, Get, Module, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { AppConfig } from '../../config/app-config';
import { Public } from '../../common/decorators';
import { PrismaService } from '../../common/prisma.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService, private readonly config: AppConfig) {}

  /** Liveness: the process is up. */
  @Public()
  @SkipThrottle()
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  /** Readiness: the database answers. Integration status is reported, never the secrets. */
  @Public()
  @SkipThrottle()
  @Get()
  async ready() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException({ message: 'Database unavailable' });
    }
    return {
      status: 'ok',
      integrations: {
        email: this.config.emailConfigured,
        sms: this.config.smsConfigured,
        whatsapp: this.config.whatsappConfigured,
        payments: this.config.razorpayConfigured,
        googleSignIn: this.config.googleConfigured,
        storage: this.config.env.STORAGE_DRIVER,
      },
    };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
