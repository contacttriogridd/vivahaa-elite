/**
 * Browser API client. Requests go to the same origin (/api/v1, rewritten to the API by Next.js), so
 * the HttpOnly session cookies stay first-party. State-changing requests carry the CSRF header, and an
 * expired access token is refreshed once, transparently.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public fieldErrors?: Record<string, string>,
    public body?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export type Query = Record<string, string | number | boolean | undefined | null | string[]>;

export function qs(q?: Query): string {
  if (!q) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) v.forEach((x) => p.append(k, x));
    else p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

export function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : undefined;
}

async function ensureCsrf(): Promise<string> {
  const existing = readCookie('ve_csrf');
  if (existing) return existing;
  const r = await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
  const body = (await r.json().catch(() => ({}))) as { csrfToken?: string };
  return readCookie('ve_csrf') ?? body.csrfToken ?? '';
}

let refreshing: Promise<boolean> | null = null;
async function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const r = await fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'same-origin', headers: { 'x-csrf-token': await ensureCsrf() } });
      return r.ok;
    } catch {
      return false;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

async function toError(r: Response): Promise<ApiError> {
  const body = (await r.json().catch(() => ({}))) as { message?: string; code?: string; fieldErrors?: Record<string, string> };
  const fallback = r.status === 429 ? 'Too many requests. Please wait a moment.' : r.status >= 500 ? 'Something went wrong on our side. Please try again.' : 'Request failed.';
  return new ApiError(r.status, body.message || fallback, body.code, body.fieldErrors, body as Record<string, unknown>);
}

async function send(method: string, path: string, body?: unknown, retry = true): Promise<Response> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['x-csrf-token'] = await ensureCsrf();
  let r: Response;
  try {
    r = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      headers,
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check your connection and try again.');
  }
  const authPath = path.startsWith('/auth/') && path !== '/auth/me' && !path.startsWith('/auth/sessions') && path !== '/auth/ws-token';
  if (r.status === 401 && retry && !authPath && (await refreshSession())) return send(method, path, body, false);
  return r;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await send(method, path, body);
  if (!r.ok) throw await toError(r);
  if (r.status === 204) return undefined as T;
  const type = r.headers.get('content-type') ?? '';
  return (type.includes('application/json') ? await r.json() : await r.text()) as T;
}

export const api = {
  get: <T>(path: string, q?: Query) => request<T>('GET', path + qs(q)),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body ?? {}),
  del: <T>(path: string) => request<T>('DELETE', path),
  upload: <T>(path: string, file: File | Blob, fields: Record<string, string> = {}, fieldName = 'file') => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    fd.append(fieldName, file);
    return request<T>('POST', path, fd);
  },
};

/** Downloads a file response (PDF, CSV, XLSX) without exposing it at a shareable URL. */
export async function download(path: string, fallbackName: string) {
  const r = await send('GET', path);
  if (!r.ok) throw await toError(r);
  const blob = await r.blob();
  const cd = r.headers.get('content-disposition') ?? '';
  const name = /filename="?([^";]+)"?/.exec(cd)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Something went wrong.');

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
