import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';

const BLACKLISTED_ID = 'dQw4w9WgXcQ';
const SECOND_ID = 'kJQP7kiw5Fk';
const THIRD_ID = 'aiyznGQ1234';

const chat = (user: string, text: string) =>
  `@display-name=${user} :${user}!${user}@${user}.tmi.twitch.tv PRIVMSG #tester :${text}\r\n`;

const queuedIds = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('ytpl_last') || '{"queue":[]}');
    return saved.queue.map((item: { videoId: string }) => item.videoId);
  });

test.beforeEach(async ({ page }) => {
  // Title lookups fall back to the video ID.
  await page.route(
    (url) => url.hostname !== '127.0.0.1',
    (route) => route.abort()
  );
  await page.addInitScript(() => {
    class MockPlayer {
      loadVideoById() {}

      constructor(_element: HTMLElement, options: { events?: { onReady?: () => void } }) {
        setTimeout(() => options.events?.onReady?.(), 0);
      }
    }
    (window as unknown as { YT: unknown }).YT = { Player: MockPlayer, PlayerState: { ENDED: 0 } };
  });
});

async function connect(page: Page, onLogin: (socket: WebSocketRoute) => void) {
  const sockets: WebSocketRoute[] = [];
  await page.routeWebSocket('wss://irc-ws.chat.twitch.tv/**', (socket) => {
    sockets.push(socket);
    socket.onMessage((message) => {
      if (String(message).startsWith('NICK')) {
        onLogin(socket);
      }
    });
  });
  await page.goto('/settings');
  await page.getByRole('textbox', { name: 'Channel' }).fill('tester');
  await page.getByRole('button', { name: 'Connect chat' }).click();
  return sockets;
}

const welcome = (socket: WebSocketRoute) =>
  socket.send(':tmi.twitch.tv 001 tester :Welcome, GLHF!\r\n');

test('reconnects after the chat connection drops and accepts requests again', async ({ page }) => {
  const sockets = await connect(page, welcome);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();

  await sockets[0].close();
  await expect(page.getByText('Reconnecting', { exact: true })).toBeVisible();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  expect(sockets).toHaveLength(2);

  sockets[1].send(chat('viewer', `!sr ${SECOND_ID}`));
  await expect.poll(() => queuedIds(page)).toEqual([SECOND_ID]);
});

test('disconnect cancels a pending reconnect', async ({ page }) => {
  const sockets = await connect(page, welcome);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();

  await sockets[0].close();
  await expect(page.getByText('Reconnecting', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await page.waitForTimeout(1500);

  await expect(page.getByText('Disconnected', { exact: true })).toBeVisible();
  expect(sockets).toHaveLength(1);
});

test('does not retry a login that Twitch rejects', async ({ page }) => {
  const sockets = await connect(page, (socket) => {
    socket.send(':tmi.twitch.tv NOTICE * :Login authentication failed\r\n');
    void socket.close();
  });
  await expect.poll(() => sockets.length).toBe(1);
  await page.waitForTimeout(1500);

  await expect(page.getByText('Disconnected', { exact: true })).toBeVisible();
  expect(sockets).toHaveLength(1);
});

test('request settings apply while connected', async ({ page }) => {
  const sockets = await connect(page, welcome);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();

  await page.getByRole('textbox', { name: /Shadowbanned users/ }).fill('BadUser');
  await page.getByRole('textbox', { name: /Blacklisted songs/ }).fill(BLACKLISTED_ID);
  await page.getByRole('textbox', { name: 'Max requests per user' }).fill('1');

  sockets[0].send(chat('baduser', `!sr ${SECOND_ID}`));
  sockets[0].send(chat('viewer', `!sr ${BLACKLISTED_ID}`));
  // The first song starts playing at once, so only the second counts as pending.
  sockets[0].send(chat('viewer', `!sr ${THIRD_ID}`));
  sockets[0].send(chat('viewer', '!sr pending0001'));
  sockets[0].send(chat('viewer', '!sr overlimit01'));
  sockets[0].send(chat('other', '!sr lastsong001'));

  await expect.poll(() => queuedIds(page)).toEqual([THIRD_ID, 'pending0001', 'lastsong001']);
});

test('manually added songs survive a restart', async ({ page }) => {
  await page.goto('/home');
  await page.getByRole('button', { name: 'Open Manual Input' }).click();
  const dialog = page.getByRole('dialog', { name: 'Manual Input' });
  await dialog.locator('textarea').first().fill(SECOND_ID);
  await dialog.getByRole('button', { name: 'Load + Shuffle' }).click();
  await expect.poll(() => queuedIds(page)).toEqual([SECOND_ID]);

  await dialog.locator('textarea').first().fill(THIRD_ID);
  await dialog.getByRole('button', { name: 'Add to queue' }).click();
  await expect.poll(() => queuedIds(page)).toEqual([SECOND_ID, THIRD_ID]);

  await page.reload();
  await expect(page.getByRole('button', { name: /^2\./ })).toContainText(THIRD_ID);
});
