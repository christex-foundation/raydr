'use client';

import { Toaster as Sonner, type ToasterProps } from 'sonner';

/**
 * shadcn's toast (Sonner), dressed in the Raydr tokens: flat card surface, a rule for the edge, no shadow.
 * Mounted in the workspace shell and the admin console only, so public pages don't carry the library.
 * It sits top right: the bottom of the screen belongs to the sticky Save bar.
 */
export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="system"
      position="top-right"
      offset={{ top: 76 }}
      mobileOffset={{ top: 72 }}
      toastOptions={{ classNames: { toast: 'shadow-none! font-sans!' } }}
      style={
        {
          '--normal-bg': 'var(--card)',
          '--normal-text': 'var(--foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius-card, 6px)',
        } as React.CSSProperties
      }
      {...props}
    />
  );
}

export { toast } from 'sonner';
