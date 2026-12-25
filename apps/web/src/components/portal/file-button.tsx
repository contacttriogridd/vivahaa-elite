'use client';

import { Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { ErrorNote, Spinner } from '@/components/ui';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const IMAGE_TYPES = 'image/jpeg,image/png,image/webp';
export const DOCUMENT_FILE_TYPES = 'application/pdf,image/jpeg,image/png,image/webp';

/** A button that opens the file picker and runs `onFile`; shows progress and any error inline. */
export function FileButton({ accept, label: text, onFile, disabled, className = 'btn-outline btn-sm' }: { accept: string; label: string; onFile: (f: File) => Promise<void>; disabled?: boolean; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <div>
      <input
        ref={ref}
        type="file"
        accept={accept}
        className="sr-only"
        aria-label={text}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (file.size > MAX_UPLOAD_BYTES) {
            setError(new Error('Files must be 10 MB or smaller.'));
            return;
          }
          setPending(true);
          setError(null);
          try {
            await onFile(file);
          } catch (err) {
            setError(err);
          } finally {
            setPending(false);
          }
        }}
      />
      <button type="button" className={className} disabled={disabled || pending} onClick={() => ref.current?.click()}>
        {pending ? <Spinner /> : <Upload className="h-4 w-4" />} {text}
      </button>
      {error ? <div className="mt-2"><ErrorNote error={error} /></div> : null}
    </div>
  );
}
