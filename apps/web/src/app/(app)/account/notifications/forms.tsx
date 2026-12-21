'use client';

import { useTranslations } from 'next-intl';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

type Pref = { type: string; essential: boolean; inApp: boolean; email: string };
const FREQ = ['IMMEDIATE', 'DAILY', 'WEEKLY', 'NEVER'] as const;
const GROUPS = {
  projects: ['project', 'assessment'],
  tasks: ['task', 'contribution'],
  funding: ['funding', 'org'],
  account: ['profile', 'moderation', 'security'],
} as const;
const groupOf = (type: string) =>
  (Object.keys(GROUPS) as (keyof typeof GROUPS)[]).find((g) =>
    (GROUPS[g] as readonly string[]).includes(type.split('.')[0]!),
  ) ?? 'account';

/** A matrix: one row per kind of notice, in-app and email side by side, grouped by what they are about. */
export function Preferences({ types }: { types: Pref[] }) {
  const t = useTranslations('NotificationSettings');
  const { run, busy, error } = useAction();
  const set = (type: string, body: object) =>
    run(() => api('/api/v1/me/notification-preferences', { method: 'PUT', body: { type, ...body } }));
  const name = (p: Pref) => t(`types.${p.type.replace('.', '_')}`);
  const groups = (Object.keys(GROUPS) as (keyof typeof GROUPS)[])
    .map((g) => ({ g, rows: types.filter((p) => groupOf(p.type) === g) }))
    .filter((x) => x.rows.length);
  return (
    <div className="space-y-3">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            <th scope="col" className="py-3 pr-4 font-medium">
              {t('type')}
            </th>
            <th scope="col" className="w-20 px-2 py-3 text-center font-medium sm:w-28">
              {t('inApp')}
            </th>
            <th scope="col" className="w-36 py-3 pl-2 font-medium sm:w-44">
              {t('email')}
            </th>
          </tr>
        </thead>
        {groups.map(({ g, rows }) => (
          <tbody key={g}>
            <tr>
              <th scope="colgroup" colSpan={3} className="pt-8 pb-2 text-base font-semibold">
                {t(`groups.${g}`)}
              </th>
            </tr>
            {rows.map((p) => (
              <tr key={p.type} className="border-t border-border first-of-type:border-t-0">
                <th scope="row" className="py-3 pr-4 align-middle font-normal">
                  {name(p)}
                  {p.essential && <span className="block text-muted-foreground">{t('essential')}</span>}
                </th>
                <td className="px-2 py-3 text-center align-middle">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-signal)] pointer-coarse:size-6"
                    aria-label={t('inAppFor', { type: name(p) })}
                    checked={p.inApp}
                    disabled={p.essential || busy}
                    onChange={(e) => set(p.type, { inApp: e.target.checked })}
                  />
                </td>
                <td className="py-3 pl-2 align-middle">
                  <select
                    aria-label={t('emailFor', { type: name(p) })}
                    value={p.email}
                    disabled={p.essential || busy}
                    onChange={(e) => set(p.type, { email: e.target.value })}
                    className="field h-9 w-full"
                  >
                    {FREQ.map((f) => (
                      <option key={f} value={f}>
                        {t(`freq.${f}`)}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <FormError code={error} />
    </div>
  );
}

export function ResumeEmail({ reason }: { reason: string }) {
  const t = useTranslations('NotificationSettings');
  const { run, busy } = useAction();
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-warn/40 bg-warn/8 p-4 text-sm"
    >
      <p className="max-w-[60ch]">{t('suppressed', { reason: reason.toLowerCase() })}</p>
      <Button
        variant="outline"
        disabled={busy}
        onClick={() => run(() => api('/api/v1/me/notification-preferences/resume-email', { method: 'POST' }))}
      >
        {t('resume')}
      </Button>
    </div>
  );
}
