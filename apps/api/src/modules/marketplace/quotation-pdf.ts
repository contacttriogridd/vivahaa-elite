import { footnote, header, keyValues, renderPdf, rs, sectionTitle, table, totals } from '../../common/pdf';

interface QuotationForPdf {
  quotationNumber: string;
  revision: number;
  status: string;
  createdAt: Date;
  sentAt: Date | null;
  validUntil: Date;
  eventDate: Date | null;
  subtotal: number;
  taxTotal: number;
  discountAmount: number;
  additionalCharges: unknown;
  additionalChargesTotal: number;
  total: number;
  advancePct: { toString(): string };
  advanceAmount: number;
  terms: string | null;
  notes: string | null;
  items: { description: string; quantity: { toString(): string }; unitPrice: number; taxRatePct: { toString(): string }; lineTotal: number }[];
  business: { businessName: string; city: string; gstNumber: string | null };
  customer: { fullName: string };
  enquiry: { enquiryNumber: string; eventCity: string | null; guestCount: number | null };
}

const d = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : null);

export function quotationPdf(q: QuotationForPdf) {
  return renderPdf(
    (doc) => {
      header(
        doc,
        'QUOTATION',
        [['Quotation no.', q.quotationNumber], ['Revision', String(q.revision)], ['Issued', d(q.sentAt ?? q.createdAt)!], ['Valid until', d(q.validUntil)!]],
        { name: q.business.businessName, lines: [q.business.city, q.business.gstNumber ? `GSTIN: ${q.business.gstNumber}` : ''] },
      );
      keyValues(doc, [
        ['Prepared for', q.customer.fullName],
        ['Enquiry', q.enquiry.enquiryNumber],
        ['Event date', d(q.eventDate)],
        ['Event city', q.enquiry.eventCity],
        ['Guests', q.enquiry.guestCount?.toString()],
      ]);
      doc.moveDown(0.6);
      table(
        doc,
        [
          { label: 'Description', width: 215 },
          { label: 'Qty', width: 50, align: 'right' },
          { label: 'Rate', width: 85, align: 'right' },
          { label: 'Tax %', width: 50, align: 'right' },
          { label: 'Amount', width: 99, align: 'right' },
        ],
        q.items.map((i) => [i.description, i.quantity.toString(), rs(i.unitPrice), i.taxRatePct.toString(), rs(i.lineTotal)]),
      );
      const extras = (Array.isArray(q.additionalCharges) ? q.additionalCharges : []) as { label: string; amount: number }[];
      totals(doc, [
        ['Subtotal', rs(q.subtotal)],
        ['Tax', rs(q.taxTotal)],
        ...extras.map((e) => [e.label, rs(e.amount)] as [string, string]),
        ...(q.discountAmount ? ([['Discount', `- ${rs(q.discountAmount)}`]] as [string, string][]) : []),
        ['Total', rs(q.total), true],
        [`Advance (${q.advancePct.toString()}%)`, rs(q.advanceAmount)],
      ]);
      if (q.notes) {
        sectionTitle(doc, 'Notes');
        doc.text(q.notes, { width: 499 });
      }
      if (q.terms) {
        sectionTitle(doc, 'Terms & conditions');
        doc.fontSize(9).text(q.terms, { width: 499 });
      }
      footnote(doc, `Status: ${q.status}. Prepared by ${q.business.businessName} through Vivahaa Elite. Accept or request changes from your Vivahaa Elite account.`);
    },
    { title: q.quotationNumber },
  );
}
