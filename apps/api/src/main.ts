import { Logger } from '@nestjs/common';
import { createApp } from './app.factory';
import { AppConfig } from './config/app-config';

async function bootstrap() {
  const app = await createApp();
  const config = app.get(AppConfig);
  await app.listen(config.env.PORT);
  Logger.log(`API listening on :${config.env.PORT} (${config.env.NODE_ENV})`, 'Bootstrap');
  if (config.swaggerEnabled) Logger.log(`Swagger: ${config.env.API_ORIGIN}/api/docs`, 'Bootstrap');
}

bootstrap().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
