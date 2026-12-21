'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAdminAction } from '../use-admin-action';
import { area, label } from '../classes';

export function HandleRequest({ id, type, status }: { id: string; type: string; status: string }) {
  const t = useTranslations('PrivacyQueue');
  const { run, busy, error, stepUp } = useAdminAction();
  const [resolution, setResolution] = useState('');
  const send = (to: 'IN_PROGRESS' | 'COMPLETED' | 'REJECTED') =>
    run(() =>
      api(`/api/v1/admin/data-requests/${id}`, {
        method: 'POST',
        body: { status: to, resolution: resolution || undefined },
      }),
    );
  const ok = resolution.trim().length >= 10;
  const [sure, setSure] = useState(false);
  return (
    <div className="space-y-3">
      {type === 'DELETION' && (
        <p className="rounded-card border border-destructive/30 bg-destructive/[0.08] px-3.5 py-2.5 text-sm text-destructive">
          {t('deletionWarning')}
        </p>
      )}
      <label className={label}>
        {t('resolution')}
        <textarea
          value={resolution}
          onChange={(e) => setResolution(e.target.value)}
          rows={3}
          className={`${area} mt-2 font-normal`}
        />
      </label>
      {type === 'DELETION' && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-[var(--color-signal)]"
            checked={sure}
            onChange={(e) => setSure(e.target.checked)}
          />
          {t('deletionConfirm')}
        </label>
      )}
      <FormError code={error} />
      <div className="flex flex-wrap gap-2">
        {status === 'OPEN' && (
          <Button variant="outline" disabled={busy} onClick={() => send('IN_PROGRESS')}>
            {t('start')}
          </Button>
        )}
        <Button
          variant={type === 'DELETION' ? 'destructive' : 'default'}
          disabled={busy || !ok || (type === 'DELETION' && !sure)}
          onClick={() => send('COMPLETED')}
        >
          {t(type === 'DELETION' ? 'completeDeletion' : 'complete')}
        </Button>
        <Button variant="outline" disabled={busy || !ok} onClick={() => send('REJECTED')}>
          {t('reject')}
        </Button>
      </div>
      {stepUp}
    </div>
  );
}
