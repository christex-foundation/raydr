'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

const REASONS = ['spam', 'harassment', 'misleading', 'illegal', 'privacy', 'other'] as const;

/** "Report" disclosure on public pages. Anonymous users get a sign-in prompt from the 401 error message. */
export function Report({
  targetType,
  targetId,
}: {
  targetType: 'PROJECT' | 'CONTRIBUTOR' | 'COMMENT' | 'TASK';
  targetId: string;
}) {
  const t = useTranslations('Report');
  const { run, busy, error } = useAction();
  const [reason, setReason] = useState<(typeof REASONS)[number]>('spam');
  const [details, setDetails] = useState('');
  const [done, setDone] = useState(false);
  if (done) return <p className="text-xs text-muted-foreground">{t('thanks')}</p>;
  return (
    <details className="text-xs">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-muted-foreground hover:underline">
        {t('open')}
      </summary>
      <form
        className="mt-2 max-w-sm space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await run(
            () => api('/api/v1/reports', { method: 'POST', body: { targetType, targetId, reason, details } }),
            {
              refresh: false,
            },
          );
          if (ok) setDone(true);
        }}
      >
        <label className="block">
          {t('reason')}
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value as typeof reason)}
            className="ml-2 rounded-md border bg-background px-1 py-0.5"
          >
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {t(`reasons.${r}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          {t('details')}
          <textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            maxLength={2000}
            rows={3}
            className="mt-1 w-full rounded-md border bg-background p-1"
          />
        </label>
        <FormError code={error} />
        <Button size="xs" type="submit" disabled={busy}>
          {t('send')}
        </Button>
      </form>
    </details>
  );
}
