'use client';

import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

/**
 * One row of the list with its Remove or Unfollow button. Removing keeps the row, faded, with Undo,
 * so a slip of the finger costs nothing; the list drops it on the next visit.
 */
export function Row({
  url,
  label,
  name,
  undo,
  removed,
  children,
}: {
  url: string;
  label: string;
  name: string;
  undo: string;
  removed: string;
  children: React.ReactNode;
}) {
  const { run, busy, error } = useAction();
  const [gone, setGone] = useState(false);
  const toggle = () =>
    run(() => api(url, { method: gone ? 'PUT' : 'DELETE' }).then(() => true), { refresh: false }).then(
      (ok) => ok && setGone(!gone),
    );
  return (
    <li className="flex items-center justify-between gap-4 py-4">
      <div className={`min-w-0 space-y-1 transition-opacity ${gone ? 'opacity-50' : ''}`}>{children}</div>
      <div className="shrink-0 text-right">
        {gone && (
          <span role="status" className="mr-2 text-muted-foreground">
            {removed}
          </span>
        )}
        <Button
          variant={gone ? 'outline' : 'ghost'}
          size="sm"
          disabled={busy}
          aria-label={`${gone ? undo : label}: ${name}`}
          onClick={toggle}
        >
          {gone ? undo : label}
        </Button>
        <FormError code={error} />
      </div>
    </li>
  );
}
