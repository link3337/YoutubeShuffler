import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Put together like in src-tauri/src/overlay.rs.
const readOverlay = (name: string) => readFileSync(`src-tauri/overlay/${name}`, 'utf8');
const overlayPage = readOverlay('overlay.html').replace('/* render.js */', () =>
  readOverlay('render.js').replace('export function', 'function')
);

const song = {
  videoId: 'aaaaaaaaaaa',
  title: 'A </script> title',
  artist: '',
  requestedBy: 'Viewer',
  next: 'Song B',
  showThumbnail: false,
  colors: null,
  progress: null
};

test('the OBS page shows a song, updates it in place and hides it', async ({ page }) => {
  const show = (value: object | null) =>
    page.evaluate((next) => (window as any).showSong(next, '__VERSION__'), value);
  const card = page.locator('#card');
  await page.setContent(overlayPage);

  await show(song);
  await expect(card).toHaveClass('visible');
  await expect(page.locator('#title')).toHaveText(song.title);
  await expect(page.locator('#details')).toHaveText('Requested by Viewer');
  await expect(page.locator('#next')).toHaveText('Up next: Song B');
  await expect(page.locator('#progress')).toBeHidden();

  const at = await page.evaluate(() => Date.now());
  const progress = { position: 50, duration: 200, playing: false, at };
  await show({ ...song, next: '', progress });
  await expect(card).toHaveClass('visible');
  await expect(page.locator('#next')).toBeHidden();
  await expect(page.locator('#progress')).toHaveAttribute('style', /width: 25%/);

  // Half a minute has passed since the app reported.
  await show({ ...song, progress: { ...progress, playing: true, at: at - 30_000 } });
  const width = await page
    .locator('#progress')
    .evaluate((element) => parseFloat(element.style.width));
  expect(width).toBeGreaterThanOrEqual(40);
  expect(width).toBeLessThan(45);

  await show(null);
  await expect(card).not.toHaveClass('visible');
});

test('the OBS page reloads once the app has replaced it', async ({ page }) => {
  let version = 'old';
  await page.route('**/overlay-test/*', (route) =>
    route.request().url().includes('now-playing.js')
      ? route.fulfill({
          contentType: 'text/javascript',
          body: `showSong(${JSON.stringify({ ...song, title: version })}, '${version}')`
        })
      : route.fulfill({
          contentType: 'text/html',
          body: overlayPage.replace('__VERSION__', version)
        })
  );
  let loads = 0;
  page.on('load', () => (loads += 1));
  await page.goto('/overlay-test/overlay.html');
  await expect(page.locator('#title')).toHaveText('old');
  expect(loads).toBe(1);

  version = 'new';
  await expect(page.locator('#title')).toHaveText('new');
  // Long enough for the page to check again.
  await page.waitForTimeout(1500);
  expect(loads).toBe(2);
});

test('the settings show a preview of the overlay', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __TAURI_INTERNALS__: { transformCallback: () => 0, invoke: async () => null }
    });
  });
  await page.goto('/settings');
  const preview = page.getByRole('img', { name: /Overlay preview/ });
  await expect(preview.locator('#title')).toHaveText('Song title');
  await expect(preview.locator('#next')).toBeHidden();

  await page.getByRole('switch', { name: 'Show the next song' }).click();
  await page.getByRole('switch', { name: 'Show a progress bar' }).click();
  await expect(preview.locator('#next')).toHaveText('Up next: Another song');
  await expect(preview.locator('#progress')).toHaveAttribute('style', /width: 40%/);
});
