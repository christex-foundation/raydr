'use client';

import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAdminAction } from '../use-admin-action';
import { area, label } from '../classes';

/** Labels come from the server page: this namespace isn't shipped to the browser. */
export function Decide({
  id,
  labels,
}: {
  id: string;
  labels: { reason: string; verify: string; askMore: string };
}) {
  const { run, busy, error, stepUp } = useAdminAction();
  const [reason, setReason] = useState('');
  const send = (decision: string) =>
    run(() =>
      api(`/api/v1/admin/milestones/${id}/decision`, {
        method: 'POST',
        body: { decision, reason: reason.trim() || undefined },
      }),
    );
  return (
    <div className="space-y-3">
      <label className={label}>
        {labels.reason}
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          maxLength={1000}
          className={`${area} mt-2 font-normal`}
        />
      </label>
      <FormError code={error} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => send('VERIFIED')}>
          {labels.verify}
        </Button>
        <Button
          variant="outline"
          disabled={busy || reason.trim().length < 10}
          onClick={() => send('CHANGES_REQUESTED')}
        >
          {labels.askMore}
        </Button>
      </div>
      {stepUp}
    </div>
  );
}
