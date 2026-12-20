import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const { workspaceSessions } = JSON.parse(
  readFileSync(new URL('./.fixture.json', import.meta.url), 'utf8'),
) as {
  workspaceSessions: Record<'desktop' | 'mobile', string>;
};

for (const device of ['desktop', 'mobile'] as const) {
  test(`first workspace visit covers all four sections on ${device}`, async ({ page, baseURL }) => {
    test.setTimeout(420_000);
    const mobile = device === 'mobile';
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1366, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page
      .context()
      .addCookies([{ name: 'authjs.session-token', value: workspaceSessions[device], url: baseURL! }]);
    await page.goto('/workspace', { waitUntil: 'domcontentloaded' });
    const popover = page.locator('.driver-popover');
    await expect(popover).toBeVisible({ timeout: 90_000 });
    for (const [title, target] of [
      ['Companies', '[data-workspace-tour="projects"]'],
      ['Organizations', '[data-workspace-tour="organizations"]'],
      ['Your public profile', mobile ? '#workspace-menu' : 'a[href="/workspace/profile"]'],
      ['Funding', '[data-workspace-tour="funding"]'],
    ] as const) {
      await expect(popover.locator('.driver-popover-title')).toHaveText(title);
      await expect(page.locator(target + '.driver-active-element')).toBeVisible();
      await popover.getByRole('button', { name: title === 'Funding' ? 'Done' : 'Next' }).click();
    }
    await expect(popover).toBeHidden();
    await page.reload({ waitUntil: 'domcontentloaded' });
    const replay = page.getByRole('button', { name: 'Take a tour' });
    await expect(replay).toHaveAttribute('data-tour-suppressed', 'true', { timeout: 90_000 });
    await expect(popover).toBeHidden();
    await replay.click();
    await expect(popover).toContainText('Companies', { timeout: 15_000 });
    await page.keyboard.press('Escape');
    await expect(popover).toBeHidden();
  });
}
