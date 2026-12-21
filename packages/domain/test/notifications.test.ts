import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMAIL_SEND, createNotificationService, type Actor, type Signer } from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
let alice: Actor & { userId: string };
let svc: ReturnType<typeof createNotificationService>;
const signer: Signer = {
  sign: (p) => Buffer.from(JSON.stringify(p)).toString('base64url'),
  verify: <T extends Record<string, unknown>>(t: string) => {
    try {
      return JSON.parse(Buffer.from(t, 'base64url').toString()) as T;
    } catch {
      return null;
    }
  },
};
const emailJobs = () => h.prisma.outboxEvent.count({ where: { type: EMAIL_SEND } });

beforeAll(async () => {
  h = await startHarness();
  alice = (await h.user('alice@example.org')) as typeof alice;
  svc = createNotificationService({
    uow: h.uow,
    email: h.email,
    appUrl: 'https://pipeline.test',
    clock: h.clock,
    signer,
  });
}, 120_000);
afterAll(() => h?.stop());

describe('notifications (P2.7)', () => {
  it('dedupes per event and recipient', async () => {
    const n = {
      type: 'contribution.verified' as const,
      userIds: [alice.userId],
      title: 'Verified',
      link: '/workspace/profile',
      key: 'k1',
    };
    expect(await svc.notify(n)).toEqual({ created: 1 });
    expect(await svc.notify(n)).toEqual({ created: 0 });
    expect(await emailJobs()).toBe(1);
    expect((await svc.inbox(alice)).unread).toBe(1);
  });

  it('respects preferences, except for essential security notices', async () => {
    await svc.setPreference(alice, 'contribution.verified', { email: 'NEVER' });
    await svc.notify({
      type: 'contribution.verified',
      userIds: [alice.userId],
      title: 'Again',
      link: '/',
      key: 'k2',
    });
    expect(await emailJobs()).toBe(1);
    await expect(svc.setPreference(alice, 'security.event', { email: 'NEVER' })).rejects.toMatchObject({
      code: 'notification.essential',
    });
    await svc.handle('security.event', 'sign_in:a:1', { userId: alice.userId, kind: 'sign_in' });
    expect(await emailJobs()).toBe(2);
  });

  it('emails a link and an unsubscribe header, once; suppressed addresses are skipped', async () => {
    const n = await h.prisma.notification.findFirstOrThrow({ where: { dedupeKey: `k1:${alice.userId}` } });
    expect(await svc.sendEmail(n.id)).toBe('sent');
    expect(await svc.sendEmail(n.id)).toBe('already');
    const mail = h.sent.at(-1)!;
    expect(mail.text).toContain('https://pipeline.test/workspace/profile');
    expect(mail.headers?.['List-Unsubscribe']).toMatch(
      /^<https:\/\/pipeline\.test\/api\/v1\/unsubscribe\?token=/,
    );

    const sec = await h.prisma.notification.findFirstOrThrow({ where: { type: 'security.event' } });
    await svc.recordBounce({ type: 'bounce', email: 'ALICE@example.org' });
    expect(await svc.sendEmail(sec.id)).toBe('suppressed');
    expect((await svc.preferences(alice)).suppressed?.reason).toBe('BOUNCE');
    await svc.clearSuppression(alice);
    expect(await svc.sendEmail(sec.id)).toBe('sent');
    expect(h.sent.at(-1)!.headers).toBeUndefined(); // essential mail has no unsubscribe
  });

  it('one-click unsubscribe turns off that email type', async () => {
    const token = signer.sign({ u: alice.userId, t: 'task.assignment' }, 60);
    expect(await svc.unsubscribe(token)).toEqual({ type: 'task.assignment' });
    const p = (await svc.preferences(alice)).types.find((x) => x.type === 'task.assignment')!;
    expect(p.email).toBe('NEVER');
    await expect(
      svc.unsubscribe(signer.sign({ u: alice.userId, t: 'security.event' }, 60)),
    ).rejects.toMatchObject({ code: 'notification.bad_token' });
  });

  it('daily digest bundles digest-type notifications once per window', async () => {
    const before = h.sent.length;
    await svc.notify({
      type: 'assessment.completed',
      userIds: [alice.userId],
      title: 'Assessed A',
      link: '/a',
      key: 'd1',
    });
    await svc.notify({
      type: 'assessment.completed',
      userIds: [alice.userId],
      title: 'Assessed B',
      link: '/b',
      key: 'd2',
    });
    expect(await svc.digest('DAILY')).toEqual({ sent: 1 });
    expect(h.sent.length).toBe(before + 1);
    expect(h.sent.at(-1)!.text).toContain('Assessed A');
    expect(h.sent.at(-1)!.text).toContain('Assessed B');
    expect(await svc.digest('DAILY')).toEqual({ sent: 0 });
  });

  it('puts news from followed companies in its own digest section, after the rest (#112)', async () => {
    await svc.notify({
      type: 'assessment.completed',
      userIds: [alice.userId],
      title: 'Own update',
      link: '/o',
      key: 'f1',
    });
    await svc.notify({
      type: 'project.followed',
      userIds: [alice.userId],
      title: 'Acme reached a milestone',
      link: '/p',
      key: 'f2',
    });
    h.advance(86400_000);
    expect(await svc.digest('DAILY')).toEqual({ sent: 1 });
    const { text, html } = h.sent.at(-1)!;
    expect(text.indexOf('Own update')).toBeLessThan(text.indexOf('From companies you follow'));
    expect(text.indexOf('From companies you follow')).toBeLessThan(text.indexOf('Acme reached a milestone'));
    expect(html).toContain('From companies you follow');
  });

  it('mark all read clears the unread count', async () => {
    await svc.markRead(alice, 'all');
    expect((await svc.inbox(alice)).unread).toBe(0);
  });
});
