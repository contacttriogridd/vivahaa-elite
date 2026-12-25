/**
 * Pure workflow rules for bookings, quotations and orders (unit-tested in workflow.spec.ts).
 *
 * Booking pipeline (one record per dated vendor enquiry):
 *   ENQUIRY_RECEIVED   customer sent a dated enquiry; vendor has not opened it
 *   RESPONSE_PENDING   vendor opened it and owes a response or quotation
 *   QUOTATION_SENT     a quotation revision is with the customer
 *   NEGOTIATION        customer asked for changes to the quotation
 *   AWAITING_PAYMENT   customer accepted; the date is held until the advance is paid
 *   CONFIRMED          advance verified (or vendor confirmed an advance settled off-platform)
 *   IN_PROGRESS        event under way
 *   COMPLETED          vendor marked the service delivered
 *   CANCELLED          ended before completion
 *   REFUND_PENDING     cancelled after money was paid; awaiting a refund decision
 *   REFUNDED           refund processed
 */
export type BookingStatus =
  | 'ENQUIRY_RECEIVED' | 'RESPONSE_PENDING' | 'QUOTATION_SENT' | 'NEGOTIATION' | 'AWAITING_PAYMENT'
  | 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'REFUND_PENDING' | 'REFUNDED';

export const BOOKING_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  ENQUIRY_RECEIVED: ['RESPONSE_PENDING', 'QUOTATION_SENT', 'CANCELLED'],
  RESPONSE_PENDING: ['QUOTATION_SENT', 'CANCELLED'],
  QUOTATION_SENT: ['NEGOTIATION', 'QUOTATION_SENT', 'AWAITING_PAYMENT', 'CANCELLED'],
  NEGOTIATION: ['QUOTATION_SENT', 'AWAITING_PAYMENT', 'CANCELLED'],
  AWAITING_PAYMENT: ['CONFIRMED', 'CANCELLED', 'REFUND_PENDING'],
  CONFIRMED: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REFUND_PENDING'],
  IN_PROGRESS: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: ['REFUND_PENDING'],
  REFUND_PENDING: ['REFUNDED', 'CANCELLED'],
  REFUNDED: [],
};

export const canTransitionBooking = (from: BookingStatus, to: BookingStatus) => BOOKING_TRANSITIONS[from].includes(to);

/** States that occupy one unit of the vendor's daily capacity. */
export const CAPACITY_STATES: BookingStatus[] = ['AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS'];
/** States in which the customer may still cancel. */
export const CUSTOMER_CANCELLABLE: BookingStatus[] = ['ENQUIRY_RECEIVED', 'RESPONSE_PENDING', 'QUOTATION_SENT', 'NEGOTIATION', 'AWAITING_PAYMENT', 'CONFIRMED'];

/** Where a cancellation lands: money already paid means a refund decision is needed. */
export const cancellationTarget = (paidAmount: number): BookingStatus => (paidAmount > 0 ? 'REFUND_PENDING' : 'CANCELLED');

export type QuotationStatus = 'DRAFT' | 'SENT' | 'VIEWED' | 'REVISION_REQUESTED' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'SUPERSEDED';
export const QUOTATION_TRANSITIONS: Record<QuotationStatus, QuotationStatus[]> = {
  DRAFT: ['SENT'],
  SENT: ['VIEWED', 'ACCEPTED', 'REJECTED', 'REVISION_REQUESTED', 'EXPIRED', 'SUPERSEDED'],
  VIEWED: ['ACCEPTED', 'REJECTED', 'REVISION_REQUESTED', 'EXPIRED', 'SUPERSEDED'],
  REVISION_REQUESTED: ['SUPERSEDED', 'EXPIRED'],
  ACCEPTED: [],
  REJECTED: [],
  EXPIRED: [],
  SUPERSEDED: [],
};
export const canTransitionQuotation = (from: QuotationStatus, to: QuotationStatus) => QUOTATION_TRANSITIONS[from].includes(to);
/** A quotation the customer can still act on. */
export const isQuotationOpen = (status: QuotationStatus, validUntil: Date, now = new Date()) => (status === 'SENT' || status === 'VIEWED') && validUntil >= now;

export type OrderStatus = 'PLACED' | 'CONFIRMED' | 'DISPATCHED' | 'FULFILLED' | 'CANCELLED';
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PLACED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['DISPATCHED', 'FULFILLED', 'CANCELLED'],
  DISPATCHED: ['FULFILLED'],
  FULFILLED: [],
  CANCELLED: [],
};
export const canTransitionOrder = (from: OrderStatus, to: OrderStatus) => ORDER_TRANSITIONS[from].includes(to);

// Quotation maths lives in the shared package so the quotation builder previews exactly what the server stores.
export { quoteTotals, type QuoteLineInput, type QuoteTotals } from '@vivahaa/shared';

/** Remaining capacity on a date given the vendor's daily capacity, held bookings and a manual block. */
export function remainingCapacity(dailyCapacity: number, occupying: number, blocked: boolean) {
  return blocked ? 0 : Math.max(0, dailyCapacity - occupying);
}
