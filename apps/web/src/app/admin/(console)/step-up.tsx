'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api';

/** Asks for the admin's authenticator code; on success the session is elevated for 10 minutes. */
export function StepUp({ onDone }: { onDone?: () => void }) {
  const t = useTranslations('Admin');
  const router = useRouter();
  const id = useId();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/api/v1/auth/step-up', { method: 'POST', body: { code } });
      if (onDone) onDone();
      else router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'request.failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="max-w-md space-y-4 rounded-card border border-border bg-card p-6">
      <p className="text-sm">{t('stepUpPrompt')}</p>
      <label htmlFor={id} className="block text-sm font-medium">
        {t('stepUpCode')}
      </label>
      <input
        id={id}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="\d{6}"
        maxLength={6}
        required
        autoFocus
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        className="field h-11 w-40 text-lg tracking-[0.3em]"
        aria-describedby={error ? `${id}-err` : undefined}
      />
      {error && (
        <p id={`${id}-err`} role="alert" className="text-sm text-destructive">
          {t('stepUpFailed', { code: error })}
        </p>
      )}
      <Button type="submit" disabled={busy || code.length !== 6}>
        {t('stepUpSubmit')}
      </Button>
    </form>
  );
}
