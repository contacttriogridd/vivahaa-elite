import clsx from 'clsx';
import { Check, Crown } from 'lucide-react';
import type { ReactNode } from 'react';
import { rupees } from '@/lib/format';
import type { Plan } from '@/lib/types';

/** One membership plan, as configured by the administrator. */
export function PlanCard({ plan, action, current }: { plan: Plan; action?: ReactNode; current?: boolean }) {
  const discounted = plan.effectivePrice < plan.price;
  const elite = plan.group === 'ELITE';
  return (
    <article
      className={clsx(
        'relative flex flex-col rounded-[var(--radius-card)] border p-6 shadow-soft',
        elite ? 'border-gold bg-wine text-ivory' : plan.isRecommended ? 'border-burgundy bg-white' : 'border-line bg-white/80',
      )}
    >
      {plan.isRecommended && !elite && <span className="absolute -top-3 left-6 rounded-full bg-burgundy px-3 py-1 text-xs font-semibold text-ivory">Recommended</span>}
      {elite && (
        <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full bg-gold px-3 py-1 text-xs font-semibold text-wine">
          <Crown className="h-3.5 w-3.5" /> Elite
        </span>
      )}
      <h3 className={clsx('text-2xl', elite && '!text-ivory')}>{plan.name}</h3>
      {plan.description && <p className={clsx('mt-1 text-sm', elite ? 'text-champagne/80' : 'text-ink-soft')}>{plan.description}</p>}
      <p className="mt-5 flex items-baseline gap-2">
        <span className={clsx('font-display text-4xl', elite ? 'text-gold' : 'text-wine')}>{plan.effectivePrice === 0 ? 'Free' : rupees(plan.effectivePrice)}</span>
        {discounted && <span className="text-sm line-through opacity-60">{rupees(plan.price)}</span>}
        {plan.effectivePrice > 0 && <span className="text-sm opacity-70">/ {plan.durationDays} days</span>}
      </p>
      <ul className="mt-5 flex-1 space-y-2 text-sm">
        {[...plan.displayFeatures, ...plan.eliteBenefits].map((f) => (
          <li key={f} className="flex gap-2">
            <Check className={clsx('mt-0.5 h-4 w-4 shrink-0', elite ? 'text-gold' : 'text-success')} /> {f}
          </li>
        ))}
      </ul>
      {current && <p className="mt-5 text-sm font-semibold">Your current plan</p>}
      {action && <div className="mt-6">{action}</div>}
    </article>
  );
}
