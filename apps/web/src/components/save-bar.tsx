'use client';

import { cn } from 'cn';
import { useEffect } from 'react';

/** The action row of a long form: it stays at the bottom of the screen, so Save is in reach wherever you are. */
export function SaveBar({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        'sticky bottom-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-background/95 py-3 backdrop-blur-md',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Asks the browser to warn before the tab closes or reloads while a form has unsaved changes. */
export function useLeaveWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
}
