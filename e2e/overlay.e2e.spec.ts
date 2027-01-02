import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Put together like in src-tauri/src/overlay.rs.
const readOverlay = (name: string) => readFileSync(`src-tauri/overlay/${name}`, 'utf8');
const overlayPage = readOverlay('overlay.html').replace('/* render.js */', () =>
  readOverlay('render.js').replace('export function', 'function')
);

const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAP8AAAAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';

const song = {
  videoId: 'aaaaaaaaaaa',
  title: 'A </script> title',
  artist: '',
  requestedBy: 'Viewer',
  next: 'Song B',
  showThumbnail: false,
  colors: null,
  progress: null,
  gif: '',
  dancing: false,
  gifSpeed: 1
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

test('the GIF only dances while a song plays', async ({ page }) => {
  const show = (value: object | null) =>
    page.evaluate((next) => (window as any).showSong(next, '__VERSION__'), value);
  const gif = page.locator('#gif');
  await page.setContent(overlayPage);
  await show(song);
  await expect(page.locator('#card')).toHaveClass('visible');
  await expect(gif).toBeHidden();

  await show({ ...song, gif: GIF, dancing: true });
  await expect(gif).toHaveCSS('opacity', '1');
  await show({ ...song, gif: GIF, dancing: false });
  await expect(gif).toHaveCSS('opacity', '0');
  await show({ ...song, gif: GIF, dancing: true });
  await expect(gif).toHaveCSS('opacity', '1');
  await show(null);
  await expect(gif).toHaveCSS('opacity', '0');
});

test('the GIF bounces with the sound in OBS', async ({ page }) => {
  let level = '0.00';
  // OBS gives local files this address, which may not connect to the app.
  await page.route('http://absolute/**', (route) => {
    const { pathname } = new URL(route.request().url());
    const scripts: Record<string, string> = {
      '/now-playing.js': `showSong(${JSON.stringify({ ...song, gif: GIF, dancing: true })}, '__VERSION__')`,
      '/level.js': `showLevel(${level});`
    };
    return pathname in scripts
      ? route.fulfill({ contentType: 'text/javascript', body: scripts[pathname] })
      : route.fulfill({ contentType: 'text/html', body: overlayPage });
  });
  await page.goto('http://absolute/overlay.html');
  const gif = page.locator('#gif');
  await expect(gif).toHaveCSS('opacity', '1');
  await expect(gif).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
  level = '1.00';
  await expect(gif).toHaveCSS('transform', 'matrix(1.08, 0, 0, 1.08, 0, -14)');
  level = '0.00';
  await expect(gif).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
});

test('a GIF can be chosen for the overlay', async ({ page }) => {
  await page.addInitScript((gif) => {
    let choices = 0;
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: () => 0,
        invoke: async (command: string) => {
          if (command === 'load_overlay_gif') {
            return Uint8Array.from(atob(gif.split(',')[1]), (char) => char.charCodeAt(0)).buffer;
          }
          if (command !== 'choose_overlay_gif') return null;
          choices += 1;
          if (choices === 1) throw 'This file is not a GIF.';
          return true;
        }
      }
    });
  }, GIF);
  await page.goto('/settings');
  const toggle = page.getByRole('switch', { name: /dancing GIF/ });
  await expect(toggle).toBeDisabled();

  const choose = page.getByRole('button', { name: 'Choose GIF' });
  await choose.click();
  await expect(page.getByText('This file is not a GIF.')).toBeVisible();
  await expect(toggle).toBeDisabled();

  await choose.click();
  await expect(toggle).toBeChecked();
  await expect(page.locator('#gif')).toHaveAttribute('src', GIF);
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
