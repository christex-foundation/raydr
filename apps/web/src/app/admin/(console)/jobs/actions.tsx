'use client';

import { useTranslations } from 'next-intl';
import { ConfirmButton } from '@/components/confirm-button';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAdminAction } from '../use-admin-action';

export function JobActions({ id, name }: { id: string; name: string }) {
  const t = useTranslations('Jobs');
  const { run, busy, error, stepUp } = useAdminAction();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        disabled={busy}
        aria-label={t('retryNamed', { name })}
        onClick={() => run(() => api(`/api/v1/admin/jobs/${id}/retry`, { method: 'POST' }))}
      >
        {t('retry')}
      </Button>
      <ConfirmButton
        size="sm"
        variant="outline"
        disabled={busy}
        aria-label={t('discardNamed', { name })}
        question={t('discardConfirm')}
        yes={t('discard')}
        onConfirm={() => run(() => api(`/api/v1/admin/jobs/${id}/discard`, { method: 'POST' }))}
      >
        {t('discard')}
      </ConfirmButton>
      <FormError code={error} />
      {stepUp}
    </div>
  );
}
