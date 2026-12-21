'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

type ButtonProps = React.ComponentProps<typeof Button>;

/**
 * A button for an action that is hard to take back. The first press asks the question in place; the action runs
 * only on the second. Focus moves to the answer and returns to the button on Cancel, so it works from the keyboard.
 */
export function ConfirmButton({
  question,
  yes,
  onConfirm,
  children,
  ...button
}: Omit<ButtonProps, 'onClick'> & {
  /** What the person is agreeing to, said in full: "Remove Ada from this company?" */
  question: string;
  /** The confirming button's label: the action's own verb, not "Yes". */
  yes: string;
  onConfirm: () => void;
}) {
  const t = useTranslations('Common');
  // null until first asked, so the trigger takes focus back only after a Cancel.
  const [asking, setAsking] = useState<boolean | null>(null);
  if (!asking)
    return (
      <Button type="button" {...button} autoFocus={asking === false} onClick={() => setAsking(true)}>
        {children}
      </Button>
    );
  return (
    <span role="group" aria-label={question} className="inline-flex flex-wrap items-center gap-2 text-sm">
      <span>{question}</span>
      <Button
        type="button"
        size={button.size}
        variant="destructive"
        disabled={button.disabled}
        autoFocus
        onClick={() => {
          setAsking(null);
          onConfirm();
        }}
      >
        {yes}
      </Button>
      <Button type="button" size={button.size} variant="ghost" onClick={() => setAsking(false)}>
        {t('cancel')}
      </Button>
    </span>
  );
}
