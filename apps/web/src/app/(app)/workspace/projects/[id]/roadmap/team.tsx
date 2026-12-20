'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

const TYPES = ['CODE', 'DOCS', 'DESIGN', 'TRANSLATION', 'RESEARCH', 'COMMUNITY', 'OTHER'] as const;

export function AcceptWork({ taskId }: { taskId: string }) {
  const t = useTranslations('Roadmap');
  const { run, busy, error } = useAction();
  const [type, setType] = useState<(typeof TYPES)[number]>('CODE');
  return (
    <div className="flex flex-wrap items-center gap-1">
      <select
        aria-label={t('contributionType')}
        value={type}
        onChange={(e) => setType(e.target.value as typeof type)}
        className="field h-8 py-0 text-xs"
      >
        {TYPES.map((x) => (
          <option key={x} value={x}>
            {t(`types.${x}`)}
          </option>
        ))}
      </select>
      <Button
        size="xs"
        disabled={busy}
        onClick={() => run(() => api(`/api/v1/tasks/${taskId}/accept`, { method: 'POST', body: { type } }))}
      >
        {t('actions.acceptWork')}
      </Button>
      <FormError code={error} />
    </div>
  );
}

type Req = {
  id: string;
  status: string;
  message: string | null;
  who: string;
  handle: string | null;
  submissionUrl: string | null;
  /** The assignee asks for more time (#118). */
  askedWeeks: number | null;
  askedNote: string | null;
};

/** `privateRepo`: the project's private repository, which the team must invite an approved contributor to (#179). */
export function Requests({ items, privateRepo }: { items: Req[]; privateRepo?: string }) {
  const t = useTranslations('Roadmap');
  const { run, busy, error } = useAction();
  return (
    <div className="mt-3 space-y-1 rounded-card border border-border bg-accent/40 p-3 text-xs">
      {items.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center justify-between gap-2">
          <span>
            {a.handle ? (
              <a href={`/contributors/${a.handle}`} className="font-medium underline">
                {a.who}
              </a>
            ) : (
              <span className="font-medium">{a.who}</span>
            )}{' '}
            {a.status === 'APPROVED' ? t('assignee') : t('wantsIt')}
            {a.message && <> · “{a.message}”</>}
            {a.submissionUrl && (
              <>
                {' · '}
                <a href={a.submissionUrl} target="_blank" rel="noreferrer nofollow" className="underline">
                  {t('submission')}
                </a>
              </>
            )}
          </span>
          {a.askedWeeks && (
            <span className="flex w-full flex-wrap items-center justify-between gap-2">
              <span>
                {t('asksMoreTime', { n: a.askedWeeks })}
                {a.askedNote && <> · “{a.askedNote}”</>}
              </span>
              <span className="flex gap-1">
                <Button
                  size="xs"
                  disabled={busy}
                  onClick={() =>
                    run(() =>
                      api(`/api/v1/assignments/${a.id}/more-time/decision`, {
                        method: 'POST',
                        body: { approve: true },
                      }),
                    )
                  }
                >
                  {t('giveTime')}
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    run(() =>
                      api(`/api/v1/assignments/${a.id}/more-time/decision`, {
                        method: 'POST',
                        body: { approve: false },
                      }),
                    )
                  }
                >
                  {t('decline')}
                </Button>
              </span>
            </span>
          )}
          {a.status === 'REQUESTED' && (
            <span className="flex gap-1">
              <Button
                size="xs"
                disabled={busy}
                onClick={() =>
                  run(() =>
                    api(`/api/v1/assignments/${a.id}/decision`, { method: 'POST', body: { approve: true } }),
                  )
                }
              >
                {t('approve')}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  run(() =>
                    api(`/api/v1/assignments/${a.id}/decision`, { method: 'POST', body: { approve: false } }),
                  )
                }
              >
                {t('decline')}
              </Button>
            </span>
          )}
        </div>
      ))}
      {privateRepo && (
        <p className="pt-1 text-muted-foreground">
          {t.rich('privateRepoAccess', {
            repo: privateRepo,
            a: (c) => (
              <a
                href={`https://github.com/${privateRepo}/settings/access`}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                {c}
              </a>
            ),
          })}
        </p>
      )}
      <FormError code={error} />
    </div>
  );
}

type Corr = { id: string; kind: string; reason: string; title: string; proposal: { action: string } };

function Decide({ id }: { id: string }) {
  const t = useTranslations('Roadmap');
  const { run, busy, error } = useAction();
  const [note, setNote] = useState('');
  const decide = (approve: boolean) =>
    run(() => api(`/api/v1/corrections/${id}/decision`, { method: 'POST', body: { approve, note } }));
  return (
    <div className="space-y-1">
      <input
        aria-label={t('decisionNote')}
        placeholder={t('decisionNote')}
        minLength={3}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        className="field w-full"
      />
      <div className="flex gap-1">
        <Button size="xs" disabled={busy || note.trim().length < 3} onClick={() => decide(true)}>
          {t('approve')}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          disabled={busy || note.trim().length < 3}
          onClick={() => decide(false)}
        >
          {t('decline')}
        </Button>
      </div>
      <FormError code={error} />
    </div>
  );
}

export function Corrections({ items }: { items: Corr[] }) {
  const t = useTranslations('Roadmap');
  return (
    <section
      aria-labelledby="corr-h"
      className="space-y-3 rounded-card border border-border bg-card p-5 text-sm"
    >
      <h3 id="corr-h" className="text-lg font-medium">
        {t('corrections')}
      </h3>
      <ul className="space-y-3">
        {items.map((c) => (
          <li key={c.id} className="space-y-1">
            <p>
              <span className="font-medium">{c.title}</span> · {t(`correctionKinds.${c.kind}`)} ·{' '}
              {t(`proposals.${c.proposal.action}`)}
            </p>
            <p className="text-muted-foreground">{c.reason}</p>
            <Decide id={c.id} />
          </li>
        ))}
      </ul>
    </section>
  );
}
