import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const fx = JSON.parse(readFileSync(new URL('./.fixture.json', import.meta.url), 'utf8')) as {
  projectId: string;
  tabSession: string;
  tour: { projectId: string };
};

test('project tab tours wait for available sections and highlight visible content once', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(900_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.context().addCookies([{ name: 'authjs.session-token', value: fx.tabSession, url: baseURL! }]);
  const base = '/workspace/projects/' + fx.projectId;
  const draft = '/workspace/projects/' + fx.tour.projectId;
  const trigger = page.getByRole('button', { name: 'Show me around' });
  const popover = page.locator('.driver-popover');
  await page.goto(draft + '/updates', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-project-tour="navigation"] a')).toHaveCount(2);
  await expect(trigger).toHaveCount(0);

  for (const tab of ['overview', 'roadmap', 'application', 'showcase', 'updates', 'rewards', 'settings']) {
    const path = tab === 'overview' ? base : base + '/' + tab;
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(popover).toBeVisible({ timeout: 90_000 });
    const active = page.locator('.driver-active-element[data-project-tour]');
    const targets = new Set();
    for (let i = 0; i < 5; i++) {
      await expect(active).toBeVisible();
      const target = await active.getAttribute('data-project-tour');
      if (i === 0) expect(target).toBe('navigation');
      else expect(target?.startsWith(tab + '-')).toBe(true);
      targets.add(target);
      const next = popover.locator('.driver-popover-next-btn');
      const done = (await next.textContent()) === 'Done';
      await next.click();
      if (done) break;
    }
    if (tab === 'rewards') {
      expect(targets.has('rewards-intro')).toBe(true);
      expect(targets.has('rewards-propose')).toBe(
        await page.locator('[data-project-tour="rewards-propose"] form').isVisible(),
      );
    }
    if (tab === 'settings') expect(targets.has('settings-dpg')).toBe(true);
    expect(targets.size).toBeGreaterThanOrEqual(3);
    await expect(popover).toBeHidden();
  }

  await page.goto(base + '/updates', { waitUntil: 'domcontentloaded' });
  await expect(trigger).toHaveAttribute('data-tour-suppressed', 'true', { timeout: 90_000 });
  await expect(popover).toBeHidden();
});
