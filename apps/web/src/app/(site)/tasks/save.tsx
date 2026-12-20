'use client';

import { Bookmark, BookmarkCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

/** Save a task for later (#110); saved tasks are listed on the contributor's own page. */
export function SaveTask({ taskId, saved: initial }: { taskId: string; saved: boolean }) {
  const t = useTranslations('Tasks');
  const { run, busy, error } = useAction();
  const [saved, setSaved] = useState(initial);
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        aria-pressed={saved}
        disabled={busy}
        onClick={async () => {
          const next = !saved;
          const ok = await run(
            () => api(`/api/v1/tasks/${taskId}/save`, { method: next ? 'PUT' : 'DELETE' }),
            { refresh: false },
          );
          if (ok) setSaved(next);
        }}
      >
        {saved ? <BookmarkCheck aria-hidden className="text-signal-text" /> : <Bookmark aria-hidden />}
        {saved ? t('saved') : t('save')}
      </Button>
      <FormError code={error} />
    </>
  );
}
