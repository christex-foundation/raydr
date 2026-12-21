'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';
import { SettingsRow } from './settings-row';

type Team = {
  members: { userId: string; role: string; name: string | null; email: string | null }[];
  invitations: { id: string; email: string; role: string }[];
  canManage: boolean;
};

export function Members({
  projectId,
  team,
  myRole,
}: {
  projectId: string;
  team: Team;
  myRole: string | null;
}) {
  const t = useTranslations('Project');
  const { run, busy, error } = useAction();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('COLLABORATOR');
  const [sent, setSent] = useState<{ email: string; emailSent: boolean } | null>(null);
  const owner = myRole === 'OWNER';
  return (
    <SettingsRow id="members-h" title={t('members')}>
      <ul className="divide-y divide-border rounded-card border border-border bg-card text-sm">
        {team.members.map((m) => (
          <li key={m.userId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <span>
              {m.name} {m.email !== m.name && <span className="text-muted-foreground">{m.email}</span>}
            </span>
            {owner && m.role !== 'OWNER' ? (
              <span className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={t('roleFor', { name: m.name ?? '' })}
                  value={m.role}
                  disabled={busy}
                  onChange={(e) =>
                    run(() =>
                      api(`/api/v1/projects/${projectId}/members/${m.userId}`, {
                        method: 'PATCH',
                        body: { role: e.target.value },
                      }),
                    )
                  }
                  className="field h-8 py-0 pointer-coarse:h-11"
                >
                  {['OWNER', 'MAINTAINER', 'COLLABORATOR'].map((r) => (
                    <option key={r} value={r}>
                      {t(`roles.${r}`)}
                    </option>
                  ))}
                </select>
                <ConfirmButton
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  question={t('removeConfirm', { name: m.name ?? m.email ?? '' })}
                  yes={t('remove')}
                  onConfirm={() =>
                    run(async () => {
                      await api(`/api/v1/projects/${projectId}/members/${m.userId}`, { method: 'DELETE' });
                      toast.success(t('removed', { name: m.name ?? m.email ?? '' }));
                    })
                  }
                >
                  {t('remove')}
                </ConfirmButton>
              </span>
            ) : (
              <span className="text-muted-foreground">{t(`roles.${m.role}`)}</span>
            )}
          </li>
        ))}
      </ul>
      {team.canManage && (
        <>
          {team.invitations.length > 0 && (
            <ul className="space-y-1 text-sm">
              {team.invitations.map((i) => (
                <li key={i.id} className="flex items-center gap-3">
                  {t('invited', { email: i.email, role: t(`roles.${i.role}`) })}
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      run(() =>
                        api(`/api/v1/projects/${projectId}/invitations/${i.id}`, { method: 'DELETE' }),
                      )
                    }
                  >
                    {t('revoke')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 sm:flex sm:flex-wrap"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await run(() =>
                api<{ email: string; emailSent: boolean }>(`/api/v1/projects/${projectId}/invitations`, {
                  method: 'POST',
                  body: { email, role },
                }),
              );
              setSent(r ?? null);
              setEmail('');
            }}
          >
            <label className="col-span-2 space-y-1.5 text-sm sm:min-w-64">
              <span className="block font-medium">{t('inviteEmail')}</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="field w-full"
              />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="block font-medium">{t('role')}</span>
              <select value={role} onChange={(e) => setRole(e.target.value)} className="field w-full">
                {['MAINTAINER', 'COLLABORATOR'].map((r) => (
                  <option key={r} value={r}>
                    {t(`roles.${r}`)}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" disabled={busy} className="h-10 pointer-coarse:h-11">
              {t('invite')}
            </Button>
            <span role="status" className="col-span-2 text-sm text-muted-foreground sm:basis-full">
              {sent
                ? t(sent.emailSent ? 'inviteSent' : 'inviteNotSent', { email: sent.email })
                : t('roleHelp')}
            </span>
          </form>
        </>
      )}
      <FormError code={error} />
    </SettingsRow>
  );
}
