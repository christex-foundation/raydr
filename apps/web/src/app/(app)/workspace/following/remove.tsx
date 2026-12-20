'use client';

import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

/** Unfollow a company or unsave a task; the page reloads its lists. */
export function Remove({ url, label, name }: { url: string; label: string; name: string }) {
  const { run, busy, error } = useAction();
  return (
    <span className="shrink-0">
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        aria-label={`${label}: ${name}`}
        onClick={() => run(() => api(url, { method: 'DELETE' }))}
      >
        {label}
      </Button>
      <FormError code={error} />
    </span>
  );
}
