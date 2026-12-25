'use client';

import { useState } from 'react';
import { FileButton, IMAGE_TYPES } from '@/components/portal/file-button';
import { ConfirmAction, Empty, ErrorNote, Field, Loading, PageHeader, Select } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks';

const MAX_PORTFOLIO = 40;

interface PortfolioImage {
  id: string;
  serviceId: string | null;
  kind: 'PORTFOLIO' | 'SERVICE';
  caption: string | null;
  url: string | null;
}

export function PortfolioPage() {
  const images = useApi<PortfolioImage[]>('/business/me/images');
  const services = useApi<{ id: string; title: string }[]>('/business/me/services');
  const toast = useToast();
  const [serviceId, setServiceId] = useState('');
  const [caption, setCaption] = useState('');
  if (images.error) return <ErrorNote error={images.error} onRetry={images.reload} />;
  if (!images.data) return <Loading />;
  const full = images.data.length >= MAX_PORTFOLIO;
  const serviceTitle = (id: string | null) => services.data?.find((s) => s.id === id)?.title;
  return (
    <>
      <PageHeader title="Portfolio" subtitle={`Photos of your own work. Up to ${MAX_PORTFOLIO} images, 10 MB each. Only upload photos you have the right to use.`} />
      <div className="card mb-6 p-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Service (optional)">
            <Select value={serviceId} onChange={setServiceId} options={(services.data ?? []).map((s) => ({ value: s.id, label: s.title }))} placeholder="Whole business" />
          </Field>
          <Field label="Caption (optional)">
            <input className="input" maxLength={150} value={caption} onChange={(e) => setCaption(e.target.value)} />
          </Field>
          <FileButton
            accept={IMAGE_TYPES}
            label="Upload image"
            className="btn-primary"
            disabled={full}
            onFile={async (file) => {
              const fields: Record<string, string> = {};
              if (serviceId) fields.serviceId = serviceId;
              if (caption.trim()) fields.caption = caption.trim();
              await api.upload('/business/me/images', file, fields);
              toast('Image added');
              setCaption('');
              void images.reload();
            }}
          />
        </div>
        <p className="mt-2 text-xs text-ink-soft">{images.data.length} of {MAX_PORTFOLIO} used.</p>
      </div>
      {images.data.length === 0 ? (
        <Empty title="No images yet">Customers decide faster when they can see your past work.</Empty>
      ) : (
        <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {images.data.map((img) => (
            <li key={img.id} className="overflow-hidden rounded-xl border border-line bg-ivory">
              <div className="aspect-square bg-champagne/40">
                {img.url && <img src={img.url} alt={img.caption ?? 'Portfolio image'} className="h-full w-full object-cover" loading="lazy" />}
              </div>
              <div className="flex items-start justify-between gap-2 p-3 text-xs">
                <div className="min-w-0">
                  {img.caption && <p className="truncate font-medium">{img.caption}</p>}
                  <p className="truncate text-ink-soft">{serviceTitle(img.serviceId) ?? 'Whole business'}</p>
                </div>
                <ConfirmAction
                  label="Delete"
                  danger
                  className="btn-ghost btn-sm text-danger"
                  title="Delete this image?"
                  confirmLabel="Delete"
                  onConfirm={async () => {
                    await api.del(`/business/me/images/${img.id}`);
                    void images.reload();
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
