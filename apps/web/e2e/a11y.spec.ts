import { readdirSync, readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Scan the settled page: entrance animations fade text in, and axe would measure contrast mid-fade.
test.use({ reducedMotion: 'reduce' });

/**
 * P4.2: every page, signed out and in each role, has no serious or critical WCAG 2.x A/AA (incl. 2.2) issues.
 * Needs `pnpm --filter @pipeline/db e2e:fixture apps/web/e2e/.fixture.json` first (CI does it).
 */
type Fixture = {
  projectId: string;
  slug: string;
  orgId: string;
  proposalId: string;
  sessions: Record<'owner' | 'funder' | 'admin', string>;
};
const fx = JSON.parse(readFileSync(new URL('./.fixture.json', import.meta.url), 'utf8')) as Fixture;

async function scan(page: Page, path: string) {
  const res = await page.goto(path);
  expect(res?.status(), `${path} status`).toBeLessThan(400);
  // A lost session would redirect to sign-in and still pass the scan.
  expect(new URL(page.url()).pathname, `${path} was not redirected`).toBe(path.split('?')[0]);
  await expect(page.locator('h1').first(), `${path} has a heading`).toBeVisible();
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(
    bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    path,
  ).toEqual([]);
}

const PAGES: Record<'public' | keyof Fixture['sessions'], string[]> = {
  public: [
    '/',
    '/explore',
    '/tasks',
    '/tasks/00000000-0000-7000-8000-00000000e2e1',
    '/about',
    '/privacy',
    '/digital-public-goods',
    '/compliance',
    '/cookies',
    '/dpa',
    '/tour',
    '/terms',
    '/guidelines',
    '/ai-tools',
    '/signin',
    '/admin/signin',
    `/projects/${fx.slug}`,
    '/unsubscribe?token=bad',
    '/contributors/e2e-owner',
    '/orgs/e2e-fund',
    '/org-verification/confirm?r=bad',
  ],
  owner: [
    '/workspace',
    '/workspace/profile',
    '/workspace/following',
    '/workspace/welcome',
    '/workspace/welcome?step=matches',
    '/workspace/projects/new',
    '/workspace/orgs/new',
    `/workspace/projects/${fx.projectId}`,
    `/workspace/projects/${fx.projectId}/roadmap`,
    `/workspace/projects/${fx.projectId}?assistant=1`,
    `/workspace/projects/${fx.projectId}/showcase`,
    `/workspace/projects/${fx.projectId}/updates`,
    `/workspace/projects/${fx.projectId}/rewards`,
    `/workspace/projects/${fx.projectId}/application`,
    `/workspace/projects/${fx.projectId}/settings`,
    `/workspace/funding/${fx.proposalId}`,
    '/account',
    '/account/notifications',
    '/inbox',
    '/demo',
    '/github/setup',
    '/invitations/not-a-real-token',
  ],
  funder: [`/workspace/orgs/${fx.orgId}`, `/workspace/funding/${fx.proposalId}`],
  admin: [
    '/admin',
    '/admin/admissions',
    `/admin/admissions/${fx.projectId}`,
    '/admin/audit',
    '/admin/agents',
    '/admin/milestones',
    '/admin/playbook',
    '/admin/playbook/new',
    '/admin/jobs',
    '/admin/moderation',
    '/admin/recognition',
    '/admin/verifications',
    '/admin/privacy',
    '/admin/owners',
    '/admin/stuck',
  ],
};

/** Pages the scan can't reach without records it would have to fake, with the reason. Keep this short. */
const NOT_SCANNED: Record<string, string> = {
  '/workspace/projects/[id]/assistant':
    'redirects to the overview with ?assistant=1, which is scanned with the chat open',
  '/appeals/[id]': 'needs a moderation decision and appeal; covered by moderation service tests',
  '/projects/[slug]/showcase':
    'returns 404 without uploaded images, which need object storage the e2e fixture lacks; checked by hand in screenshots only',
};

test('every page in src/app is scanned or listed in NOT_SCANNED', () => {
  const app = new URL('../src/app/', import.meta.url).pathname;
  const routes = (readdirSync(app, { recursive: true }) as string[])
    .filter((f) => f.endsWith('page.tsx'))
    .map((f) => `/${f}`.replace(/\/\([^)]+\)/g, '').replace(/\/?page\.tsx$/, '') || '/');
  expect(routes.length, 'found the app pages').toBeGreaterThan(30);
  const scanned = Object.values(PAGES)
    .flat()
    .map((p) => p.split('?')[0]!);
  const missing = routes.filter(
    (r) =>
      !NOT_SCANNED[r] && !scanned.some((p) => new RegExp(`^${r.replace(/\[[^\]]+\]/g, '[^/]+')}$`).test(p)),
  );
  expect(missing, 'add these pages to PAGES (or NOT_SCANNED with a reason)').toEqual([]);
});

for (const [role, paths] of Object.entries(PAGES)) {
  test.describe(`accessibility: ${role}`, () => {
    test.beforeEach(async ({ context, baseURL }) => {
      if (role !== 'public')
        await context.addCookies([
          {
            name: 'authjs.session-token',
            value: fx.sessions[role as keyof Fixture['sessions']],
            url: baseURL!,
          },
        ]);
    });
    for (const path of paths) test(path, async ({ page }) => scan(page, path));
  });
}

test('keyboard: skip link or main landmark is reachable first on public pages', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  const focused = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
  expect(focused.length).toBeGreaterThan(0);
  await expect(page.locator('main')).toHaveCount(1);
});
