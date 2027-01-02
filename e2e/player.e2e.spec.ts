import { expect, test, type Page } from '@playwright/test';

const song = (videoId: string) => ({ videoId, title: `Song ${videoId}` });
const request = (videoId: string) => ({ videoId, title: `[Request by Viewer] ${videoId}` });
const A = song('aaaaaaaaaaa');
const B = song('bbbbbbbbbbb');
const C = song('ccccccccccc');
const R = request('rrrrrrrrrrr');

declare global {
  interface Window {
    player: {
      loaded: string[];
      playing: boolean;
      started: () => void;
      ended: () => void;
      error: () => void;
    };
  }
}

/** Opens the app with a saved session, which starts playing at `currentIndex`. */
async function openWith(page: Page, queue: object[], currentIndex: number) {
  await page.addInitScript(
    (session) => {
      if (!localStorage.getItem('ytpl_last')) {
        localStorage.setItem('ytpl_last', JSON.stringify(session));
      }
      class MockPlayer {
        constructor(_element: unknown, options: any) {
          const state = (data: number) => {
            window.player.playing = data === 1;
            options.events.onStateChange({ data });
          };
          window.player = {
            loaded: [],
            playing: false,
            started: () => state(1),
            ended: () => state(0),
            error: () => options.events.onError()
          };
          setTimeout(() => options.events.onReady({ target: this }), 0);
        }
        loadVideoById({ videoId }: { videoId: string }) {
          window.player.loaded.push(videoId[0]);
          window.player.playing = true;
        }
        playVideo() {
          window.player.playing = true;
        }
        pauseVideo() {
          window.player.playing = false;
        }
        stopVideo() {
          window.player.playing = false;
        }
        getDuration() {
          return 200;
        }
        getPlayerState() {
          return window.player.playing ? 1 : 2;
        }
      }
      Object.assign(window, {
        YT: { Player: MockPlayer, PlayerState: { ENDED: 0, PLAYING: 1, PAUSED: 2 } }
      });
    },
    { queue, currentIndex }
  );
  await page.goto('/home');
  await expect.poll(() => loaded(page)).toHaveLength(1);
}

const loaded = (page: Page) => page.evaluate(() => window.player.loaded.join(''));
const session = (page: Page) =>
  page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('ytpl_last') || 'null');
    return (
      saved && [
        saved.queue.map((item: { videoId: string }) => item.videoId[0]).join(''),
        saved.currentIndex
      ]
    );
  });
const press = (page: Page, key: string) =>
  page.evaluate((code) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code }));
  }, key);

test('next and previous wrap around and the position is saved', async ({ page }) => {
  await openWith(page, [A, B, C], 1);
  await press(page, 'MediaTrackNext');
  await press(page, 'MediaTrackNext');
  await press(page, 'MediaTrackPrevious');
  expect(await loaded(page)).toBe('bcac');
  expect(await session(page)).toEqual(['abc', 2]);
});

test('continues when a song ends and skips songs that fail', async ({ page }) => {
  await openWith(page, [A, B, C], 0);
  await page.evaluate(() => window.player.ended());
  await page.evaluate(() => window.player.error());
  await page.evaluate(() => window.player.ended());
  await page.evaluate(() => window.player.ended());
  expect(await loaded(page)).toBe('abcac');
});

test('loop repeats the current song', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ytpl_loop_current_song', 'true'));
  await openWith(page, [A, B], 0);
  await page.evaluate(() => window.player.ended());
  expect(await loaded(page)).toBe('aa');
});

test('space bar pauses and resumes', async ({ page }) => {
  await openWith(page, [A, B], 0);
  await press(page, 'Space');
  expect(await page.evaluate(() => window.player.playing)).toBe(false);
  await press(page, 'Space');
  expect(await page.evaluate(() => window.player.playing)).toBe(true);
});

test('removing songs keeps playing the right one', async ({ page }) => {
  await openWith(page, [A, B, C], 1);
  const remove = async (item: { title: string }) => {
    await page.getByRole('button', { name: new RegExp(item.title) }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Remove from queue' }).click();
  };

  await remove(A);
  await expect.poll(() => session(page)).toEqual(['bc', 0]);
  expect(await loaded(page)).toBe('b');

  await remove(B);
  await expect.poll(() => session(page)).toEqual(['c', 0]);
  expect(await loaded(page)).toBe('bc');

  await remove(C);
  await expect.poll(() => session(page)).toBeNull();
  await expect(page.getByText('Queue is empty.').first()).toBeVisible();
  expect(await page.evaluate(() => window.player.playing)).toBe(false);
});

test('requests show who asked for them', async ({ page }) => {
  await openWith(page, [R, A], 0);
  await expect(page.locator('.queue-item').first()).toHaveText(
    /1\.\s*rrrrrrrrrrr\s*Requested by Viewer/
  );
  await expect(page.locator('.now-playing-card')).toContainText('Requested by Viewer');
  await expect(page.getByText('[Request by')).toHaveCount(0);
  // Playing without an output file for OBS is not an error.
  await expect(page.getByText(/output file/)).toHaveCount(0);
});

test('desktop export reports where the file was saved', async ({ page }) => {
  await page.addInitScript(() => {
    let saves = 0;
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: () => 0,
        invoke: async (command: string, args: { fileName: string; contents: string }) => {
          if (command !== 'save_export') {
            return 0;
          }
          saves += 1;
          (window as any).savedExport = args;
          return saves === 1 ? null : 'C:\\Music\\queue.json';
        }
      }
    });
  });
  await openWith(page, [A, R], 0);
  const exportQueue = page.getByRole('button', { name: 'Export queue JSON' });

  // Cancelled in the save dialog.
  await exportQueue.click();
  await expect.poll(() => page.evaluate(() => (window as any).savedExport?.fileName)).toBeTruthy();
  await expect(page.getByText(/^Exported/)).toHaveCount(0);

  await exportQueue.click();
  await expect(page.getByText('Exported to C:\\Music\\queue.json').first()).toBeVisible();
  const contents = await page.evaluate(() => JSON.parse((window as any).savedExport.contents));
  expect(contents).toMatchObject({ kind: 'ytpl-queue', items: [A, R] });
});

test('songs can be reordered while the current one keeps playing', async ({ page }) => {
  // Scrolling during a drag would cancel it, so the whole queue has to fit.
  await page.setViewportSize({ width: 1280, height: 1400 });
  await openWith(page, [A, B, C, R], 1);
  const row = (item: { videoId: string }) => page.locator(`.queue-item[title="${item.videoId}"]`);

  await row(A).dragTo(row(R), { targetPosition: { x: 20, y: 2 } });
  await expect.poll(() => session(page)).toEqual(['bcar', 0]);

  await row(R).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Play next' }).click();
  await expect.poll(() => session(page)).toEqual(['brca', 0]);
  expect(await loaded(page)).toBe('b');
});

test('removed songs can be put back while the queue keeps playing', async ({ page }) => {
  await openWith(page, [A, B, R, C], 0);
  await page.locator('.queue-item', { hasText: R.videoId }).getByRole('button').click();
  await expect.poll(() => session(page)).toEqual(['abc', 0]);
  await press(page, 'MediaTrackNext');

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => session(page)).toEqual(['abrc', 1]);
  expect(await loaded(page)).toBe('ab');
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

test('a cleared queue can be brought back', async ({ page }) => {
  await openWith(page, [A, B, C], 1);
  await page.getByRole('button', { name: 'Open Manual Input' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Clear' }).click();
  await expect(page.locator('.queue-item')).toHaveCount(0);
  expect(await page.evaluate(() => window.player.playing)).toBe(false);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => session(page)).toEqual(['abc', 1]);
  expect(await loaded(page)).toBe('bb');
  expect(await page.evaluate(() => window.player.playing)).toBe(true);
});

test('the text file for OBS is blank once the queue is empty', async ({ page }) => {
  await page.addInitScript(() => {
    const titles: string[] = [];
    localStorage.setItem('ytpl_now_playing_template', 'Now: <title>');
    Object.assign(window, {
      titles,
      __TAURI_INTERNALS__: {
        transformCallback: () => 0,
        invoke: async (command: string, { title }: { title?: string } = {}) => {
          if (command === 'write_now_playing') titles.push(title ?? 'missing');
          return 0;
        }
      }
    });
  });
  await openWith(page, [R], 0);
  const lastTitle = () => page.evaluate(() => (window as any).titles.at(-1));
  await expect.poll(lastTitle).toContain('Now: ');

  await page.locator('.queue-item').getByRole('button', { name: 'Remove' }).click();
  await expect.poll(lastTitle).toBe('');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(lastTitle).toContain('Now: ');
});

test('the tempo of a song is remembered and can be corrected', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ytpl_overlay_options', JSON.stringify({ gif: true, gifVersion: 1 }));
    const followed: unknown[] = [];
    const speeds: number[] = [];
    const handlers: Record<string, (event: unknown) => void> = {};
    const callbacks: Array<(event: unknown) => void> = [];
    Object.assign(window, {
      followed,
      speeds,
      sendTempo: (payload: unknown) => handlers['song-tempo']({ payload }),
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
      __TAURI_INTERNALS__: {
        transformCallback: (callback: (event: unknown) => void) => callbacks.push(callback) - 1,
        invoke: async (command: string, args: any) => {
          if (command === 'plugin:event|listen') handlers[args.event] = callbacks[args.handler];
          if (command === 'follow_sound') followed.push(args.song);
          if (command === 'update_overlay' && args.song) speeds.push(args.song.gifSpeed);
          if (command === 'load_overlay_gif') return new ArrayBuffer(0);
          return 0;
        }
      }
    });
  });
  await openWith(page, [R], 0);
  await page.evaluate(() => window.player.started());
  const last = (name: string) => page.evaluate((key) => (window as any)[key].at(-1), name);
  await expect.poll(() => last('followed')).toEqual({ videoId: R.videoId, findTempo: true });
  await expect.poll(() => last('speeds')).toBe(1);

  await page.evaluate((videoId) => (window as any).sendTempo({ videoId, bpm: 90 }), R.videoId);
  await expect.poll(() => last('speeds')).toBe(0.75);
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByText('dances to 90 BPM')).toBeVisible();
  await page.getByRole('button', { name: 'Double the tempo' }).click();
  await expect.poll(() => last('speeds')).toBe(1.5);
  await expect(page.getByRole('button', { name: 'Double the tempo' })).toBeDisabled();
  expect(await page.evaluate(() => localStorage.getItem('ytpl_song_tempos'))).toBe(
    JSON.stringify({ [R.videoId]: 180 })
  );
});
