'use client';

import { Button } from '@/components/ui/button';
import { useAction } from '@/lib/use-action';
import { finishContributorSetup } from './actions';

/** "Not now" on the overview's setup card: counts as seen, so the card goes away for good. */
export function SkipSetup({ label }: { label: string }) {
  const { run, busy } = useAction();
  return (
    <Button variant="ghost" size="lg" disabled={busy} onClick={() => void run(finishContributorSetup)}>
      {label}
    </Button>
  );
}
