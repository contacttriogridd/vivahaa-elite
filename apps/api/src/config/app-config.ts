import { Injectable } from '@nestjs/common';
import { z } from 'zod';

const bool = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((v) => v === true || v === 'true' || v === '1');
const opt = z.string().optional().transform((v) => (v && v.trim() ? v.trim() : undefined));

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    PORT: z.coerce.number().int().default(4000),
    WEB_ORIGIN: z.string().url().default('http://localhost:3000'),
    API_ORIGIN: z.string().url().default('http://localhost:4000'),
    DATABASE_URL: z.string().min(1),
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    FILE_URL_SECRET: z.string().min(32),
    WS_TOKEN_SECRET: z.string().min(32),
    COOKIE_SECURE: bool,
    COOKIE_DOMAIN: opt,
    GOOGLE_CLIENT_ID: opt,
    SMTP_HOST: opt,
    SMTP_PORT: z.coerce.number().int().default(587),
    SMTP_SECURE: bool,
    SMTP_USER: opt,
    SMTP_PASSWORD: opt,
    MAIL_FROM: z.string().default('Vivahaa Elite <no-reply@vivahaa.example>'),
    /** Development only: write outgoing email to this folder instead of SMTP (refused in staging/production). */
    DEV_MAIL_DIR: opt,
    MSG91_AUTH_KEY: opt,
    MSG91_SENDER_ID: opt,
    MSG91_OTP_TEMPLATE_ID: opt,
    MSG91_NOTIFY_TEMPLATE_ID: opt,
    WHATSAPP_PHONE_NUMBER_ID: opt,
    WHATSAPP_ACCESS_TOKEN: opt,
    WHATSAPP_TEMPLATE_NAME: opt,
    RAZORPAY_KEY_ID: opt,
    RAZORPAY_KEY_SECRET: opt,
    RAZORPAY_WEBHOOK_SECRET: opt,
    /** local: a folder on disk. s3: an S3-compatible bucket. db: the StoredBlob table (hosts without a lasting disk, such as Vercel). */
    STORAGE_DRIVER: z.enum(['local', 's3', 'db']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default('./storage'),
    S3_BUCKET: opt,
    S3_REGION: z.string().default('ap-south-1'),
    S3_ACCESS_KEY_ID: opt,
    S3_SECRET_ACCESS_KEY: opt,
    S3_ENDPOINT: opt,
    CLAMAV_HOST: opt,
    CLAMAV_PORT: z.coerce.number().int().default(3310),
    HOROSCOPE_SERVICE_URL: opt,
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).default(120),
    DISABLE_BACKGROUND_JOBS: bool,
  })
  .superRefine((e, ctx) => {
    if (e.DEV_MAIL_DIR && (e.NODE_ENV === 'production' || e.NODE_ENV === 'staging')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['DEV_MAIL_DIR'], message: 'DEV_MAIL_DIR is for local development only' });
    }
    if (e.NODE_ENV !== 'production') return;
    const need = (key: keyof typeof e, msg: string) => {
      if (!e[key]) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: msg });
    };
    need('SMTP_HOST', 'SMTP_HOST is required in production (email OTP and notifications)');
    if (!e.COOKIE_SECURE) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['COOKIE_SECURE'], message: 'COOKIE_SECURE must be true in production' });
    if (e.STORAGE_DRIVER === 's3') {
      need('S3_BUCKET', 'S3_BUCKET is required when STORAGE_DRIVER=s3');
    }
    for (const k of ['JWT_ACCESS_SECRET', 'FILE_URL_SECRET', 'WS_TOKEN_SECRET'] as const) {
      if (e[k].startsWith('change-me')) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [k], message: `${k} still has the template value` });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${msg}`);
  }
  return parsed.data;
}

@Injectable()
export class AppConfig {
  readonly env: Env = parseEnv(process.env);

  get isProduction() {
    return this.env.NODE_ENV === 'production';
  }
  get isTest() {
    return this.env.NODE_ENV === 'test';
  }
  /** Development and test run on a developer machine; staging and production are hosted. */
  get isLocal() {
    return this.env.NODE_ENV === 'development' || this.env.NODE_ENV === 'test';
  }
  /** The API reference (Swagger UI) is served only on a developer machine. */
  get swaggerEnabled() {
    return this.isLocal;
  }
  get razorpayConfigured() {
    return !!(this.env.RAZORPAY_KEY_ID && this.env.RAZORPAY_KEY_SECRET);
  }
  get googleConfigured() {
    return !!this.env.GOOGLE_CLIENT_ID;
  }
  get smsConfigured() {
    return !!(this.env.MSG91_AUTH_KEY && this.env.MSG91_OTP_TEMPLATE_ID);
  }
  get emailConfigured() {
    return !!this.env.SMTP_HOST || !!this.env.DEV_MAIL_DIR;
  }
  get whatsappConfigured() {
    return !!(this.env.WHATSAPP_PHONE_NUMBER_ID && this.env.WHATSAPP_ACCESS_TOKEN && this.env.WHATSAPP_TEMPLATE_NAME);
  }
}
