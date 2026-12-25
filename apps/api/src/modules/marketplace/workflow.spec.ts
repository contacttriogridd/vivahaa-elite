import {
  BOOKING_TRANSITIONS, cancellationTarget, canTransitionBooking, canTransitionOrder, canTransitionQuotation, isQuotationOpen,
  quoteTotals, remainingCapacity, type BookingStatus,
} from './workflow';

describe('booking state machine', () => {
  it('covers all eleven states', () => {
    expect(Object.keys(BOOKING_TRANSITIONS)).toHaveLength(11);
  });

  it('follows the happy path', () => {
    const path: BookingStatus[] = ['ENQUIRY_RECEIVED', 'RESPONSE_PENDING', 'QUOTATION_SENT', 'NEGOTIATION', 'AWAITING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED'];
    for (let i = 1; i < path.length; i++) expect(canTransitionBooking(path[i - 1], path[i])).toBe(true);
  });

  it('never leaves terminal states', () => {
    expect(BOOKING_TRANSITIONS.COMPLETED).toEqual([]);
    expect(BOOKING_TRANSITIONS.REFUNDED).toEqual([]);
  });

  it('cannot confirm without going through payment', () => {
    expect(canTransitionBooking('QUOTATION_SENT', 'CONFIRMED')).toBe(false);
    expect(canTransitionBooking('ENQUIRY_RECEIVED', 'CONFIRMED')).toBe(false);
  });

  it('cannot cancel an in-progress or completed booking', () => {
    expect(canTransitionBooking('IN_PROGRESS', 'CANCELLED')).toBe(false);
    expect(canTransitionBooking('COMPLETED', 'CANCELLED')).toBe(false);
  });

  it('routes paid cancellations to refund', () => {
    expect(cancellationTarget(0)).toBe('CANCELLED');
    expect(cancellationTarget(5000)).toBe('REFUND_PENDING');
    expect(canTransitionBooking('CONFIRMED', 'REFUND_PENDING')).toBe(true);
    expect(canTransitionBooking('REFUND_PENDING', 'REFUNDED')).toBe(true);
  });
});

describe('quotation state machine', () => {
  it('only drafts can be sent and accepted quotes are final', () => {
    expect(canTransitionQuotation('DRAFT', 'SENT')).toBe(true);
    expect(canTransitionQuotation('DRAFT', 'ACCEPTED')).toBe(false);
    expect(canTransitionQuotation('ACCEPTED', 'REJECTED')).toBe(false);
  });

  it('expired quotations are not open', () => {
    const now = new Date('2026-12-07T10:00:00Z');
    expect(isQuotationOpen('SENT', new Date('2026-12-08'), now)).toBe(true);
    expect(isQuotationOpen('VIEWED', new Date('2026-12-01'), now)).toBe(false);
    expect(isQuotationOpen('DRAFT', new Date('2026-12-08'), now)).toBe(false);
  });
});

describe('order state machine', () => {
  it('dispatch requires confirmation first', () => {
    expect(canTransitionOrder('PLACED', 'DISPATCHED')).toBe(false);
    expect(canTransitionOrder('CONFIRMED', 'DISPATCHED')).toBe(true);
    expect(canTransitionOrder('FULFILLED', 'CANCELLED')).toBe(false);
  });
});

describe('quoteTotals', () => {
  it('computes lines, tax, charges, discount and advance in whole rupees', () => {
    const t = quoteTotals(
      [
        { description: 'Photography', quantity: 1, unitPrice: 50000, taxRatePct: 18 },
        { description: 'Album', quantity: 2, unitPrice: 7500, taxRatePct: 12 },
      ],
      [{ amount: 2000 }],
      5000,
      25,
    );
    expect(t.subtotal).toBe(65000);
    expect(t.taxTotal).toBe(9000 + 1800);
    expect(t.additionalChargesTotal).toBe(2000);
    expect(t.total).toBe(65000 + 10800 + 2000 - 5000);
    expect(t.advanceAmount).toBe(Math.round(t.total * 0.25));
  });

  it('never lets a discount make the total negative', () => {
    const t = quoteTotals([{ description: 'x', quantity: 1, unitPrice: 100, taxRatePct: 0 }], [], 999, 50);
    expect(t.total).toBe(0);
    expect(t.advanceAmount).toBe(0);
  });

  it('rounds fractional quantities', () => {
    const t = quoteTotals([{ description: 'Flowers (kg)', quantity: 2.5, unitPrice: 333, taxRatePct: 5 }], [], 0, 0);
    expect(t.subtotal).toBe(833);
    expect(t.taxTotal).toBe(42);
  });
});

describe('remainingCapacity', () => {
  it('respects blocks and capacity', () => {
    expect(remainingCapacity(2, 1, false)).toBe(1);
    expect(remainingCapacity(2, 2, false)).toBe(0);
    expect(remainingCapacity(5, 0, true)).toBe(0);
  });
});
