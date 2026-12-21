'use client';

import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

/** Hides the Start here card for this company in this browser (#253). */
export function FirstStepsDone({ projectId, label }: { projectId: string; label: string }) {
  const router = useRouter();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => {
        document.cookie = `first-steps-${projectId}=1; path=/; max-age=31536000; samesite=lax`;
        router.refresh();
      }}
    >
      {label}
    </Button>
  );
}
