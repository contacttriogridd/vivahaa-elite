import { parseEnv } from './app-config';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_ACCESS_SECRET: 'x'.repeat(40),
  FILE_URL_SECRET: 'y'.repeat(40),
  WS_TOKEN_SECRET: 'z'.repeat(40),
};

describe('environment configuration', () => {
  it('allows the development mail folder in development', () => {
    expect(parseEnv({ ...base, NODE_ENV: 'development', DEV_MAIL_DIR: './dev-mail' }).DEV_MAIL_DIR).toBe('./dev-mail');
  });

  it.each(['production', 'staging'])('refuses the development mail folder in %s', (NODE_ENV) => {
    const prod = { ...base, NODE_ENV, SMTP_HOST: 'smtp.example.com', COOKIE_SECURE: 'true', DEV_MAIL_DIR: './dev-mail' };
    expect(() => parseEnv(prod)).toThrow(/DEV_MAIL_DIR/);
  });

  it('requires SMTP and secure cookies in production', () => {
    expect(() => parseEnv({ ...base, NODE_ENV: 'production' })).toThrow(/SMTP_HOST[\s\S]*COOKIE_SECURE/);
  });

  it('rejects template secrets in production', () => {
    const env = { ...base, NODE_ENV: 'production', SMTP_HOST: 'smtp.example.com', COOKIE_SECURE: 'true', JWT_ACCESS_SECRET: `change-me-${'a'.repeat(40)}` };
    expect(() => parseEnv(env)).toThrow(/JWT_ACCESS_SECRET still has the template value/);
  });
});
