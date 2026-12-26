'use client';

import clsx from 'clsx';
import { AlertCircle, ChevronLeft, ChevronRight, X } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { ZodTypeAny } from 'zod';
import { ApiError } from '@/lib/api';
import { rupees as rupeesText, label as statusText } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

export { clsx };

// ── Layout pieces ───────────────────────────────────────────────────────────

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="eyebrow mb-1">{eyebrow}</p>}
        <h1 className="text-2xl font-semibold md:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('card p-5', className)}>
      {(title || actions) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-lg font-semibold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, href }: { label: string; value: ReactNode; hint?: ReactNode; href?: string }) {
  const body = (
    <>
      <p className="text-xs font-semibold uppercase tracking-wider text-ink-soft">{label}</p>
      <p className="mt-2 font-display text-3xl text-wine">{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-soft">{hint}</p>}
    </>
  );
  return href ? (
    <Link href={href} className="card block p-5 transition hover:shadow-lift">
      {body}
    </Link>
  ) : (
    <div className="card p-5">{body}</div>
  );
}

const TONES: Record<string, string> = {
  good: 'bg-success/10 text-success border-success/25',
  warn: 'bg-warning/10 text-warning border-warning/25',
  bad: 'bg-danger/10 text-danger border-danger/25',
  info: 'bg-burgundy-50 text-burgundy border-burgundy/20',
  muted: 'bg-champagne/50 text-ink-soft border-line',
  gold: 'bg-gold-100 text-wine border-gold/40',
};
const STATUS_TONE: Record<string, keyof typeof TONES> = {
  ACTIVE: 'good', APPROVED: 'good', CONFIRMED: 'good', COMPLETED: 'good', CAPTURED: 'good', ACCEPTED: 'good', PAID: 'good', PUBLISHED: 'good',
  PROCESSED: 'good', DELIVERED: 'good', RESOLVED: 'good', VERIFIED: 'good', CLOSED: 'muted', CONVERTED: 'good',
  PENDING: 'warn', PENDING_REVIEW: 'warn', PENDING_PAYMENT: 'warn', AWAITING_PAYMENT: 'warn', SENT: 'info', VIEWED: 'info', NEW: 'info',
  RESPONSE_PENDING: 'warn', QUOTATION_SENT: 'info', NEGOTIATION: 'info', IN_PROGRESS: 'info', OPEN: 'info', QUOTED: 'info', RESPONDED: 'info',
  REVISION_REQUESTED: 'warn', CHANGES_REQUESTED: 'warn', REFUND_PENDING: 'warn', PROCESSING: 'warn', AWAITING_USER: 'warn', DISPATCHED: 'info',
  DRAFT: 'muted', EXPIRED: 'muted', WITHDRAWN: 'muted', SUPERSEDED: 'muted', HIDDEN: 'muted', DEACTIVATED: 'muted', INCOMPLETE: 'muted',
  REJECTED: 'bad', DECLINED: 'bad', CANCELLED: 'bad', FAILED: 'bad', SUSPENDED: 'bad', REFUNDED: 'muted', PARTIALLY_REFUNDED: 'warn', BLOCKED: 'bad',
  DELETION_REQUESTED: 'bad', ENQUIRY_RECEIVED: 'info',
};
export function Badge({ children, tone = 'muted' }: { children: ReactNode; tone?: keyof typeof TONES }) {
  return <span className={clsx('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold', TONES[tone])}>{children}</span>;
}
export function StatusBadge({ status }: { status?: string | null }) {
  if (!status) return null;
  return <Badge tone={STATUS_TONE[status] ?? 'muted'}>{statusText(status)}</Badge>;
}
/** Marks payment rows written by the demo seed: no money moved for them. */
export function SampleTag({ provider }: { provider?: string | null }) {
  return provider === 'SAMPLE' ? <Badge tone="warn">Sample</Badge> : null;
}
/** A payment amount, tagged when the row is a demo sample. */
export function PaymentAmount({ amount, provider }: { amount: number; provider?: string | null }) {
  return (
    <span className="inline-flex items-center gap-2">
      {rupeesText(amount)}
      <SampleTag provider={provider} />
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={clsx('inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent', className)} aria-hidden />;
}

export function Loading() {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-3 py-10 text-sm text-ink-soft" role="status">
      <Spinner className="text-gold-600" /> {t.common.loading}
    </div>
  );
}

export function Empty({ title, children, action }: { title?: string; children?: ReactNode; action?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="kolam-bg rounded-[var(--radius-card)] border border-dashed border-line px-6 py-12 text-center">
      <p className="font-display text-lg text-wine">{title ?? t.common.noResults}</p>
      {children && <div className="mx-auto mt-2 max-w-md text-sm text-ink-soft">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  if (!error) return null;
  const msg = error instanceof ApiError || error instanceof Error ? error.message : String(error);
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-danger/25 bg-danger/5 px-4 py-3 text-sm text-danger">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="flex-1">{msg}</div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="font-semibold underline">
          {t.common.retry}
        </button>
      )}
    </div>
  );
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'good' }) {
  return <div className={clsx('rounded-xl border px-4 py-3 text-sm', TONES[tone])}>{children}</div>;
}

// ── Forms ───────────────────────────────────────────────────────────────────

export function Field({ label, error, hint, children, className, required }: { label: ReactNode; error?: string; hint?: ReactNode; children: ReactNode; className?: string; required?: boolean }) {
  return (
    <label className={clsx('block', className)}>
      <span className="label">
        {label}
        {required && <span className="text-danger"> *</span>}
      </span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-ink-soft">{hint}</span>}
      {error && <span className="mt-1 block text-xs font-medium text-danger">{error}</span>}
    </label>
  );
}

export function Select({ value, onChange, options, placeholder, className, ...rest }: {
  value: string | undefined | null;
  onChange: (v: string) => void;
  options: ReadonlyArray<{ value: string; label: string; labelTa?: string }>;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  'aria-label'?: string;
  name?: string;
}) {
  const { label } = useI18n();
  return (
    <select className={clsx('input', className)} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {label(o)}
        </option>
      ))}
    </select>
  );
}

export function MultiCheck({ value, onChange, options, columns = 2 }: { value: string[]; onChange: (v: string[]) => void; options: ReadonlyArray<{ value: string; label: string; labelTa?: string }>; columns?: number }) {
  const { label } = useI18n();
  return (
    <div className={clsx('grid gap-2', columns === 3 ? 'sm:grid-cols-3' : columns === 1 ? '' : 'sm:grid-cols-2')}>
      {options.map((o) => (
        <label key={o.value} className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-burgundy" checked={value.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...value, o.value] : value.filter((v) => v !== o.value))} />
          {label(o)}
        </label>
      ))}
    </div>
  );
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex items-start gap-2.5 text-sm">
      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-burgundy" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

/** Tags typed as comma-separated text. */
export function TagInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState(value.join(', '));
  useEffect(() => setText(value.join(', ')), [value]);
  return (
    <input
      className="input"
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onChange(text.split(',').map((s) => s.trim()).filter(Boolean))}
    />
  );
}

/**
 * Small form-state helper: values, per-field errors (client zod check first, then server fieldErrors),
 * and a submit wrapper with pending state.
 */
export function useForm<T extends Record<string, unknown>>(initial: T, schema?: ZodTypeAny) {
  const [values, setValues] = useState<T>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const set = useCallback(<K extends keyof T>(k: K, v: T[K]) => {
    setValues((s) => ({ ...s, [k]: v }));
    setErrors((e) => {
      if (!e[k as string]) return e;
      const { [k as string]: _drop, ...rest } = e;
      void _drop;
      return rest;
    });
  }, []);
  const submit = useCallback(
    async <R,>(fn: (v: T) => Promise<R>): Promise<R | undefined> => {
      setFormError(null);
      let payload: T = values;
      if (schema) {
        const parsed = schema.safeParse(values);
        if (!parsed.success) {
          const fe: Record<string, string> = {};
          for (const i of parsed.error.issues) fe[i.path.join('.') || '_'] ??= i.message;
          setErrors(fe);
          setFormError('Please correct the highlighted fields.');
          return undefined;
        }
        payload = parsed.data as T;
      }
      setPending(true);
      try {
        const r = await fn(payload);
        setErrors({});
        return r;
      } catch (e) {
        if (e instanceof ApiError) {
          setErrors(e.fieldErrors ?? {});
          setFormError(e.message);
        } else setFormError('Something went wrong.');
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [values, schema],
  );
  return { values, set, setValues, errors, setErrors, formError, setFormError, pending, submit };
}

// ── Overlays & actions ──────────────────────────────────────────────────────

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useI18n();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      className={clsx('m-auto w-[calc(100%-2rem)] rounded-[var(--radius-card)] border border-line bg-ivory p-0 text-charcoal shadow-lift backdrop:bg-wine/40', wide ? 'max-w-3xl' : 'max-w-lg')}
    >
      {open && (
        <div className="p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 className="text-xl font-semibold">{title}</h2>
            <button type="button" onClick={onClose} className="rounded-full p-1 text-ink-soft hover:bg-champagne" aria-label={t.common.close}>
              <X className="h-5 w-5" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

/**
 * A button that asks for confirmation (and optionally a reason) in a dialog before running an action.
 * Used for every destructive or decision action so nothing irreversible happens on a single click.
 */
export function ConfirmAction({ label, title, description, confirmLabel, onConfirm, reason, reasonLabel = 'Reason', reasonMin = 3, className = 'btn-outline btn-sm', danger }: {
  label: ReactNode;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  onConfirm: (reason: string) => Promise<unknown>;
  reason?: 'required' | 'optional';
  reasonLabel?: string;
  reasonMin?: number;
  className?: string;
  danger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const id = useId();
  const { t } = useI18n();
  const go = async () => {
    if (reason === 'required' && text.trim().length < reasonMin) {
      setError(new Error(`Please enter a reason (at least ${reasonMin} characters).`));
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onConfirm(text.trim());
      setOpen(false);
      setText('');
    } catch (e) {
      setError(e);
    } finally {
      setPending(false);
    }
  };
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={title}>
        {description && <div className="mb-4 text-sm text-ink-soft">{description}</div>}
        {reason && (
          <div className="mb-4">
            <label htmlFor={id} className="label">
              {reasonLabel}
              {reason === 'required' && <span className="text-danger"> *</span>}
            </label>
            <textarea id={id} className="input min-h-24" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        )}
        <ErrorNote error={error} />
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
            {t.common.cancel}
          </button>
          <button type="button" className={danger ? 'btn-danger' : 'btn-primary'} disabled={pending} onClick={go}>
            {pending && <Spinner />} {confirmLabel ?? title}
          </button>
        </div>
      </Modal>
    </>
  );
}

// ── Lists ───────────────────────────────────────────────────────────────────

export function Pagination({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (p: number) => void }) {
  const { t } = useI18n();
  if (totalPages <= 1) return null;
  return (
    <nav className="mt-5 flex items-center justify-center gap-3 text-sm" aria-label="Pagination">
      <button type="button" className="btn-ghost btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft className="h-4 w-4" /> {t.common.previous}
      </button>
      <span className="text-ink-soft">
        {t.common.page} {page} {t.common.of} {totalPages}
      </span>
      <button type="button" className="btn-ghost btn-sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
        {t.common.next} <ChevronRight className="h-4 w-4" />
      </button>
    </nav>
  );
}

export interface Column<R> {
  header: ReactNode;
  cell: (row: R) => ReactNode;
  className?: string;
}
export function DataTable<R>({ rows, columns, rowKey, empty }: { rows: R[]; columns: Column<R>[]; rowKey: (r: R) => string; empty?: ReactNode }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="card overflow-x-auto p-0">
      <table className="table-base">
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={i} className={c.className}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)} className="hover:bg-champagne/25">
              {columns.map((c, i) => (
                <td key={i} className={c.className}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Tabs<K extends string>({ tabs, value, onChange }: { tabs: ReadonlyArray<{ key: K; label: ReactNode }>; value: K; onChange: (k: K) => void }) {
  return (
    <div className="mb-5 flex flex-wrap gap-1 rounded-full border border-line bg-white/70 p-1" role="tablist">
      {tabs.map((tb) => (
        <button
          key={tb.key}
          role="tab"
          type="button"
          aria-selected={value === tb.key}
          onClick={() => onChange(tb.key)}
          className={clsx('rounded-full px-4 py-1.5 text-sm font-semibold transition', value === tb.key ? 'bg-burgundy text-ivory' : 'text-ink-soft hover:text-burgundy')}
        >
          {tb.label}
        </button>
      ))}
    </div>
  );
}

export function KeyValues({ items }: { items: Array<[ReactNode, ReactNode] | false | null | undefined> }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {items.filter(Boolean).map((it, i) => {
        const [k, v] = it as [ReactNode, ReactNode];
        return (
          <div key={i}>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{k}</dt>
            <dd className="mt-0.5 text-charcoal">{v ?? '—'}</dd>
          </div>
        );
      })}
    </dl>
  );
}
