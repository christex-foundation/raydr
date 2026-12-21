import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createContributorService, createIdentityService } from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(() => h?.stop());

describe('first-session contributor setup (#120)', () => {
  it('is offered until it is skipped, and never to someone who already has a profile', async () => {
    const contributors = createContributorService({ uow: h.uow, clock: h.clock });
    const identity = createIdentityService({ uow: h.uow } as never);
    const newcomer = await h.user('setup-new@example.org');
    expect(await contributors.needsSetup(newcomer)).toBe(true);
    await identity.claimTour(newcomer, 'contributor.setup');
    expect(await contributors.needsSetup(newcomer)).toBe(false);

    const veteran = await h.user('setup-old@example.org');
    await contributors.updateMine(veteran, { handle: 'setup-old' });
    expect(await contributors.needsSetup(veteran)).toBe(false);
  });
});
