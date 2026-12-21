'use client';

import { useState } from 'react';
import type { SupportKind } from '@pipeline/contracts';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { messageReader } from '@/lib/messages';
import { useAction } from '@/lib/use-action';

const KINDS: SupportKind[] = ['FUNDING', 'MAINTAINERS', 'DESIGN', 'TRANSLATION', 'OTHER'];

/** "What help does the project need?" Shown on the public page while any kind is ticked (#93). */
export function Support({
  projectId,
  initial,
  canEdit,
  messages,
}: {
  projectId: string;
  initial: { kinds: SupportKind[]; note: string | null };
  canEdit: boolean;
  /** Passed from the server so they ship with this page only (see client-namespaces.ts). */
  messages: Record<string, unknown>;
}) {
  const t = messageReader(messages);
  const { run, busy, error } = useAction();
  const [kinds, setKinds] = useState(initial.kinds);
  const [note, setNote] = useState(initial.note ?? '');
  const [saved, setSaved] = useState(false);
  const toggle = (k: SupportKind) => {
    setSaved(false);
    setKinds((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]));
  };

  return (
    <form
      className="max-w-[65ch] space-y-4 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() =>
          api(`/api/v1/projects/${projectId}/support`, {
            method: 'PUT',
            body: { kinds, note: kinds.length ? note : null },
          }).then(() => {
            setSaved(true);
            if (!kinds.length) setNote('');
          }),
        );
      }}
    >
      <p role="status" className="font-medium">
        {initial.kinds.length ? t('on') : t('off')}
      </p>
      <fieldset className="space-y-1" disabled={!canEdit}>
        <legend className="mb-1.5 font-medium">{t('kindsLabel')}</legend>
        {KINDS.map((k) => (
          <label
            key={k}
            className="flex min-h-9 items-center gap-2.5 rounded-control px-2 hover:bg-accent/60 has-disabled:opacity-60"
          >
            <input type="checkbox" checked={kinds.includes(k)} onChange={() => toggle(k)} />
            {t(`kinds.${k}`)}
          </label>
        ))}
      </fieldset>
      {kinds.length > 0 && (
        <label className="block space-y-1.5">
          <span className="font-medium">{t('noteLabel')}</span>
          <span className="block text-muted-foreground">{t('noteHelp')}</span>
          <textarea
            className="field h-auto w-full py-2"
            value={note}
            onChange={(e) => {
              setSaved(false);
              setNote(e.target.value);
            }}
            maxLength={280}
            rows={2}
            disabled={!canEdit}
          />
        </label>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>
            {t('save')}
          </Button>
          <p role="status" className="text-muted-foreground">
            {saved ? t(kinds.length ? 'saved' : 'savedOff') : ''}
          </p>
        </div>
      )}
      <FormError code={error} />
    </form>
  );
}
