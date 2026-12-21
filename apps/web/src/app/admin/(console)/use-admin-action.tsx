'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ApiError } from '@/lib/api';
import { StepUp } from './step-up';

/** Says an action worked in the console's status line (layout.tsx), and keeps keyboard focus on the page. */
function announce(message: string) {
  const line = document.getElementById('admin-status');
  if (!line) return;
  line.textContent = message;
  setTimeout(() => {
    if (line.textContent === message) line.textContent = '';
  }, 5000);
  // The row that was acted on usually leaves the list and takes focus with it: put focus back at the page top.
  setTimeout(() => {
    if (document.activeElement === document.body) document.getElementById('main')?.focus();
  }, 600);
}

/** Runs an admin action; if the session needs step-up, asks for the code and retries once. */
export function useAdminAction() {
  const t = useTranslations('Admin');
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<(() => Promise<void>) | null>(null);
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      router.refresh();
      announce(t('done'));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'request.failed';
      if (code === 'auth.step_up_required') setPending(() => () => run(action));
      else setError(code);
    } finally {
      setBusy(false);
    }
  }
  // StepUp is a form of its own: render it outside any form, never inside one.
  const stepUp = pending && (
    <StepUp
      onDone={() => {
        const retry = pending;
        setPending(null);
        void retry();
      }}
    />
  );
  return { run, error, busy, stepUp };
}
