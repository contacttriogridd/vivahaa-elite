'use client';

import { privacySchema, VISIBILITY_LABELS, VISIBILITY_LEVELS, type PrivacySettings } from '@vivahaa/shared';
import { useEffect } from 'react';
import { Card, Check, ErrorNote, Field, Loading, Select, Spinner, useForm } from '@/components/ui';
import { useToast } from '@/components/toast';
import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks';

const LEVEL_OPTIONS = VISIBILITY_LEVELS.map((v) => ({ value: v, label: VISIBILITY_LABELS[v] }));
const ROWS: { key: keyof PrivacySettings; label: string; hint: string }[] = [
  { key: 'photoVisibility', label: 'Photos', hint: 'Others see a placeholder until they qualify.' },
  { key: 'contactVisibility', label: 'My mobile number and email', hint: 'Revealed only when a member asks to see them and qualifies.' },
  { key: 'horoscopeVisibility', label: 'Horoscope details', hint: 'Star, rasi, dosham, birth time and chart.' },
  { key: 'incomeVisibility', label: 'Income', hint: 'Your income bracket and exact income.' },
  { key: 'familyContactVisibility', label: "Parents' phone numbers", hint: 'From the family step.' },
  { key: 'assetVisibility', label: 'Family assets', hint: 'From the assets step.' },
];

const EMPTY: PrivacySettings = {
  profileVisibility: 'VISIBLE', photoVisibility: 'MEMBERS', contactVisibility: 'ACCEPTED_INTERESTS', horoscopeVisibility: 'MEMBERS',
  incomeVisibility: 'ACCEPTED_INTERESTS', familyContactVisibility: 'HIDDEN', assetVisibility: 'HIDDEN', showLastActive: true,
  showProfileViews: true, displayNameMode: 'FIRST_NAME',
};

export function PrivacyPanel() {
  const current = useApi<PrivacySettings>('/profiles/me/privacy');
  const f = useForm<PrivacySettings>(EMPTY, privacySchema);
  const toast = useToast();
  const { setValues } = f;
  useEffect(() => {
    if (current.data) {
      const d = current.data;
      setValues(Object.fromEntries(Object.keys(EMPTY).map((k) => [k, d[k as keyof PrivacySettings]])) as PrivacySettings);
    }
  }, [current.data, setValues]);
  if (current.error) return <ErrorNote error={current.error} onRetry={current.reload} />;
  if (!current.data) return <Loading />;
  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await f.submit((v) => api.put('/profiles/me/privacy', v))) toast('Privacy settings saved');
      }}
    >
      <Card title="Profile visibility">
        <div className="space-y-4">
          <Check checked={f.values.profileVisibility === 'HIDDEN'} onChange={(v) => f.set('profileVisibility', v ? 'HIDDEN' : 'VISIBLE')}>
            Hide my profile from search and recommendations. Members you are already talking to can still message you.
          </Check>
          <Field label="How my name appears before an interest is accepted">
            <Select
              value={f.values.displayNameMode}
              onChange={(v) => f.set('displayNameMode', v as PrivacySettings['displayNameMode'])}
              options={[
                { value: 'FULL_NAME', label: 'Full name' },
                { value: 'FIRST_NAME', label: 'First name only' },
                { value: 'INITIALS', label: 'Initials only' },
              ]}
            />
          </Field>
          <Check checked={f.values.showLastActive} onChange={(v) => f.set('showLastActive', v)}>Show when I was last active</Check>
          <Check checked={f.values.showProfileViews} onChange={(v) => f.set('showProfileViews', v)}>Let members see that I viewed their profile</Check>
        </div>
      </Card>
      <Card title="Who can see…">
        <div className="space-y-4">
          {ROWS.map((r) => (
            <Field key={r.key} label={r.label} hint={r.hint} error={f.errors[r.key]}>
              <Select value={f.values[r.key] as string} onChange={(v) => f.set(r.key, v as never)} options={LEVEL_OPTIONS} />
            </Field>
          ))}
        </div>
        <p className="mt-4 text-xs text-ink-soft">
          &ldquo;Paid members only&rdquo; also includes anyone whose interest you have accepted. Your exact date of birth, account email and verification documents are never shown to other members.
        </p>
      </Card>
      {f.formError && <ErrorNote error={f.formError} />}
      <button className="btn-primary" disabled={f.pending}>
        {f.pending && <Spinner />} Save privacy settings
      </button>
    </form>
  );
}
