'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

const ROLES = ['OWNER', 'ADMIN', 'MEMBER', 'FUNDING_APPROVER'];
const label = 'block text-sm font-medium';

export function OrgManager(props: {
  /** Which half to draw: the page places members and settings apart. */
  part: 'members' | 'settings';
  org: { id: string; name: string; website: string | null; description: string | null; revision: number };
  members: { userId: string; role: string; name: string | null; email: string | null }[];
  invitations: { id: string; email: string; role: string }[];
  myRole: string | null;
  myUserId: string;
}) {
  const t = useTranslations('Orgs');
  const router = useRouter();
  const { run, busy, error } = useAction();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('MEMBER');
  const owner = props.myRole === 'OWNER';
  const manage = owner || props.myRole === 'ADMIN';
  const base = `/api/v1/orgs/${props.org.id}`;

  if (props.part === 'settings')
    return manage ? (
      <section
        aria-labelledby="settings-h"
        className="grid gap-x-10 gap-y-4 md:grid-cols-[15rem_minmax(0,1fr)]"
      >
        <div className="space-y-1">
          <h2 id="settings-h" className="text-lg font-semibold">
            {t('settings')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('settingsHelp')}</p>
        </div>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            void run(async () => {
              await api(base, {
                method: 'PATCH',
                body: {
                  revision: props.org.revision,
                  name: String(fd.get('name')),
                  website: String(fd.get('website') || '') || null,
                  description: String(fd.get('description') || '') || null,
                },
              });
              toast.success(t('saved'));
            });
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor="org-s-name" className={label}>
              {t('name')}
            </label>
            <input
              id="org-s-name"
              name="name"
              defaultValue={props.org.name}
              required
              minLength={2}
              maxLength={120}
              className="field w-full"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="org-s-web" className={label}>
              {t('website')}
            </label>
            <input
              id="org-s-web"
              name="website"
              type="url"
              defaultValue={props.org.website ?? ''}
              className="field w-full"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="org-s-desc" className={label}>
              {t('description')}
            </label>
            <textarea
              id="org-s-desc"
              name="description"
              defaultValue={props.org.description ?? ''}
              rows={3}
              maxLength={2000}
              className="field h-auto w-full py-2"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy}>
              {t('save')}
            </Button>
          </div>
          <FormError code={error} />
        </form>
      </section>
    ) : null;

  return (
    <section aria-labelledby="members-h" className="space-y-4">
      <div className="space-y-1">
        <h2 id="members-h" className="text-lg font-semibold">
          {t('members')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('membersHelp')}</p>
      </div>
      <ul className="divide-y divide-border border-y border-border text-sm">
        {props.members.map((m) => (
          <li key={m.userId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <span className="min-w-0">
              <span className="block font-medium">
                {m.name}
                {m.userId === props.myUserId && (
                  <span className="ml-2 font-normal text-muted-foreground">({t('you')})</span>
                )}
              </span>
              <span className="block truncate text-muted-foreground">{m.email}</span>
            </span>
            <span className="flex flex-wrap items-center justify-end gap-1">
              {manage && m.userId !== props.myUserId && (m.role !== 'OWNER' || owner) ? (
                <select
                  aria-label={t('roleFor', { name: m.name ?? '' })}
                  value={m.role}
                  disabled={busy}
                  onChange={(e) =>
                    run(() =>
                      api(`${base}/members/${m.userId}`, {
                        method: 'PATCH',
                        body: { role: e.target.value },
                      }),
                    )
                  }
                  className="field mr-1 h-9"
                >
                  {ROLES.filter((r) => owner || r !== 'OWNER').map((r) => (
                    <option key={r} value={r}>
                      {t(`roles.${r}`)}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="mr-2 text-muted-foreground">{t(`roles.${m.role}`)}</span>
              )}
              {owner && m.userId !== props.myUserId && (
                <ConfirmButton
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  question={t('transferConfirm', { name: m.name ?? m.email ?? '' })}
                  yes={t('transfer')}
                  onConfirm={() =>
                    run(async () => {
                      await api(`${base}/ownership-transfer`, {
                        method: 'POST',
                        body: { toUserId: m.userId },
                      });
                      toast.success(t('transferred', { name: m.name ?? m.email ?? '' }));
                    })
                  }
                >
                  {t('transfer')}
                </ConfirmButton>
              )}
              {(manage || m.userId === props.myUserId) && (
                <ConfirmButton
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  question={
                    m.userId === props.myUserId
                      ? t('leaveConfirm')
                      : t('removeConfirm', { name: m.name ?? m.email ?? '' })
                  }
                  yes={m.userId === props.myUserId ? t('leave') : t('remove')}
                  onConfirm={async () => {
                    await run(() => api(`${base}/members/${m.userId}`, { method: 'DELETE' }), {
                      refresh: m.userId !== props.myUserId,
                    });
                    if (m.userId === props.myUserId) router.push('/workspace');
                  }}
                >
                  {m.userId === props.myUserId ? t('leave') : t('remove')}
                </ConfirmButton>
              )}
            </span>
          </li>
        ))}
      </ul>
      {manage && (
        <>
          {props.invitations.length > 0 && (
            <div className="space-y-2 pt-2">
              <h3 className="text-sm font-medium">{t('pendingInvites')}</h3>
              <ul className="divide-y divide-border border-y border-border text-sm">
                {props.invitations.map((i) => (
                  <li
                    key={i.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-muted-foreground"
                  >
                    {t('invited', {
                      email: i.email,
                      role: i.role === 'OWNER_TRANSFER' ? t('transferPending') : t(`roles.${i.role}`),
                    })}
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => run(() => api(`${base}/invitations/${i.id}`, { method: 'DELETE' }))}
                    >
                      {t('revoke')}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <form
            className="flex flex-wrap items-end gap-3 rounded-card border border-border bg-card p-4"
            onSubmit={async (e) => {
              e.preventDefault();
              await run(() => api(`${base}/invitations`, { method: 'POST', body: { email, role } }));
              setEmail('');
            }}
          >
            <div className="min-w-0 flex-1 space-y-1.5">
              <label htmlFor="org-inv-email" className={label}>
                {t('inviteEmail')}
              </label>
              <input
                id="org-inv-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="field w-full min-w-56"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="org-inv-role" className={label}>
                {t('role')}
              </label>
              <select
                id="org-inv-role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="field"
              >
                {ROLES.filter((r) => owner || r !== 'OWNER').map((r) => (
                  <option key={r} value={r}>
                    {t(`roles.${r}`)}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" className="h-10" disabled={busy}>
              {t('invite')}
            </Button>
          </form>
        </>
      )}
      <FormError code={error} />
    </section>
  );
}
