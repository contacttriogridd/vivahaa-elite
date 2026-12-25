'use client';

import { contactFormSchema } from '@vivahaa/shared';
import { useState } from 'react';
import { ErrorNote, Field, Notice, Spinner, useForm } from '@/components/ui';
import { api } from '@/lib/api';

export function ContactForm() {
  const [sent, setSent] = useState(false);
  const f = useForm({ name: '', email: '', phone: '', subject: '', message: '' }, contactFormSchema);
  if (sent) return <Notice tone="good">Thank you. Your message has reached our team and we will reply by email.</Notice>;
  return (
    <form
      className="card space-y-4 p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await f.submit((v) => api.post('/cms/contact', v));
        if (r !== undefined) setSent(true);
      }}
      noValidate
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your name" error={f.errors.name} required>
          <input className="input" value={f.values.name} onChange={(e) => f.set('name', e.target.value)} autoComplete="name" />
        </Field>
        <Field label="Email" error={f.errors.email} required>
          <input className="input" type="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} autoComplete="email" />
        </Field>
        <Field label="Mobile (optional)" error={f.errors.phone}>
          <input className="input" inputMode="numeric" value={f.values.phone} onChange={(e) => f.set('phone', e.target.value)} autoComplete="tel-national" />
        </Field>
        <Field label="Subject" error={f.errors.subject} required>
          <input className="input" value={f.values.subject} onChange={(e) => f.set('subject', e.target.value)} />
        </Field>
      </div>
      <Field label="Message" error={f.errors.message} required>
        <textarea className="input min-h-36" value={f.values.message} onChange={(e) => f.set('message', e.target.value)} />
      </Field>
      {f.formError && <ErrorNote error={f.formError} />}
      <p className="text-xs text-ink-soft">We use these details only to reply to your message.</p>
      <button className="btn-primary" disabled={f.pending}>
        {f.pending && <Spinner />} Send message
      </button>
    </form>
  );
}
