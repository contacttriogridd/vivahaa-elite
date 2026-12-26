/**
 * Shared helpers for the demo data scripts (seed-demo.mjs and seed-demo-extra.mjs). They drive a running
 * API the way the web app does; nothing here writes to the database directly.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import * as path from 'node:path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';

export const DOMAIN = 'sample.vivahaa.test';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * A small browser-like client: keeps cookies, sends the CSRF header, signs in again when a session
 * expires and waits out the API's rate limit instead of failing.
 */
export class Client {
  cookies = new Map();
  csrf = '';
  email = undefined;

  /** @param {string} api base URL without /api/v1; @param {(email: string) => string} passwordFor */
  constructor(api, passwordFor) {
    this.api = api.replace(/\/$/, '');
    this.passwordFor = passwordFor;
  }

  async init() {
    const r = await this.req('GET', '/auth/csrf');
    this.csrf = r.body.csrfToken;
    return this;
  }

  async req(method, p, body, form) {
    for (let attempt = 0; ; attempt++) {
      const headers = { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') };
      if (method !== 'GET') headers['x-csrf-token'] = this.csrf;
      let payload;
      if (form) payload = form();
      else if (body !== undefined) {
        headers['content-type'] = 'application/json';
        payload = JSON.stringify(body);
      }
      const res = await fetch(`${this.api}/api/v1${p}`, { method, headers, body: payload });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        this.cookies.set(pair.slice(0, i), pair.slice(i + 1));
      }
      const text = await res.text();
      let json = text;
      try {
        json = JSON.parse(text);
      } catch {
        /* not JSON */
      }
      if (json && json.csrfToken) this.csrf = json.csrfToken;
      if (this.cookies.get('ve_csrf')) this.csrf = decodeURIComponent(this.cookies.get('ve_csrf'));
      if (res.status === 429 && attempt < 4) {
        const wait = Number(res.headers.get('retry-after')) || 30;
        console.log(`  (rate limited on ${p}; waiting ${wait}s)`);
        await sleep((wait + 1) * 1000);
        continue;
      }
      return { status: res.status, body: json };
    }
  }

  async must(method, p, body) {
    let r = await this.req(method, p, body);
    // Sign-ins are short-lived; a long run can outlast one, so sign in again once.
    if (r.status === 401 && this.email) {
      await this.signIn(this.email);
      r = await this.req(method, p, body);
    }
    if (r.status >= 300) throw new Error(`${method} ${p} -> ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  }

  async signIn(email) {
    this.email = email;
    this.cookies.clear();
    await this.init();
    const r = await this.req('POST', '/auth/login', { email, password: this.passwordFor(email) });
    if (r.status >= 300) throw new Error(`sign in ${email} -> ${r.status} ${JSON.stringify(r.body)}`);
    return this;
  }

  async upload(p, buffer, filename, type, fields = {}) {
    const form = () => {
      const f = new FormData();
      for (const [k, v] of Object.entries(fields)) f.append(k, v);
      f.append('file', new Blob([buffer], { type }), filename);
      return f;
    };
    const r = await this.req('POST', p, undefined, form);
    if (r.status >= 300) throw new Error(`upload ${p} -> ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  }
}

/** The newest code emailed to `to`, read from the API's development mail folder. */
export async function emailCode(mailDir, to) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    let files = [];
    try {
      files = readdirSync(mailDir)
        .filter((f) => f.endsWith('.eml'))
        .map((f) => ({ f, t: statSync(path.join(mailDir, f)).mtimeMs }))
        .sort((a, b) => b.t - a.t);
    } catch {
      /* folder not created yet */
    }
    for (const { f } of files) {
      const raw = readFileSync(path.join(mailDir, f), 'utf8');
      if (!raw.includes(`To: ${to}`)) continue;
      const code = /\b(\d{6})\b/.exec(raw.split('Content-Type: text/plain')[1] ?? raw)?.[1];
      if (code) return code;
    }
    await sleep(300);
  }
  throw new Error(`No code emailed to ${to}`);
}

const escapeXml = (s) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

/** A plain monogram logo, so sample businesses do not borrow anyone's real artwork. */
export function monogram(text) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320">
    <rect width="320" height="320" fill="#641C32"/>
    <circle cx="160" cy="160" r="120" fill="none" stroke="#C5A46D" stroke-width="6"/>
    <text x="160" y="190" font-family="Georgia, serif" font-size="96" fill="#FAF7F1" text-anchor="middle">${escapeXml(text)}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * An initials avatar for a sample member. Sample people are fictional, so they get no photograph of a
 * face; this is plainly a placeholder.
 */
export function avatar(initials, variant = 0) {
  const [bg, ring] = [['#E9DCC6', '#C5A46D'], ['#F3EBDD', '#641C32'], ['#EFE4D2', '#401324']][variant % 3];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000">
    <rect width="800" height="1000" fill="${bg}"/>
    <circle cx="400" cy="460" r="250" fill="#FAF7F1" stroke="${ring}" stroke-width="10"/>
    <text x="400" y="530" font-family="Georgia, serif" font-size="200" fill="#641C32" text-anchor="middle">${escapeXml(initials)}</text>
    <text x="400" y="900" font-family="Georgia, serif" font-size="34" fill="#401324" text-anchor="middle" opacity="0.7">Sample profile</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
}

/** Decorative artwork in the brand palette for sample covers and portfolios: arches, kolam dots, garlands. */
export function artwork(kind, title, width = 1600, height = 900) {
  const cx = width / 2;
  let motif = '';
  if (kind === 'arch') {
    for (let i = 0; i < 4; i++) {
      const r = height * (0.42 - i * 0.07);
      motif += `<path d="M ${cx - r} ${height * 0.85} L ${cx - r} ${height * 0.55} A ${r} ${r} 0 0 1 ${cx + r} ${height * 0.55} L ${cx + r} ${height * 0.85}" fill="none" stroke="#C5A46D" stroke-width="${6 - i}" opacity="${1 - i * 0.18}"/>`;
    }
  } else if (kind === 'kolam') {
    for (let x = 0; x < 9; x++)
      for (let y = 0; y < 5; y++) {
        const px = cx - 320 + x * 80;
        const py = height * 0.18 + y * 80;
        motif += `<circle cx="${px}" cy="${py}" r="6" fill="#C5A46D"/>`;
        if ((x + y) % 2 === 0) motif += `<circle cx="${px}" cy="${py}" r="34" fill="none" stroke="#E9DCC6" stroke-width="3" opacity="0.8"/>`;
      }
  } else {
    for (let i = 0; i < 26; i++) {
      const t = i / 25;
      const px = width * 0.08 + t * width * 0.84;
      const py = height * 0.2 + Math.sin(t * Math.PI) * height * 0.22;
      motif += `<circle cx="${px}" cy="${py}" r="${16 + (i % 3) * 4}" fill="${i % 2 ? '#E8A33D' : '#F2C14E'}" opacity="0.92"/>`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#641C32"/><stop offset="1" stop-color="#401324"/></linearGradient></defs>
    <rect width="${width}" height="${height}" fill="url(#g)"/>
    ${motif}
    <text x="${cx}" y="${height * 0.9}" font-family="Georgia, serif" font-size="${Math.round(height * 0.06)}" fill="#FAF7F1" text-anchor="middle">${escapeXml(title)}</text>
    <text x="${width - 24}" y="${height - 20}" font-family="Arial, sans-serif" font-size="${Math.round(height * 0.025)}" fill="#E9DCC6" text-anchor="end" opacity="0.8">Sample image</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 86 }).toBuffer();
}

/**
 * Submitting a business requires a verification document. Sample businesses get this placeholder, which
 * says plainly that it is not a real document; it is left unreviewed, so no business shows as verified.
 */
export function placeholderPdf(businessName) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 64 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.fontSize(20).text('SAMPLE PLACEHOLDER - NOT A REAL DOCUMENT', { align: 'center' });
    doc.moveDown().fontSize(12).text(`Uploaded by the demo data script for "${businessName}", a sample listing on a Vivahaa Elite demonstration site. It is not an identity, tax or business document and must never be accepted as verification.`);
    doc.end();
  });
}

/** A date `days` from today in India, as YYYY-MM-DD (the API counts event dates in IST). */
export function istDate(days = 0) {
  const ist = new Date(Date.now() + 5.5 * 3_600_000 + days * 86_400_000);
  return ist.toISOString().slice(0, 10);
}
