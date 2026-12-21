'use client';

import { ArrowUp, RotateCcw, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Dit, type DitMood } from '@/components/brand/dit';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { EASE } from '@/components/motion';
import { api } from '@/lib/api';
import { useAction } from '@/lib/use-action';

type Answer = {
  facts?: { text: string; refs: string[] }[];
  recommendations?: string[];
  proposedTasks?: { title: string; description: string; ruleId?: string }[];
};
type Msg = {
  id: string;
  role: 'USER' | 'ASSISTANT';
  status: 'PENDING' | 'DONE' | 'FAILED';
  content: Answer & { text?: string };
};

const MAX = 2000;
const POLL_MS = 2500;
/** After this long the typing indicator admits it is slow, so silence never reads as broken. */
const SLOW_MS = 20_000;

/**
 * The project assistant as a chat that floats over every project page. The thread is private to the person
 * asking; the panel keeps its state while they move between tabs, so they can read a page and ask about it.
 */
export function AssistantDock({ projectId }: { projectId: string }) {
  const t = useTranslations('Assistant');
  const reduce = useReducedMotion();
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[] | null>(null);
  const [unread, setUnread] = useState(false);
  const fab = useRef<HTMLButtonElement>(null);
  const url = `/api/v1/projects/${projectId}/assistant`;
  const pending = !!messages?.some((m) => m.status === 'PENDING');

  const load = useCallback(async () => {
    const data = await api<{ messages: Msg[] }>(url).catch(() => null);
    if (data) setMessages(data.messages);
    return data?.messages;
  }, [url]);

  // /assistant links (old tab, notifications) land here with ?assistant=1.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('assistant') !== '1') return;
    setOpen(true);
    q.delete('assistant');
    const rest = q.toString();
    window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''));
  }, []);

  useEffect(() => {
    if (open && messages === null) void load();
  }, [open, messages, load]);

  // Poll only while a reply is being written; a reply that lands while the panel is closed marks the button.
  useEffect(() => {
    if (!pending) return;
    const id = setInterval(async () => {
      const next = await load();
      if (next && !next.some((m) => m.status === 'PENDING') && !open) setUnread(true);
    }, POLL_MS);
    return () => clearInterval(id);
  }, [pending, open, load]);

  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => fab.current?.focus());
  };

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.section
            key="panel"
            role="dialog"
            aria-labelledby={`${ids}-h`}
            onKeyDown={(e) => e.key === 'Escape' && close()}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.97, filter: 'blur(4px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.32, ease: EASE }}
            style={{ transformOrigin: 'bottom right' }}
            className="fixed inset-0 z-50 flex flex-col bg-card sm:inset-auto sm:right-6 sm:bottom-24 sm:h-[min(42rem,calc(100dvh-8rem))] sm:w-[26rem] sm:rounded-card sm:border sm:border-border sm:"
          >
            <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar />
                <div className="min-w-0">
                  <h2 id={`${ids}-h`} className="text-sm font-medium">
                    {t('title')}
                  </h2>
                  <p className="text-xs text-muted-foreground">{t('subtitle')}</p>
                </div>
              </div>
              <Button variant="ghost" size="icon" onClick={close} aria-label={t('close')}>
                <X aria-hidden className="size-4" />
              </Button>
            </header>
            <Thread
              projectId={projectId}
              url={url}
              messages={messages}
              setMessages={setMessages}
              load={load}
            />
          </motion.section>
        )}
      </AnimatePresence>

      <motion.button
        ref={fab}
        type="button"
        data-assistant-fab
        onClick={() => {
          if (open) return close();
          setOpen(true);
          setUnread(false);
        }}
        aria-expanded={open}
        // Matches the visible text, so voice control ("click Ask the assistant") finds it.
        aria-label={open ? t('close') : t('fab')}
        whileTap={reduce ? undefined : { scale: 0.96 }}
        className={`fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 size-14 items-center justify-center rounded-full bg-primary font-medium sm:w-auto sm:justify-start sm:gap-2 sm:pr-5 sm:pl-2 text-primary-foreground ring-4 ring-background transition-colors outline-none hover:bg-[color-mix(in_oklch,var(--color-signal),var(--color-ink)_12%)] focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:right-6 sm:bottom-6 ${open ? 'hidden sm:flex' : 'flex'}`}
      >
        {open ? (
          <span className="flex size-10 items-center justify-center">
            <X aria-hidden className="size-5" />
          </span>
        ) : (
          <span className="flex size-12 items-center justify-center rounded-full bg-primary-foreground sm:size-10">
            <Dit mood={pending ? 'thinking' : 'idle'} crop="face" className="size-9 sm:size-7" />
          </span>
        )}
        <span className="hidden text-sm sm:inline">{open ? t('close') : t('fab')}</span>
        {!open && (pending || unread) && (
          <span className="absolute -top-0.5 -right-0.5 flex size-3.5 items-center justify-center rounded-full bg-background">
            <span
              className={`size-2.5 rounded-full bg-ink-2 ${pending ? 'motion-safe:animate-pulse' : ''}`}
            />
            <span className="sr-only">{t(pending ? 'badgePending' : 'badgeNew')}</span>
          </span>
        )}
      </motion.button>
    </>
  );
}

function Avatar({ mood = 'idle' }: { mood?: DitMood }) {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center overflow-visible rounded-full bg-paper-3 ring-1 ring-field">
      <Dit mood={mood} crop="face" className="size-6" />
    </span>
  );
}

function Thread({
  projectId,
  url,
  messages,
  setMessages,
  load,
}: {
  projectId: string;
  url: string;
  messages: Msg[] | null;
  setMessages: (fn: (m: Msg[] | null) => Msg[] | null) => void;
  load: () => Promise<Msg[] | undefined>;
}) {
  const t = useTranslations('Assistant');
  const [text, setText] = useState('');
  const { run, busy, error } = useAction();
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const hint = useId();
  const pending = !!messages?.some((m) => m.status === 'PENDING');

  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  // Newest at the bottom, like any chat.
  useLayoutEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [messages]);
  // The box grows with the question, up to six lines, then scrolls.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 152)}px`;
  }, [text]);

  const send = async (q: string) => {
    const question = q.trim();
    if (question.length < 3 || busy || pending) return;
    // Show the question and the typing indicator at once; the server's copy replaces them on the next load.
    setMessages((m) => [
      ...(m ?? []),
      { id: 'local-q', role: 'USER', status: 'DONE', content: { text: question } },
      { id: 'local-a', role: 'ASSISTANT', status: 'PENDING', content: {} },
    ]);
    setText('');
    const ok = await run(() => api(url, { method: 'POST', body: { text: question } }), { refresh: false });
    if (!ok) {
      setText(question);
      setMessages((m) => m?.filter((x) => !x.id.startsWith('local-')) ?? null);
      return;
    }
    await load();
  };
  const retryFor = (i: number) =>
    messages
      ?.slice(0, i)
      .reverse()
      .find((m) => m.role === 'USER')?.content.text;

  return (
    <>
      {/* The log role goes on the scroller: on the <ol> itself it would hide the list from screen readers. */}
      <div
        ref={log}
        role="log"
        aria-live="polite"
        aria-label={t('conversation')}
        className="flex-1 overflow-y-auto overscroll-contain px-5 py-5 [scrollbar-color:var(--line)_transparent] [scrollbar-width:thin]"
      >
        <ol className="h-full space-y-5">
          {messages === null ? (
            <li className="space-y-3" aria-busy>
              <span className="sr-only">{t('loading')}</span>
              <div className="ml-auto h-9 w-2/3 animate-pulse rounded-card bg-muted" />
              <div className="h-20 w-5/6 animate-pulse rounded-card bg-muted/60" />
            </li>
          ) : messages.length === 0 ? (
            <li className="flex h-full flex-col justify-end gap-4 pb-1">
              <Dit mood="happy" className="size-20 -ml-2" />
              <div className="space-y-1.5">
                <p className="text-lg font-medium text-balance">{t('emptyTitle')}</p>
                <p className="max-w-[40ch] text-sm text-muted-foreground">{t('emptyBody')}</p>
              </div>
              <ul className="flex flex-col items-start gap-2" aria-label={t('suggestions')}>
                {(['a', 'b', 'c'] as const).map((k) => (
                  <li key={k}>
                    <button
                      type="button"
                      onClick={() => void send(t(`suggest.${k}`))}
                      className="rounded-card border border-border px-3.5 py-2 text-left text-sm transition-colors hover:border-line hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none pointer-coarse:py-3"
                    >
                      {t(`suggest.${k}`)}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ) : (
            messages.map((m, i) =>
              m.role === 'USER' ? (
                <li key={m.id} className="flex justify-end">
                  <p className="max-w-[85%] rounded-card rounded-br-md bg-muted px-4 py-2.5 text-sm whitespace-pre-wrap">
                    <span className="sr-only">{t('you')}: </span>
                    {m.content.text}
                  </p>
                </li>
              ) : (
                <li key={m.id} className="flex gap-3">
                  <Avatar
                    mood={m.status === 'PENDING' ? 'thinking' : m.status === 'FAILED' ? 'concerned' : 'idle'}
                  />
                  <div className="min-w-0 flex-1 space-y-2 pt-1 text-sm">
                    <p className="text-xs text-muted-foreground">{t('aiLabel')}</p>
                    {m.status === 'PENDING' && <Typing />}
                    {m.status === 'FAILED' && (
                      <div className="space-y-2">
                        <p className="text-destructive">{t('failed')}</p>
                        {retryFor(i) && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy || pending}
                            onClick={() => void send(retryFor(i)!)}
                          >
                            <RotateCcw aria-hidden data-icon="inline-start" className="size-3.5" />
                            {t('retry')}
                          </Button>
                        )}
                      </div>
                    )}
                    {m.status === 'DONE' && (
                      <AnswerView projectId={projectId} messageId={m.id} a={m.content} />
                    )}
                  </div>
                </li>
              ),
            )
          )}
        </ol>
      </div>

      <form
        className="border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <div className="flex items-end gap-2 rounded-card border border-line bg-background p-1.5 pl-3.5 transition-colors focus-within:border-primary/60 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-ring">
          <label htmlFor={`${hint}-q`} className="sr-only">
            {t('ask')}
          </label>
          <textarea
            id={`${hint}-q`}
            ref={input}
            rows={1}
            value={text}
            maxLength={MAX}
            aria-describedby={hint}
            placeholder={t('placeholder')}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends, Shift+Enter breaks the line; never mid-composition (IME).
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(text);
              }
            }}
            className="max-h-38 flex-1 resize-none bg-transparent py-2 text-sm outline-none placeholder:text-muted-foreground pointer-coarse:text-base"
          />
          <Button
            type="submit"
            size="icon"
            className="shrink-0 rounded-full"
            disabled={busy || pending || text.trim().length < 3}
            aria-label={t('send')}
          >
            <ArrowUp aria-hidden className="size-4" />
          </Button>
        </div>
        <div className="flex items-center justify-between gap-3 px-1 pt-2 text-xs text-muted-foreground">
          <p id={hint}>{pending ? t('waitHint') : t('disclaimerShort')}</p>
          {text.length > MAX - 200 && (
            <span className="tabular-nums" aria-live="polite">
              {MAX - text.length}
            </span>
          )}
        </div>
        <FormError code={error} />
      </form>
    </>
  );
}

/** Three dots that take turns, the shape everyone reads as "typing". Still dots when motion is reduced. */
function Typing() {
  const t = useTranslations('Assistant');
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(id);
  }, []);
  return (
    <div role="status" className="space-y-2">
      <span className="inline-flex items-center gap-1 rounded-card rounded-tl-md bg-muted px-4 py-3">
        {[0, 1, 2].map((d) => (
          <span
            key={d}
            aria-hidden
            style={{ animationDelay: `${d * 160}ms` }}
            className="size-1.5 rounded-full bg-ink-2 motion-safe:animate-typing"
          />
        ))}
        <span className="sr-only">{t('thinking')}</span>
      </span>
      {slow && <p className="text-xs text-muted-foreground">{t('slow')}</p>}
    </div>
  );
}

function AnswerView({ projectId, messageId, a }: { projectId: string; messageId: string; a: Answer }) {
  const t = useTranslations('Assistant');
  const { run, busy, error } = useAction();
  const [added, setAdded] = useState<number[]>([]);
  return (
    <div className="space-y-4 leading-relaxed">
      {!!a.facts?.length && (
        <ul className="space-y-2.5">
          {a.facts.map((f, i) => (
            <li key={i} className="space-y-1">
              <p>{f.text}</p>
              <p className="flex flex-wrap gap-1">
                {f.refs.length ? (
                  f.refs.map((r) => (
                    <span
                      key={r}
                      className="rounded-md border border-border px-1.5 py-0.5 font-mono text-xs text-muted-foreground"
                    >
                      {r}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground italic">{t('noRef')}</span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
      {!!a.recommendations?.length && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">{t('recommendations')}</h3>
          <ul className="list-disc space-y-1 pl-5 marker:text-ink-3">
            {a.recommendations.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      {!!a.proposedTasks?.length && (
        <div className="space-y-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('proposedTasks')}</h3>
          <ul className="space-y-2">
            {a.proposedTasks.map((p, i) => (
              <li key={i} className="space-y-2 rounded-card border border-border bg-background/60 p-3">
                <div className="space-y-0.5">
                  <p className="font-medium">{p.title}</p>
                  <p className="text-muted-foreground">{p.description}</p>
                </div>
                {added.includes(i) ? (
                  <Link
                    href={`/workspace/projects/${projectId}/roadmap`}
                    className="inline-block text-xs text-signal-text underline underline-offset-2"
                  >
                    {t('added')}
                  </Link>
                ) : (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={busy}
                    onClick={async () => {
                      const ok = await run(
                        () =>
                          api(`/api/v1/projects/${projectId}/assistant/${messageId}/tasks`, {
                            method: 'POST',
                            body: { index: i },
                          }),
                        { refresh: false },
                      );
                      if (ok) setAdded((x) => [...x, i]);
                    }}
                  >
                    {t('addTask')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <FormError code={error} />
    </div>
  );
}
