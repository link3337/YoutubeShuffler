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

test('a theme changes the background and replaces a custom accent color', async ({ page }) => {
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.goto('/settings');
  const input = page.getByRole('textbox', { name: 'Accent color' });
  const initial = await background();
  await input.fill('#d9480f');

  await page.getByRole('radio', { name: 'Synthwave' }).click();
  await expect.poll(background).toBe('rgb(26, 16, 38)');
  await expect(input).toHaveValue('#c2258f');

  await page.reload();
  await expect(page.getByRole('radio', { name: 'Synthwave' })).toBeChecked();
  expect(await background()).not.toBe(initial);
});

test('the OBS overlay uses the theme colors only when turned on', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ytpl-theme', 'midnight');
    localStorage.setItem(
      'ytpl_last',
      JSON.stringify({ queue: [{ videoId: 'aaaaaaaaaaa', title: 'A' }], currentIndex: 0 })
    );
    class MockPlayer {
      constructor(_element: unknown, options: any) {
        setTimeout(() => options.events.onReady({ target: this }), 0);
      }
      loadVideoById() {}
      playVideo() {}
    }
    const songs: any[] = [];
    Object.assign(window, {
      songs,
      YT: { Player: MockPlayer, PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2 } },
      __TAURI_INTERNALS__: {
        transformCallback: () => 0,
        invoke: async (command: string, args: any) => {
          if (command === 'update_overlay' && args.song) songs.push(args.song);
          return command === 'update_overlay' ? 'overlay.html' : null;
        }
      }
    });
  });
  await page.goto('/settings');
  const colors = () => page.evaluate(() => (window as any).songs.at(-1)?.colors);
  await expect.poll(colors).toBeNull();

  await page.getByRole('switch', { name: 'Use the colors of the app theme' }).click();
  await expect.poll(colors).toMatchObject({ background: 'rgba(15, 20, 36, 0.88)', text: '#fff' });
});

test('glow and compact queue are saved', async ({ page }) => {
  const glow = () =>
    page.evaluate(() => document.documentElement.style.getPropertyValue('--app-glow'));
  await page.goto('/settings');
  expect(await glow()).toBe('1');
  await page.getByRole('slider', { name: 'Background glow' }).press('Home');
  await expect.poll(glow).toBe('0');
  await page.getByRole('switch', { name: 'Compact queue' }).click();

  await page.goto('/home');
  expect(await glow()).toBe('0');
  await expect(page.locator('.queue-card')).toHaveAttribute('data-compact', 'true');
});

test('the player moves above the import cards without being reloaded', async ({ page }) => {
  await page.goto('/home');
  const top = (selector: string) =>
    page.locator(selector).evaluate((element) => element.getBoundingClientRect().top);
  const importButton = 'button:has-text("Open Manual Input")';
  expect(await top('.player-area')).toBeGreaterThan(await top(importButton));

  await page.locator('.player-area').evaluate((element) => {
    (window as any).playerArea = element;
  });
  await page.locator('input[type="file"][accept*=".json"]').setInputFiles({
    name: 'playlist.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ entries: [{ id: 'aaaaaaaaaaa', title: 'A' }] }))
  });
  await expect(page.locator('.queue-item')).toHaveCount(1);
  expect(await top('.player-area')).toBeLessThan(await top(importButton));
  const isSameElement = () =>
    page
      .locator('.player-area')
      .evaluate((element) => element === (window as any).playerArea && element.isConnected);
  expect(await isSameElement()).toBe(true);
});
