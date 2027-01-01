import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';

type Badge = '' | 'subscriber/1' | 'moderator/1' | 'broadcaster/1';

/** Opens the app with three songs and a connected chat. */
async function start(page: Page, options: { settings?: object; desktop?: boolean } = {}) {
  let socket: WebSocketRoute | undefined;
  const replies: string[] = [];
  await page.route(
    (url) => url.hostname !== '127.0.0.1' && url.hostname !== 'localhost',
    (route) => route.abort()
  );
  await page.routeWebSocket('wss://irc-ws.chat.twitch.tv/**', (route) => {
    socket = route;
    route.onMessage((message) => {
      const text = String(message);
      if (text.startsWith('NICK')) {
        route.send(':tmi.twitch.tv 001 tester :Welcome, GLHF!\r\n');
      }
      if (text.startsWith('PRIVMSG')) {
        replies.push(text.slice(text.indexOf(':') + 1));
      }
    });
  });
  await page.addInitScript(({ settings, desktop }) => {
    const queue = ['aaaa1111', 'bbbb2222', 'cccc3333'].map((videoId) => ({
      videoId,
      title: `Song ${videoId[0]}`
    }));
    localStorage.setItem('ytpl_last', JSON.stringify({ queue, currentIndex: 0 }));
    localStorage.setItem(
      'ytpl_twitch_store',
      JSON.stringify({
        state: { twitchChannel: 'tester', twitchOauthToken: 'secret', ...settings },
        version: 0
      })
    );
    class MockPlayer {
      loadVideoById() {}
      constructor(_element: unknown, { events }: any) {
        setTimeout(() => events.onReady(), 0);
      }
    }
    Object.assign(window, { YT: { Player: MockPlayer, PlayerState: { ENDED: 0 } } });

    if (desktop) {
      const catalogue: Record<string, object> = {
        'short song': { id: 'short000001', title: 'Short', artists: ['Band'], duration: 100 },
        long0000001: { id: 'long0000001', title: 'Loop', channel: 'X', duration: 36000 },
        live0000001: { id: 'live0000001', title: 'Radio', channel: 'X' }
      };
      Object.assign(window, {
        __TAURI_INTERNALS__: {
          transformCallback: () => 0,
          invoke: async (command: string, args: any) => {
            if (command === 'load_twitch_token') return 'secret';
            if (command === 'search_song') return catalogue[args.query] ?? null;
            if (command === 'look_up_video') return catalogue[args.videoId] ?? null;
            return null;
          }
        }
      });
    }
  }, options);

  await page.goto('/settings');
  await page.getByRole('button', { name: 'Connect chat' }).click();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();

  const say = (user: string, text: string, badge: Badge = '') =>
    socket?.send(
      `@badges=${badge};display-name=${user};room-id=1;user-id=${user} :${user}!${user}@${user}.tmi.twitch.tv PRIVMSG #tester :${text}\r\n`
    );
  /** The position of the current song, then the first letters of the queue. */
  const state = () =>
    page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('ytpl_last') || '{}');
      const ids = saved.queue.map((item: { videoId: string }) => item.videoId[0]).join('');
      return `${saved.currentIndex}:${ids}`;
    });
  const lastReply = () => replies.at(-1);
  return { say, state, replies, lastReply };
}

test('only moderators can skip by default', async ({ page }) => {
  const { say, state, replies } = await start(page);
  say('viewer', '!skip');
  say('sub', '!skip', 'subscriber/1');
  say('mod', '!skip', 'moderator/1');
  await expect.poll(state).toBe('1:abc');
  say('owner', '!skip', 'broadcaster/1');
  await expect.poll(state).toBe('2:abc');
  expect(replies).toEqual([]);
});

test('permissions changed in the settings apply at once', async ({ page }) => {
  const { say, state, lastReply } = await start(page);
  const choose = async (command: string, option: string) => {
    await page
      .getByRole('combobox', { name: command })
      .or(page.getByLabel(command))
      .first()
      .click();
    await page.getByRole('option', { name: option }).click();
  };
  await choose('!sr / !songrequest', 'Subscribers and up');
  await choose('!skip', 'Everyone');

  say('viewer', '!sr https://youtu.be/xxxx9999');
  await expect.poll(lastReply).toContain('not allowed to request');
  say('sub', '!sr https://youtu.be/ssss9999', 'subscriber/1');
  await expect.poll(state).toBe('0:asbc');
  say('viewer', '!skip');
  await expect.poll(state).toBe('1:asbc');
});

test('viewers see what is next and can take back their request', async ({ page }) => {
  const { say, state, lastReply } = await start(page);
  say('viewer', '!sr https://youtu.be/xxxx9999');
  say('other', '!sr https://youtu.be/oooo9999');
  await expect.poll(state).toBe('0:axobc');
  say('viewer', '!queue');
  await expect.poll(lastReply).toContain('Up next: 1. xxxx9999 (viewer) | 2. oooo9999 (other)');
  say('viewer', '!wrongsong');
  await expect.poll(state).toBe('0:aobc');
  say('viewer', '!wrongsong');
  await expect.poll(lastReply).toContain('no request waiting');
  expect(await state()).toBe('0:aobc');
});

test('viewers can ask for the last song and for their own request', async ({ page }) => {
  const { say, state, lastReply } = await start(page);
  say('viewer', '!lastsong');
  await expect.poll(lastReply).toContain('No song was played before');
  say('other', '!sr https://youtu.be/oooo9999');
  say('viewer', '!sr https://youtu.be/xxxx9999');
  await expect.poll(state).toBe('0:aoxbc');
  say('viewer', '!when');
  await expect.poll(lastReply).toContain('xxxx9999 plays after 1 more song.');
  say('mod', '!skip', 'moderator/1');
  await expect.poll(state).toBe('1:aoxbc');
  say('viewer', '!lastsong');
  await expect.poll(lastReply).toContain('Last song: Song a https://youtu.be/aaaa1111');
  say('other', '!when');
  await expect.poll(lastReply).toContain('no request waiting');
});

test('the queue is shuffled again at the end when turned on', async ({ page }) => {
  const { say, state } = await start(page);
  await page.getByRole('link', { name: 'Home' }).click();
  const toggle = page.getByRole('button', { name: 'Shuffle at end' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  // Always picks the first element, which turns abc into bca.
  await page.evaluate(() => (Math.random = () => 0));
  for (const expected of ['1:abc', '2:abc', '0:bca']) {
    say('mod', '!skip', 'moderator/1');
    await expect.poll(state).toBe(expected);
  }
});

test('enough votes skip the song, one per viewer', async ({ page }) => {
  const { say, state, replies } = await start(page, {
    settings: { votesToSkip: 2, commandPermissions: { voteSkip: 'everyone' } }
  });
  say('one', '!voteskip');
  say('one', '!voteskip');
  await expect.poll(() => replies.length).toBe(1);
  expect(await state()).toBe('0:abc');
  say('two', '!voteskip');
  await expect.poll(state).toBe('1:abc');
});

test('followers are checked with Twitch', async ({ page }) => {
  const { say, state } = await start(page, {
    settings: { commandPermissions: { skip: 'follower' } }
  });
  let scopes: string[] = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route('https://id.twitch.tv/oauth2/validate', (route) =>
    route.fulfill({ json: { client_id: 'c', scopes }, headers: cors })
  );
  await page.route('https://api.twitch.tv/helix/channels/followers?*', (route) => {
    const follows = new URL(route.request().url()).searchParams.get('user_id') === 'fan';
    return route.fulfill({ json: { data: follows ? [{}] : [] }, headers: cors });
  });

  const problem = () =>
    page.evaluate(() => document.body.innerText.includes('moderator:read:followers'));
  expect(await problem()).toBe(true);
  say('fan', '!skip');
  await page.waitForTimeout(500);
  expect(await state()).toBe('0:abc');

  scopes = ['moderator:read:followers'];
  say('stranger', '!skip');
  await page.waitForTimeout(500);
  expect(await state()).toBe('0:abc');
  say('fan', '!skip');
  await expect.poll(state).toBe('1:abc');
});

test('cooldown applies to viewers but not to moderators', async ({ page }) => {
  const { say, state, lastReply } = await start(page, { settings: { requestCooldownSeconds: 60 } });
  say('viewer', '!sr https://youtu.be/xxxx9999');
  await expect.poll(state).toBe('0:axbc');
  say('viewer', '!sr https://youtu.be/yyyy9999');
  await expect.poll(lastReply).toContain('another song in');
  say('mod', '!sr https://youtu.be/mmmm9999', 'moderator/1');
  say('mod', '!sr https://youtu.be/nnnn9999', 'moderator/1');
  await expect.poll(state).toBe('0:axmnbc');
});

test('desktop finds songs by name and limits their length', async ({ page }) => {
  const { say, state, lastReply } = await start(page, {
    desktop: true,
    settings: { maxRequestMinutes: 10 }
  });
  say('viewer', '!sr short song');
  await expect.poll(lastReply).toContain('added: Band - Short');
  expect(await state()).toBe('0:asbc');
  say('viewer', '!sr unknown words');
  await expect.poll(lastReply).toContain('no matching song');
  say('viewer', '!sr https://youtu.be/long0000001');
  await expect.poll(lastReply).toContain('too long (10:00:00). The limit is 10:00');
  say('viewer', '!sr https://youtu.be/live0000001');
  await expect.poll(lastReply).toContain('live streams');
  say('viewer', '!sr https://youtu.be/gone0000001');
  await expect.poll(lastReply).toContain('not available');
  expect(await state()).toBe('0:asbc');
});
