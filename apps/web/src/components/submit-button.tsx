'use client';

import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/button';

/** Submit button for a server-action form: on a slow connection it shows the form is working, not frozen. */
export function SubmitButton({
  pendingLabel,
  children,
  ...button
}: React.ComponentProps<typeof Button> & { pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" {...button} disabled={pending || button.disabled} aria-busy={pending}>
      {pending ? pendingLabel : children}
    </Button>
  );
}
