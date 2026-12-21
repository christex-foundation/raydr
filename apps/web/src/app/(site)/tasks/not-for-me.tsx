'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

/** "Not for me" on a recommended task (#123): it stops being suggested to this person, with an undo. */
export function NotForMe({ taskId }: { taskId: string }) {
  const t = useTranslations('Tasks');
  const { run, busy, error } = useAction();
  const [dismissed, setDismissed] = useState(false);
  const toggle = async () => {
    const next = !dismissed;
    const ok = await run(
      () => api(`/api/v1/tasks/${taskId}/dismiss`, { method: next ? 'PUT' : 'DELETE' }).then(() => true),
      { refresh: false },
    );
    if (ok) setDismissed(next);
  };
  return (
    <>
      {dismissed ? (
        <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {t('dismissed')}
          <Button variant="ghost" size="sm" disabled={busy} onClick={toggle}>
            {t('undo')}
          </Button>
        </p>
      ) : (
        <Button variant="ghost" size="sm" disabled={busy} onClick={toggle}>
          {t('notForMe')}
        </Button>
      )}
      <FormError code={error} />
    </>
  );
}
