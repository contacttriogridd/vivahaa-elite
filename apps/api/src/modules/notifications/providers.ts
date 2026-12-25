import { Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import * as nodemailer from 'nodemailer';

const CRLF = String.fromCharCode(13, 10);
import { AppConfig } from '../../config/app-config';

export interface SendResult {
  ok: boolean;
  providerMessageId?: string;
  error?: string;
  /** true when the channel is not configured: the delivery is marked SKIPPED, never "sent" */
  notConfigured?: boolean;
}

@Injectable()
export class EmailProvider {
  private readonly logger = new Logger('Email');
  private transporter?: nodemailer.Transporter;

  constructor(private readonly config: AppConfig) {
    const e = config.env;
    if (e.SMTP_HOST) {
      this.transporter = nodemailer.createTransport({
        host: e.SMTP_HOST,
        port: e.SMTP_PORT,
        secure: e.SMTP_SECURE,
        auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD } : undefined,
        connectionTimeout: 10_000,
      });
    }
  }

  async send(to: string, subject: string, text: string, html?: string): Promise<SendResult> {
    if (this.config.env.DEV_MAIL_DIR) return this.writeDevMail(to, subject, text, html);
    if (!this.transporter) return { ok: false, notConfigured: true, error: 'SMTP is not configured' };
    try {
      const info = await this.transporter.sendMail({ from: this.config.env.MAIL_FROM, to, subject, text, html });
      return { ok: true, providerMessageId: info.messageId };
    } catch (e) {
      this.logger.warn(`Email to ${to.replace(/(.{2}).*@/, '$1***@')} failed: ${(e as Error).message}`);
      return { ok: false, error: (e as Error).message };
    }
  }

  /** Local development without an SMTP server: each email becomes an .eml file in DEV_MAIL_DIR. */
  private async writeDevMail(to: string, subject: string, text: string, html?: string): Promise<SendResult> {
    const dir = resolve(this.config.env.DEV_MAIL_DIR!);
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}.eml`;
    const boundary = `b${randomBytes(8).toString('hex')}`;
    const body = [
      `From: ${this.config.env.MAIL_FROM}`, `To: ${to}`, `Subject: ${subject}`, 'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${boundary}"`, '',
      `--${boundary}`, 'Content-Type: text/plain; charset=utf-8', '', text,
      ...(html ? [`--${boundary}`, 'Content-Type: text/html; charset=utf-8', '', html] : []),
      `--${boundary}--`, '',
    ].join(CRLF);
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, name), body, 'utf8');
      return { ok: true, providerMessageId: `devmail:${name}` };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }
}

/** MSG91 (India). OTPs use the OTP template; notifications use the flow template. */
@Injectable()
export class SmsProvider {
  constructor(private readonly config: AppConfig) {}

  get configured() {
    return !!this.config.env.MSG91_AUTH_KEY;
  }

  async send(mobile: string, message: string, templateId?: string, vars: Record<string, string> = {}): Promise<SendResult> {
    const e = this.config.env;
    const template = templateId ?? e.MSG91_NOTIFY_TEMPLATE_ID;
    if (!e.MSG91_AUTH_KEY || !template) return { ok: false, notConfigured: true, error: 'SMS provider is not configured' };
    try {
      const res = await fetch('https://control.msg91.com/api/v5/flow/', {
        method: 'POST',
        headers: { authkey: e.MSG91_AUTH_KEY, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ template_id: template, short_url: '0', recipients: [{ mobiles: mobile.replace(/^\+/, ''), message, ...vars }] }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json().catch(() => ({}))) as { type?: string; message?: string };
      if (!res.ok || body.type === 'error') return { ok: false, error: body.message ?? `HTTP ${res.status}` };
      return { ok: true, providerMessageId: body.message };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }
}

/** WhatsApp Business Cloud API, template messages only (business-initiated messages must use approved templates). */
@Injectable()
export class WhatsAppProvider {
  constructor(private readonly config: AppConfig) {}

  async send(mobile: string, message: string): Promise<SendResult> {
    const e = this.config.env;
    if (!this.config.whatsappConfigured) return { ok: false, notConfigured: true, error: 'WhatsApp is not configured' };
    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${e.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
        method: 'POST',
        headers: { authorization: `Bearer ${e.WHATSAPP_ACCESS_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: mobile.replace(/^\+/, ''),
          type: 'template',
          template: {
            name: e.WHATSAPP_TEMPLATE_NAME,
            language: { code: 'en' },
            components: [{ type: 'body', parameters: [{ type: 'text', text: message.slice(0, 900) }] }],
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message: string } };
      if (!res.ok) return { ok: false, error: body.error?.message ?? `HTTP ${res.status}` };
      return { ok: true, providerMessageId: body.messages?.[0]?.id };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }
}

export function emailLayout(title: string, bodyHtml: string, cta?: { label: string; url: string }): string {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  return `<!doctype html><html><body style="margin:0;background:#FAF7F1;font-family:Segoe UI,Arial,sans-serif;color:#242124">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border:1px solid #E9DCC6;border-radius:14px;overflow:hidden">
<tr><td style="background:#401324;padding:22px 32px;color:#C5A46D;font-family:Georgia,serif;font-size:22px;letter-spacing:1px">VIVAHAA ELITE</td></tr>
<tr><td style="padding:32px">
<h1 style="font-family:Georgia,serif;font-weight:400;color:#641C32;font-size:24px;margin:0 0 16px">${esc(title)}</h1>
<div style="font-size:15px;line-height:1.6">${bodyHtml}</div>
${cta ? `<p style="margin:28px 0 0"><a href="${esc(cta.url)}" style="background:#641C32;color:#FAF7F1;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:14px">${esc(cta.label)}</a></p>` : ''}
</td></tr>
<tr><td style="padding:18px 32px;border-top:1px solid #E9DCC6;font-size:12px;color:#7a6f66">You are receiving this because you have an account on Vivahaa Elite. Manage email preferences in Settings.</td></tr>
</table></td></tr></table></body></html>`;
}
