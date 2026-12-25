'use client';

import { DOCUMENT_TYPES } from '@vivahaa/shared';
import { Star } from 'lucide-react';
import { useState } from 'react';
import { FileButton } from '@/components/portal/file-button';
import { ConfirmAction, Field, Select, StatusBadge } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api } from '@/lib/api';
import { fmtDate, label } from '@/lib/format';
import type { OwnProfile } from './profile-editor';

const MAX_PHOTOS = 6;
const VERIFICATION_TYPES = [
  { value: 'ID_DOCUMENT', label: 'Identity document' },
  { value: 'EDUCATION', label: 'Education certificate' },
  { value: 'INCOME', label: 'Income proof' },
  { value: 'DIVORCE_DECREE', label: 'Divorce decree / final order' },
];

export function PhotosPanel({ profile: p, onChange }: { profile: OwnProfile; onChange: () => void }) {
  const toast = useToast();
  const [vType, setVType] = useState('ID_DOCUMENT');
  const [docType, setDocType] = useState('AADHAAR');
  return (
    <div className="space-y-8">
      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="font-semibold text-wine">Photos</h3>
            <p className="text-sm text-ink-soft">Up to {MAX_PHOTOS} photos, JPEG, PNG or WebP. Each photo is checked by our team before members can see it. Who sees them is set in privacy settings.</p>
          </div>
          <FileButton
            accept="image/jpeg,image/png,image/webp"
            label="Add photo"
            disabled={p.photos.length >= MAX_PHOTOS}
            onFile={async (f) => {
              await api.upload('/profiles/me/photos', f);
              toast('Photo uploaded. It will appear to members once approved.');
              onChange();
            }}
          />
        </div>
        {p.photos.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line p-8 text-center text-sm text-ink-soft">No photos yet. Profiles with a photo receive far more responses.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-3">
            {p.photos.map((ph) => (
              <li key={ph.id} className="overflow-hidden rounded-2xl border border-line bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {ph.url && <img src={ph.url} alt="Your profile photo" className="aspect-square w-full object-cover" />}
                <div className="space-y-2 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge status={ph.moderationStatus} />
                    {ph.isPrimary && (
                      <span className="flex items-center gap-1 text-xs font-semibold text-gold-600">
                        <Star className="h-3.5 w-3.5" /> Main photo
                      </span>
                    )}
                  </div>
                  {ph.rejectionReason && <p className="text-xs text-danger">{ph.rejectionReason}</p>}
                  <div className="flex gap-2">
                    {!ph.isPrimary && (
                      <button type="button" className="btn-ghost btn-sm" onClick={async () => { await api.patch(`/profiles/me/photos/${ph.id}/primary`); onChange(); }}>
                        Make main
                      </button>
                    )}
                    <ConfirmAction label="Delete" title="Delete this photo?" danger confirmLabel="Delete" className="btn-ghost btn-sm text-danger" onConfirm={async () => { await api.del(`/profiles/me/photos/${ph.id}`); onChange(); }} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3 className="font-semibold text-wine">Horoscope chart</h3>
        <p className="mb-3 text-sm text-ink-soft">Upload a scan or photo of your jathagam (PDF or image). It is stored privately and shared according to your horoscope privacy setting.</p>
        <div className="flex flex-wrap items-center gap-3">
          {p.horoscope?.documentUrl && (
            <a className="btn-ghost btn-sm" href={p.horoscope.documentUrl} target="_blank" rel="noopener noreferrer">
              View uploaded chart
            </a>
          )}
          <FileButton
            accept="application/pdf,image/jpeg,image/png,image/webp"
            label={p.horoscope?.documentUrl ? 'Replace chart' : 'Upload chart'}
            onFile={async (f) => {
              await api.upload('/profiles/me/horoscope-document', f);
              toast('Horoscope chart saved');
              onChange();
            }}
          />
        </div>
      </section>

      <section>
        <h3 className="font-semibold text-wine">Verification</h3>
        <p className="mb-3 text-sm text-ink-soft">
          Documents are seen only by our verification team and are never shown to other members. A verified badge appears on your profile once a document is approved.
        </p>
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <Field label="What are you verifying?">
            <Select value={vType} onChange={setVType} options={VERIFICATION_TYPES} />
          </Field>
          <Field label="Document">
            <Select value={docType} onChange={setDocType} options={DOCUMENT_TYPES} />
          </Field>
          <div className="pb-1">
            <FileButton
              accept="application/pdf,image/jpeg,image/png,image/webp"
              label="Upload document"
              onFile={async (f) => {
                await api.upload('/profiles/me/verifications', f, { type: vType, documentType: docType });
                toast('Document received for review');
                onChange();
              }}
            />
          </div>
        </div>
        {p.verifications.length > 0 && (
          <ul className="mt-4 divide-y divide-line rounded-2xl border border-line">
            {p.verifications.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <div>
                  <p className="font-medium">
                    {VERIFICATION_TYPES.find((x) => x.value === v.type)?.label ?? label(v.type)}
                    {v.documentType && <span className="text-ink-soft"> · {DOCUMENT_TYPES.find((d) => d.value === v.documentType)?.label ?? v.documentType}</span>}
                  </p>
                  <p className="text-xs text-ink-soft">Uploaded {fmtDate(v.createdAt)}{v.note ? ` · ${v.note}` : ''}</p>
                </div>
                <StatusBadge status={v.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
