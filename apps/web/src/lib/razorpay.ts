'use client';

import { api, ApiError } from './api';

/** What the API returns when it creates a Razorpay order (membership, booking or order payment). */
export interface CheckoutOrder {
  paymentId: string;
  provider: string;
  keyId: string;
  orderId: string;
  amountPaise: number;
  currency: string;
  description: string;
  prefill?: { name?: string; email?: string; contact?: string };
}

interface RazorpayResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}
interface RazorpayInstance {
  open: () => void;
  on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void;
}
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

function loadScript(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new ApiError(0, 'Could not load the payment window. Check your connection and try again.'));
    document.body.appendChild(s);
  });
}

export type PayOutcome = { status: 'verified'; paymentId: string } | { status: 'pending'; paymentId: string } | { status: 'dismissed' };

/**
 * Opens Razorpay Checkout for an order created by the API, then asks the API to verify the result.
 * Success is reported only after the server has checked the signature and the payment with Razorpay.
 */
export async function payWithRazorpay(order: CheckoutOrder, brand = 'Vivahaa Elite'): Promise<PayOutcome> {
  await loadScript();
  return new Promise<PayOutcome>((resolve, reject) => {
    const rzp = new window.Razorpay!({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amountPaise,
      currency: order.currency,
      name: brand,
      description: order.description,
      prefill: order.prefill,
      theme: { color: '#641C32' },
      modal: { ondismiss: () => resolve({ status: 'dismissed' }) },
      handler: async (resp: RazorpayResponse) => {
        try {
          const r = await api.post<{ status: string; paymentId: string; pending: boolean }>('/payments/verify', resp);
          resolve(r.pending ? { status: 'pending', paymentId: r.paymentId } : { status: 'verified', paymentId: r.paymentId });
        } catch (e) {
          reject(e);
        }
      },
    });
    rzp.on('payment.failed', (r) => reject(new ApiError(402, r.error?.description ?? 'The payment did not go through. No money was taken.')));
    rzp.open();
  });
}
