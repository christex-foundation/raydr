'use client';

import { Bell, BellRing } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

/** Follow a public project (#109). Signed out, it leads to sign-in and back. */
export function FollowButton({
  slug,
  signedIn,
  following: initial,
}: {
  slug: string;
  signedIn: boolean;
  following: boolean;
}) {
  const t = useTranslations('Public');
  const { run, busy, error } = useAction();
  const [following, setFollowing] = useState(initial);
  const cls = buttonVariants({ variant: 'outline', size: 'lg' });
  if (!signedIn)
    return (
      <Link href={`/signin?callbackUrl=${encodeURIComponent(`/projects/${slug}`)}`} className={cls}>
        <Bell aria-hidden />
        {t('follow')}
      </Link>
    );
  return (
    <>
      <button
        type="button"
        aria-pressed={following}
        disabled={busy}
        title={following ? t('followingHint') : t('followHint')}
        className={cls}
        onClick={async () => {
          const next = !following;
          const ok = await run(
            () => api(`/api/v1/public/projects/${slug}/follow`, { method: next ? 'PUT' : 'DELETE' }),
            { refresh: false },
          );
          if (ok) setFollowing(next);
        }}
      >
        {following ? <BellRing aria-hidden className="text-signal-text" /> : <Bell aria-hidden />}
        {following ? t('following') : t('follow')}
      </button>
      <FormError code={error} />
    </>
  );
}
