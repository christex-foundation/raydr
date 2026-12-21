'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

/** Shown on a public project page to members of verified funder organizations. */
export function FundingInterest({ slug, orgs }: { slug: string; orgs: { id: string; name: string }[] }) {
  const t = useTranslations('Funding');
  const router = useRouter();
  const { run, busy, error } = useAction();
  const [org, setOrg] = useState(orgs[0]!.id);
  const [notes, setNotes] = useState('');
  return (
    <details className="rounded-card border border-border bg-card p-5 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center font-medium">{t('interest')}</summary>
      <p className="text-muted-foreground">{t('interestHelp')}</p>
      <form
        className="mt-3 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await run(
            () =>
              api<{ id: string }>('/api/v1/funding', {
                method: 'POST',
                body: { funderOrgId: org, projectSlug: slug, notes },
              }),
            {
              refresh: false,
            },
          );
          if (r) router.push(`/workspace/funding/${r.id}`);
        }}
      >
        {orgs.length > 1 && (
          <label className="block">
            {t('asOrg')}
            <select value={org} onChange={(e) => setOrg(e.target.value)} className="field mt-1 w-full">
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          {t('notesLabel')}
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            maxLength={4000}
            className="field mt-1 h-auto w-full py-2"
          />
        </label>
        <p className="text-xs text-muted-foreground">{t('notPayment')}</p>
        <FormError code={error} />
        <Button type="submit" disabled={busy}>
          {t('sendInterest')}
        </Button>
      </form>
    </details>
  );
}
