'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

export function RequestTask({
  taskId,
  title,
  prominent,
}: {
  taskId: string;
  /** In a list every row has this button: the task's title tells them apart for screen readers. */
  title?: string;
  /** On the task's own page this is the one action, so it gets the full-width primary button. */
  prominent?: boolean;
}) {
  const t = useTranslations('Tasks');
  const { run, busy, error } = useAction();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState('');
  if (done)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t('requested')}
      </p>
    );
  if (!open)
    return (
      <Button
        size={prominent ? 'lg' : 'sm'}
        variant={prominent ? 'default' : 'outline'}
        className={prominent ? 'w-full' : undefined}
        aria-label={title ? t('requestNamed', { title }) : undefined}
        onClick={() => setOpen(true)}
      >
        {t('request')}
      </Button>
    );
  return (
    <form
      className="w-full space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await api(`/api/v1/tasks/${taskId}/assignments`, {
            method: 'POST',
            body: { message: message || undefined },
          });
          setDone(true);
        });
      }}
    >
      <label className="block text-sm">
        {t('message')}
        <textarea
          autoFocus
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={1000}
          rows={2}
          className="field mt-1 h-auto w-full py-2"
        />
      </label>
      <p className="text-sm text-muted-foreground">{t('requestNext')}</p>
      <FormError code={error} />
      <div className="flex flex-wrap gap-2">
        <Button size={prominent ? 'lg' : 'sm'} type="submit" disabled={busy}>
          {t('send')}
        </Button>
        <Button size={prominent ? 'lg' : 'sm'} type="button" variant="ghost" onClick={() => setOpen(false)}>
          {t('cancelRequest')}
        </Button>
      </div>
    </form>
  );
}
