import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const { creatorSession } = JSON.parse(readFileSync(new URL('./.fixture.json', import.meta.url), 'utf8')) as {
  creatorSession: string;
};

test('creating a first draft introduces setup once and allows replay', async ({ page, baseURL }) => {
  test.setTimeout(600_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.context().addCookies([{ name: 'authjs.session-token', value: creatorSession, url: baseURL! }]);

  const openDraft = async () => {
    const response = await page.request.post('/api/v1/projects', {
      headers: { origin: baseURL! },
      data: { name: 'Journey Clinic ' + Date.now() },
      timeout: 180_000,
    });
    expect(response.status()).toBe(201);
    const { id } = await response.json();
    await page.goto('/workspace/projects/' + id, { waitUntil: 'domcontentloaded' });
  };

  const popover = page.locator('.driver-popover');
  const replay = page.getByRole('button', { name: 'Show me around' });
  await openDraft();
  await expect(popover).toContainText('Your company workspace', { timeout: 90_000 });
  await expect(page.locator('.driver-active-element')).toHaveAttribute('data-project-tour', 'navigation');
  await popover.getByRole('button', { name: 'Next' }).click();
  await expect(popover).toContainText('nine Digital Public Goods indicators');
  await expect(page.locator('.driver-active-element')).toHaveAttribute('data-project-tour', 'setup-progress');
  await popover.getByRole('button', { name: 'Next' }).click();
  await expect(popover).toContainText('Start with Basics');
  await expect(page.locator('.driver-active-element')).toHaveAttribute('data-project-tour', 'setup-start');
  await popover.getByRole('button', { name: 'Done' }).click();
  await expect(popover).toBeHidden();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(replay).toHaveAttribute('data-tour-suppressed', 'true', { timeout: 90_000 });
  await expect(popover).toBeHidden();
  await replay.click();
  await expect(popover).toContainText('Your company workspace', { timeout: 15_000 });
  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden();

  await openDraft();
  await expect(replay).toHaveAttribute('data-tour-suppressed', 'true', { timeout: 90_000 });
  await expect(popover).toBeHidden();
});
