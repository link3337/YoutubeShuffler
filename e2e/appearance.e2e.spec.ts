import { expect, test, type Page } from '@playwright/test';

const buttonColor = (page: Page) =>
  page
    .getByRole('button', { name: 'Connect chat' })
    .evaluate((button) => getComputedStyle(button).backgroundColor);

test('the accent color can be changed, survives a restart and can be reset', async ({ page }) => {
  await page.goto('/settings');
  const input = page.getByRole('textbox', { name: 'Accent color' });
  const initial = await buttonColor(page);

  await input.fill('#d9480f');
  await expect.poll(() => buttonColor(page)).not.toBe(initial);
  const changed = await buttonColor(page);

  await page.reload();
  await expect(input).toHaveValue('#d9480f');
  expect(await buttonColor(page)).toBe(changed);

  await page.getByRole('button', { name: 'Reset color' }).click();
  await expect.poll(() => buttonColor(page)).toBe(initial);
  await expect(input).toHaveValue('#147c82');
});

test('an invalid saved accent color is ignored', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ytpl-accent-color', 'not a color'));
  await page.goto('/settings');
  await expect(page.getByRole('textbox', { name: 'Accent color' })).toHaveValue('#147c82');
});
