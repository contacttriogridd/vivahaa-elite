import clsx from 'clsx';
import Link from 'next/link';

/** Wordmark: a lotus-and-flame monogram with the name set in the display serif. */
export function Logo({ className, light }: { className?: string; light?: boolean }) {
  return (
    <Link href="/" className={clsx('group inline-flex items-center gap-2.5', className)} aria-label="Vivahaa Elite home">
      <svg viewBox="0 0 40 40" className="h-9 w-9 shrink-0" aria-hidden>
        <circle cx="20" cy="20" r="19" fill="none" stroke="#C5A46D" strokeWidth="1.2" />
        <path d="M20 9c3 4 3 8 0 12-3-4-3-8 0-12Z" fill={light ? '#FAF7F1' : '#641C32'} />
        <path d="M20 21c-4-2-8-2-11 1 3 3 7 4 11 1m0-2c4-2 8-2 11 1-3 3-7 4-11 1" fill="none" stroke="#C5A46D" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M12 28h16" stroke="#C5A46D" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
      <span className="leading-none">
        <span className={clsx('block font-display text-xl font-semibold tracking-tight', light ? 'text-ivory' : 'text-wine')}>Vivahaa</span>
        <span className="block text-[0.62rem] font-semibold uppercase tracking-[0.42em] text-gold-600">Elite</span>
      </span>
    </Link>
  );
}

/** Decorative divider: gold hairlines around a small diamond. */
export function Ornament({ className }: { className?: string }) {
  return (
    <div className={clsx('flex items-center gap-3', className)} aria-hidden>
      <span className="h-px flex-1 bg-gradient-to-r from-transparent to-gold" />
      <span className="h-2 w-2 rotate-45 border border-gold" />
      <span className="h-px flex-1 bg-gradient-to-l from-transparent to-gold" />
    </div>
  );
}
