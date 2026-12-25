import { VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'crypto';
import type { NextFunction, Response } from 'express';
import helmet from 'helmet';
import type { AuthedRequest } from './common/decorators';
import { AppConfig } from './config/app-config';

const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Shared by main.ts and the integration tests so both run the same middleware stack. */
export function configureApp(app: NestExpressApplication) {
  const config = app.get(AppConfig);
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], imgSrc: ["'self'", 'data:'] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use((req: AuthedRequest, res: Response, next: NextFunction) => {
    const incoming = req.headers['x-request-id'];
    req.requestId = typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader('x-request-id', req.requestId);
    next();
  });
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { extended: false, limit: '256kb' });
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.enableCors({ origin: [config.env.WEB_ORIGIN], credentials: true, exposedHeaders: ['x-request-id', 'content-disposition'] });
  app.enableShutdownHooks();

  if (config.swaggerEnabled) {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Vivahaa Elite API')
        .setDescription(
          'REST API for matrimony, marketplace, bookings and administration. Browser clients authenticate with the ve_at cookie and send the ve_csrf cookie value as x-csrf-token on state-changing requests.',
        )
        .setVersion('1')
        .addCookieAuth('ve_at')
        .addBearerAuth()
        .build(),
    );
    // Swagger UI needs inline scripts, so it gets its own relaxed CSP
    app.use('/api/docs', (_req: AuthedRequest, res: Response, next: NextFunction) => {
      res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data: https:");
      next();
    });
    SwaggerModule.setup('api/docs', app, doc, { jsonDocumentUrl: 'api/docs-json' });
  }
  return app;
}
