import './load-env';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

/**
 * Builds the configured application without listening. main.ts listens on a port; the Vercel function
 * (api/index.js) initialises it once per instance and passes each request to the Express handler.
 */
export async function createApp(): Promise<NestExpressApplication> {
  // rawBody keeps the exact bytes for webhook signature verification (req.rawBody)
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true, bufferLogs: false });
  configureApp(app);
  return app;
}
