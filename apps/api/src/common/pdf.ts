import PDFDocument from 'pdfkit';

/** Built-in PDF fonts have no ₹ glyph, so documents print amounts as "Rs. 1,23,456". */
export const rs = (n: number) => `Rs. ${Math.round(n).toLocaleString('en-IN')}`;

export const BRAND = { wine: '#641C32', gold: '#C5A46D', charcoal: '#242124', muted: '#6B6468', line: '#E9DCC6' };

export type Doc = PDFKit.PDFDocument;

export function renderPdf(build: (doc: Doc) => void, info: { title: string; subject?: string; layout?: 'portrait' | 'landscape' }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: info.layout ?? 'portrait', margin: 48, info: { Title: info.title, Subject: info.subject ?? info.title, Author: 'Vivahaa Elite' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      build(doc);
      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}

/** Letterhead: brand on the left, document title and meta on the right. */
export function header(doc: Doc, title: string, meta: [string, string][], seller?: { name: string; lines: string[] }) {
  const top = doc.y;
  const right = doc.page.width - 48;
  doc.fillColor(BRAND.wine).font('Times-Bold').fontSize(22).text(seller?.name || 'Vivahaa Elite', 48, top);
  doc.fillColor(BRAND.muted).font('Helvetica').fontSize(9);
  for (const l of seller?.lines ?? []) if (l) doc.text(l);
  doc.fillColor(BRAND.charcoal).font('Helvetica-Bold').fontSize(14).text(title, right - 227, top, { width: 227, align: 'right' });
  doc.font('Helvetica').fontSize(9).fillColor(BRAND.muted);
  for (const [k, v] of meta) doc.text(`${k}: ${v}`, right - 227, doc.y, { width: 227, align: 'right' });
  doc.moveDown(1.5);
  const y = Math.max(doc.y, top + 70);
  doc.moveTo(48, y).lineTo(right, y).strokeColor(BRAND.gold).lineWidth(1).stroke();
  doc.y = y + 14;
  doc.x = 48;
}

export function sectionTitle(doc: Doc, text: string) {
  doc.moveDown(0.6).fillColor(BRAND.wine).font('Times-Bold').fontSize(13).text(text, 48);
  doc.moveDown(0.3).fillColor(BRAND.charcoal).font('Helvetica').fontSize(10);
}

export function keyValues(doc: Doc, rows: [string, string | null | undefined][]) {
  for (const [k, v] of rows) {
    if (v == null || v === '') continue;
    const y = doc.y;
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(BRAND.muted).text(k, 48, y, { width: 150 });
    doc.font('Helvetica').fontSize(10).fillColor(BRAND.charcoal).text(v, 205, y, { width: 342 });
    doc.moveDown(0.25);
  }
}

export interface Column {
  label: string;
  width: number;
  align?: 'left' | 'right' | 'center';
}

export function table(doc: Doc, columns: Column[], rows: string[][], opts: { fontSize?: number } = {}) {
  const x0 = 48;
  const size = opts.fontSize ?? 9.5;
  const drawRow = (cells: string[], bold: boolean) => {
    if (doc.y > doc.page.height - 82) {
      doc.addPage();
      if (!bold) drawRow(columns.map((c) => c.label), true);
    }
    const y = doc.y;
    let x = x0;
    let h = 0;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(bold ? BRAND.wine : BRAND.charcoal);
    cells.forEach((c, i) => {
      const col = columns[i];
      doc.text(c, x + 4, y + 5, { width: col.width - 8, align: col.align ?? 'left' });
      h = Math.max(h, doc.y - y + 5);
      x += col.width;
    });
    doc.moveTo(x0, y + h).lineTo(x0 + columns.reduce((s, c) => s + c.width, 0), y + h).strokeColor(BRAND.line).lineWidth(0.5).stroke();
    doc.y = y + h;
  };
  drawRow(columns.map((c) => c.label), true);
  for (const r of rows) drawRow(r, false);
  doc.x = x0;
  doc.moveDown(0.5);
}

export function totals(doc: Doc, rows: [string, string, boolean?][]) {
  for (const [k, v, strong] of rows) {
    const y = doc.y;
    doc.font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(strong ? 11 : 10).fillColor(BRAND.charcoal);
    doc.text(k, 330, y, { width: 120, align: 'right' });
    doc.text(v, 450, y, { width: 97, align: 'right' });
    doc.moveDown(0.2);
  }
  doc.x = 48;
}

export function footnote(doc: Doc, text: string) {
  doc.moveDown(1).font('Helvetica-Oblique').fontSize(8.5).fillColor(BRAND.muted).text(text, 48, doc.y, { width: 499 });
}
