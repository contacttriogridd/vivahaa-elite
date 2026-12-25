import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { AppConfig } from '../../config/app-config';
import { hmacSha256Hex, safeEqual } from '../../common/crypto';

export interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: string;
}
export interface RazorpayPayment {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  method?: string;
  error_description?: string | null;
}
export interface RazorpayRefund {
  id: string;
  payment_id: string;
  amount: number;
  status: 'pending' | 'processed' | 'failed';
}

export const PAYMENTS_NOT_CONFIGURED = 'PAYMENTS_NOT_CONFIGURED';

/**
 * Thin client for the Razorpay REST API. It never fabricates a response: when keys are missing every
 * call fails with 503 PAYMENTS_NOT_CONFIGURED, so nothing can be marked paid without the provider.
 */
@Injectable()
export class RazorpayClient {
  private readonly logger = new Logger('Razorpay');
  private readonly base = 'https://api.razorpay.com/v1';

  constructor(private readonly config: AppConfig) {}

  get configured() {
    return this.config.razorpayConfigured;
  }
  get keyId() {
    return this.config.env.RAZORPAY_KEY_ID ?? '';
  }

  assertConfigured() {
    if (!this.configured) {
      throw new ServiceUnavailableException({
        code: PAYMENTS_NOT_CONFIGURED,
        message: 'Online payments are not set up yet. Please contact support to complete this payment.',
      });
    }
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    this.assertConfigured();
    const auth = Buffer.from(`${this.config.env.RAZORPAY_KEY_ID}:${this.config.env.RAZORPAY_KEY_SECRET}`).toString('base64');
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    }).catch((e: Error) => {
      this.logger.error(`Razorpay ${method} ${path} network error: ${e.message}`);
      throw new ServiceUnavailableException({ message: 'The payment provider could not be reached. Please try again.' });
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } };
    if (!res.ok) {
      this.logger.warn(`Razorpay ${method} ${path} -> ${res.status}: ${json.error?.description ?? 'unknown error'}`);
      throw new ServiceUnavailableException({ message: json.error?.description ?? 'The payment provider rejected the request.' });
    }
    return json;
  }

  createOrder(amountPaise: number, receipt: string, notes: Record<string, string>) {
    return this.call<RazorpayOrder>('POST', '/orders', { amount: amountPaise, currency: 'INR', receipt, notes });
  }
  fetchPayment(paymentId: string) {
    return this.call<RazorpayPayment>('GET', `/payments/${encodeURIComponent(paymentId)}`);
  }
  capture(paymentId: string, amountPaise: number) {
    return this.call<RazorpayPayment>('POST', `/payments/${encodeURIComponent(paymentId)}/capture`, { amount: amountPaise, currency: 'INR' });
  }
  refund(paymentId: string, amountPaise: number, notes: Record<string, string>) {
    return this.call<RazorpayRefund>('POST', `/payments/${encodeURIComponent(paymentId)}/refund`, { amount: amountPaise, notes });
  }

  /** Checkout handler signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string): boolean {
    const secret = this.config.env.RAZORPAY_KEY_SECRET;
    if (!secret || !signature) return false;
    return safeEqual(hmacSha256Hex(secret, `${orderId}|${paymentId}`), signature);
  }

  /** Webhook signature: HMAC_SHA256(raw body, webhook secret). */
  verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean {
    const secret = this.config.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret || !signature) return false;
    return safeEqual(hmacSha256Hex(secret, rawBody), signature);
  }
}
