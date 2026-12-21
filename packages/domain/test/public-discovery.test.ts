import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPublicDiscoveryService } from '../src';
import { startHarness, type Harness } from './harness';

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
  await h.prisma.sdg.create({ data: { id: 6, code: 'SDG6', title: 'Clean Water' } });
});
afterAll(() => h?.stop());

const make = async (slug: string, state: string, visibility = 'PUBLIC') => {
  const owner = await h.user(`${slug}@example.org`);
  return h.prisma.project.create({
    data: {
      dpgIntent: true,
      slug,
      name: `Water ${slug}`,
      summary: 'Clean water mapping',
      problem: 'Wells are unmapped',
      state: state as never,
      visibility: visibility as never,
      ownerUserId: owner.userId,
      sdgs: { create: { sdgId: 6 } },
    },
  });
};

describe('public discovery (leak tests)', () => {
  it('only approved public projects are visible; hidden ones 404 exactly like missing ones', async () => {
    const approved = await make('ok-water', 'APPROVED');
    await h.prisma.assessmentRun.create({
      data: {
        projectId: approved.id,
        standardVersion: '1.1.7',
        assessorVersion: '1',
        trigger: 'baseline',
        status: 'COMPLETED',
        isCurrent: true,
        metCount: 7,
        readiness: 78,
      },
    });
    for (const [slug, state, vis] of [
      ['draft-water', 'DRAFT'],
      ['pending-water', 'UNDER_REVIEW'],
      ['rejected-water', 'REJECTED'],
      ['suspended-water', 'SUSPENDED'],
      ['unlisted-water', 'APPROVED', 'UNLISTED'],
    ] as const)
      await make(slug, state, vis);
    const svc = createPublicDiscoveryService(h);

    const list = await svc.list({ q: 'water' });
    expect(list.items.map((p) => p.slug)).toEqual(['ok-water']);
    expect(list.items[0]!.assessment).toMatchObject({ readiness: 78, metCount: 7, kind: 'internal' });

    const missing = await svc.getBySlug('nope').catch((e) => e);
    for (const slug of [
      'draft-water',
      'pending-water',
      'rejected-water',
      'suspended-water',
      'unlisted-water',
    ]) {
      const err = await svc.getBySlug(slug).catch((e) => e);
      expect({ name: err.name, code: err.code, message: err.message }).toEqual({
        name: missing.name,
        code: missing.code,
        message: missing.message,
      });
    }
  });

  it('public responses contain only whitelisted fields', async () => {
    const profile = await createPublicDiscoveryService(h).getBySlug('ok-water');
    expect(Object.keys(profile).sort()).toEqual([
      'approvedAt',
      'assessment',
      'category',
      'checking',
      'dpg',
      'dpgRegistryStatus',
      'intendedUsers',
      'license',
      'links',
      'maturity',
      'name',
      'ownerOrg',
      'problem',
      'sdgs',
      'showcase',
      'slug',
      'summary',
      'supportNeeds',
      'supportNote',
    ]);
    const card = (await createPublicDiscoveryService(h).list({})).items[0]!;
    expect(Object.keys(card).sort()).toEqual([
      'approvedAt',
      'assessment',
      'category',
      'comments',
      'dpg',
      'maturity',
      'name',
      'recentContributions',
      'sdgs',
      'showcase',
      'slug',
      'summary',
      'supportNeeds',
    ]);
  });
});

describe('sorting and recent activity', () => {
  it('sorts by newest, readiness (unassessed last) and recent verified work; counts only the last 30 days', async () => {
    const now = h.clock.now().getTime();
    const day = 86_400_000;
    const mk = async (slug: string, acceptedDaysAgo: number, readiness: number | null) => {
      const p = await make(slug, 'APPROVED');
      await h.prisma.project.update({
        where: { id: p.id },
        data: {
          name: `Sort ${slug}`,
          summary: 'sortable',
          approvedAt: new Date(now - acceptedDaysAgo * day),
        },
      });
      if (readiness !== null)
        await h.prisma.assessmentRun.create({
          data: {
            projectId: p.id,
            standardVersion: '1.1.7',
            assessorVersion: '1',
            trigger: 'baseline',
            status: 'COMPLETED',
            isCurrent: true,
            metCount: 1,
            readiness,
          },
        });
      return p;
    };
    const work = (projectId: string, daysAgo: number, n: number, status = 'VERIFIED') =>
      Promise.all(
        Array.from({ length: n }, (_, i) =>
          h.prisma.contribution.create({
            data: {
              projectId,
              type: 'CODE' as never,
              title: `PR ${i}`,
              status: status as never,
              verifiedAt: new Date(now - daysAgo * day),
            },
          }),
        ),
      );
    const a = await mk('sort-a', 1, null);
    const b = await mk('sort-b', 5, 90);
    const c = await mk('sort-c', 9, 40);
    await work(a.id, 3, 1);
    await work(c.id, 2, 3);
    await work(b.id, 45, 5); // too old to count
    await work(b.id, 1, 4, 'REVOKED'); // never counts

    const svc = createPublicDiscoveryService(h);
    const slugs = async (sort?: 'recent' | 'readiness' | 'active') =>
      (await svc.list({ q: 'sortable', sort })).items.map((p) => p.slug);
    expect(await slugs('recent')).toEqual(['sort-a', 'sort-b', 'sort-c']);
    expect(await slugs('readiness')).toEqual(['sort-b', 'sort-c', 'sort-a']);
    expect(await slugs('active')).toEqual(['sort-c', 'sort-a', 'sort-b']);
    const cards = (await svc.list({ q: 'sortable', sort: 'active' })).items;
    expect(cards.map((p) => p.recentContributions)).toEqual([3, 1, 0]);
    // Without a query, the default and explicit sorts page over every public project.
    expect((await svc.list({ sort: 'readiness' })).items[0]!.slug).toBe('sort-b');
  });
});

describe('showcase on public cards', () => {
  it('cards carry the image count and a wide cover, never storage keys', async () => {
    const p = await make('show-water', 'APPROVED');
    const mk = (kind: 'MOBILE' | 'DESKTOP', position: number) =>
      h.prisma.projectMedia.create({
        data: {
          projectId: p.id,
          key: `projects/k-${position}.webp`,
          kind,
          position,
          width: 10,
          height: 10,
          bytes: 1,
        },
      });
    await mk('MOBILE', 0);
    const wide = await mk('DESKTOP', 1);
    const svc = createPublicDiscoveryService(h);
    const card = (await svc.list({ q: 'water' })).items.find((i) => i.slug === 'show-water')!;
    expect(card.showcase).toEqual({ count: 2, cover: { id: wide.id, kind: 'DESKTOP' } });
    expect((await svc.getBySlug('show-water')).showcase.count).toBe(2);
    expect(JSON.stringify(await svc.list({}))).not.toContain('projects/k-');
  });
});
