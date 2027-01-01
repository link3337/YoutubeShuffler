import { expect, test } from '@playwright/test';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const fixturePath = join(__dirname, 'fixtures', 'playlist.json');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const win = window as unknown as {
      YT?: {
        Player: new (
          element: HTMLDivElement,
          options: {
            videoId: string;
            playerVars?: { autoplay?: number; controls?: number; rel?: number };
            events?: {
              onReady?: (event: {
                target: { loadVideoById: (args: { videoId: string }) => void };
              }) => void;
              onStateChange?: (event: { data: number }) => void;
              onError?: () => void;
            };
          }
        ) => { loadVideoById: (args: { videoId: string }) => void };
        PlayerState: { ENDED: number };
      };
    };

    class MockPlayer {
      loadVideoById(_args: { videoId: string }) {
        // no-op: UI is driven by store state, not iframe.
      }

      constructor(
        _element: HTMLDivElement,
        options: {
          events?: { onReady?: (event: { target: MockPlayer }) => void };
        }
      ) {
        setTimeout(() => {
          options.events?.onReady?.({ target: this });
        }, 0);
      }
    }

    win.YT = {
      Player: MockPlayer,
      PlayerState: { ENDED: 0 }
    };
  });
});

test('load playlist json then interact with queue and controls', async ({ page }) => {
  await page.goto('/home');

  const fileInput = page.locator('input[type="file"][accept*=".json"]');
  await fileInput.setInputFiles(fixturePath);

  const nowPlaying = page.getByText(/Now playing:/i);

  // Verify playlist loaded (has content)
  await expect(nowPlaying).not.toBeEmpty();

  // Get initial now playing text
  const initialText = await nowPlaying.textContent();

  // Click next and verify it changes
  await page.getByRole('button', { name: 'Next' }).click();
  const afterNextText = await nowPlaying.textContent();
  expect(afterNextText).not.toBe(initialText);

  // Click previous and verify it's back to initial
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(nowPlaying).toContainText(initialText || '');

  // Click on queue item 3 and verify it changes
  await page.getByRole('button', { name: /^3\./i }).click();
  const afterQueueClickText = await nowPlaying.textContent();
  expect(afterQueueClickText).not.toBe(initialText);
});

test('desktop app imports a playlist by URL', async ({ page }) => {
  await page.addInitScript(() => {
    const calls: unknown[] = [];
    Object.assign(window, {
      fetchPlaylistCalls: calls,
      __TAURI_INTERNALS__: {
        transformCallback: () => 0,
        invoke: async (command: string, args: unknown) => {
          if (command !== 'fetch_playlist') {
            return 0;
          }
          calls.push(args);
          if (calls.length === 1) {
            throw 'Private playlist';
          }
          return JSON.stringify({
            title: 'Vol. 2',
            entries: [{ id: 'dQw4w9WgXcQ', title: 'Imported song', duration: 60 }]
          });
        }
      }
    });
  });
  await page.goto('/home');

  const input = page.getByRole('textbox', { name: 'YouTube playlist URL' });
  const submit = page.getByRole('button', { name: 'Import', exact: true });
  await input.fill('https://www.youtube.com/playlist?list=PL1234567890');

  await submit.click();
  await expect(page.getByText('Private playlist')).toBeVisible();
  await expect(input).toHaveValue(/PL1234567890/);

  await submit.click();
  await expect(page.getByRole('button', { name: /^1\. Imported song/ })).toBeVisible();
  await expect(page.getByText('Vol. 2').first()).toBeVisible();
  await expect(input).toHaveValue('');
  expect(await page.evaluate(() => (window as any).fetchPlaylistCalls[1])).toEqual({
    playlistId: 'PL1234567890'
  });
});

test('a share code carries a playlist to someone else', async ({ page, browser }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/home');
  await page.locator('input[type="file"][accept*=".json"]').setInputFiles(fixturePath);
  await page.getByRole('button', { name: 'Copy share code' }).click();
  await expect(page.getByText(/Copied share code/).first()).toBeVisible();
  const code = await page.evaluate(() => navigator.clipboard.readText());

  const context = await browser.newContext();
  const friend = await context.newPage();
  await friend.goto('/home');
  const input = friend.getByRole('textbox', { name: 'Share code' });
  const submit = friend.getByRole('button', { name: 'Import', exact: true });
  await input.fill(code.slice(0, -10));
  await submit.click();
  await expect(friend.getByText(/incomplete or damaged/)).toBeVisible();
  await input.fill(code);
  await submit.click();
  await expect(friend.getByText('shared', { exact: true })).toBeVisible();
  await expect(friend.getByRole('button', { name: /^4\./ })).toBeVisible();
  await context.close();
});

test('website does not offer import by URL', async ({ page }) => {
  await page.goto('/home');
  await expect(page.getByRole('button', { name: 'Open Manual Input' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'YouTube playlist URL' })).toHaveCount(0);
});

test('an exported playlist can be imported by someone else', async ({ page, browser }) => {
  await page.goto('/home');
  await page.locator('input[type="file"][accept*=".json"]').setInputFiles(fixturePath);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const file = await (await downloadPromise).path();
  await expect(page.getByText(/Exported "playlist.json"/).first()).toBeVisible();

  const context = await browser.newContext();
  const friend = await context.newPage();
  await friend.goto('/home');
  await friend.locator('input[type="file"][accept*=".json"]').setInputFiles({
    name: 'renamed.json',
    mimeType: 'application/json',
    buffer: readFileSync(file)
  });

  // The name comes from the export, not from the file name.
  await expect(friend.getByText('shared', { exact: true })).toBeVisible();
  await expect(friend.getByText('playlist', { exact: true })).toBeVisible();
  await expect(friend.getByRole('button', { name: /^4\./ })).toBeVisible();
  await context.close();
});

test('desktop app moves the Twitch token out of localStorage', async ({ page }) => {
  await page.addInitScript(() => {
    const credentials = JSON.parse(sessionStorage.getItem('credentials') || '{}');
    if (!sessionStorage.getItem('credentials')) {
      localStorage.setItem(
        'ytpl_twitch_store',
        JSON.stringify({
          state: { twitchChannel: 'me', twitchOauthToken: 'oauth:old' },
          version: 0
        })
      );
    }
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: () => 0,
        invoke: async (command: string, args: { token: string }) => {
          if (command === 'load_twitch_token') {
            return credentials.token ?? null;
          }
          if (command === 'save_twitch_token') {
            credentials.token = args.token;
            sessionStorage.setItem('credentials', JSON.stringify(credentials));
          }
          return 0;
        }
      }
    });
  });
  const localData = () => page.evaluate(() => localStorage.getItem('ytpl_twitch_store'));
  const token = page.getByLabel('OAuth token');

  await page.goto('/settings');
  await expect(token).toHaveValue('oauth:old');
  await expect.poll(localData).not.toContain('oauth:old');
  expect(await localData()).toContain('"me"');

  await page.reload();
  await expect(token).toHaveValue('oauth:old');

  await token.fill('oauth:new');
  await token.blur();
  await page.reload();
  await expect(token).toHaveValue('oauth:new');
  expect(await localData()).not.toContain('oauth:');
});

test('saved playlists can be refreshed from YouTube and combined', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).online = ['aaaaaaaaaaa', 'bbbbbbbbbbb'];
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: () => 0,
        invoke: async (command: string, { playlistId }: { playlistId?: string } = {}) =>
          command === 'fetch_playlist'
            ? JSON.stringify({
                id: playlistId,
                title: playlistId,
                entries: (window as any).online.map((id: string) => ({ id, title: `Song ${id}` }))
              })
            : null
      }
    });
  });
  await page.goto('/home');
  const importUrl = async (id: string) => {
    await page
      .getByPlaceholder(/playlist/i)
      .first()
      .fill(`https://www.youtube.com/playlist?list=${id}`);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('checkbox', { name: id })).toBeVisible();
  };
  await importUrl('PLfirst00000001');
  const refresh = page.getByRole('button', { name: 'Refresh' });
  await refresh.click();
  await expect(page.getByText('Already up to date.').first()).toBeVisible();

  await page.evaluate(() => (window as any).online.unshift('ccccccccccc'));
  await refresh.click();
  await expect(page.getByText('Added 1 new song: Song ccccccccccc').first()).toBeVisible();
  await expect(page.getByText(/^3 items/)).toBeVisible();

  await page.evaluate(() => ((window as any).online = ['aaaaaaaaaaa', 'ddddddddddd']));
  await importUrl('PLsecond0000001');
  await page.getByRole('checkbox', { name: 'PLfirst00000001' }).check();
  await page.getByRole('checkbox', { name: 'PLsecond0000001' }).check();
  await page.getByRole('button', { name: 'Combine 2 playlists + Shuffle' }).click();
  await expect(page.locator('.queue-item')).toHaveCount(4);
});

test('a playlist saved without its link asks for it once', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: () => 0,
        invoke: async (command: string) =>
          command === 'fetch_playlist'
            ? JSON.stringify({ entries: [{ id: 'nnnnnnnnnnn', title: 'New song' }] })
            : null
      }
    });
  });
  await page.goto('/home');
  await page.locator('input[type="file"][accept*=".json"]').setInputFiles({
    name: 'old.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ entries: [{ id: 'ooooooooooo', title: 'Old song' }] }))
  });
  const refresh = page.getByRole('button', { name: 'Refresh', exact: true });
  await refresh.click();
  await page
    .getByPlaceholder('YouTube playlist URL', { exact: true })
    .fill('https://www.youtube.com/playlist?list=PLold00000001');
  await page.getByRole('button', { name: 'Link + Refresh' }).click();
  await expect(page.getByText('Added 1 new song: New song').first()).toBeVisible();
  await refresh.click();
  await expect(page.getByText('Already up to date.').first()).toBeVisible();
});
