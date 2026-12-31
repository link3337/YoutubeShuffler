import { describe, expect, it } from 'vitest';
import {
  extractChatMessageFromIrcLine,
  normalizeTwitchChannelInput,
  parseTwitchAuthCallbackPayload
} from '../twitch';

describe('twitch utils', () => {
  it('parseTwitchAuthCallbackPayload accepts URLs and raw query', () => {
    const urlPayload = parseTwitchAuthCallbackPayload(
      'https://example.com/callback?code=abc123&state=xyz'
    );
    const rawPayload = parseTwitchAuthCallbackPayload('code=abc123&state=xyz');

    expect(urlPayload).toEqual({
      code: 'abc123',
      state: 'xyz',
      error: undefined,
      errorDescription: undefined
    });
    expect(rawPayload.code).toBe('abc123');
    expect(rawPayload.state).toBe('xyz');
  });

  it('extractChatMessageFromIrcLine parses PRIVMSG lines', () => {
    const line =
      '@badge-info=;badges=broadcaster/1,subscriber/12;display-name=Streamer;room-id=42;user-id=42 :streamer!streamer@streamer.tmi.twitch.tv PRIVMSG #channel :Hello there';

    expect(extractChatMessageFromIrcLine(line)).toEqual({
      username: 'Streamer',
      userId: '42',
      channelId: '42',
      role: 'broadcaster',
      text: 'Hello there'
    });
  });

  it.each([
    ['', 'everyone'],
    ['badges=founder/0', 'subscriber'],
    ['badges=vip/1,subscriber/3', 'vip'],
    ['badges=moderator/1', 'moderator'],
    ['badges=;mod=1', 'moderator']
  ])('reads the role from "%s"', (tags, role) => {
    const line = `@display-name=A;${tags} :a!a@a.tmi.twitch.tv PRIVMSG #channel :hi`;
    expect(extractChatMessageFromIrcLine(line)?.role).toBe(role);
  });

  it('normalizeTwitchChannelInput accepts channel URLs', () => {
    expect(normalizeTwitchChannelInput('https://www.twitch.tv/MyChannel')).toBe('mychannel');
    expect(normalizeTwitchChannelInput('https://twitch.tv/AnotherOne/')).toBe('anotherone');
    expect(normalizeTwitchChannelInput('www.twitch.tv/SomeUser?x=1')).toBe('someuser');
    expect(normalizeTwitchChannelInput('justAChannel')).toBe('justachannel');
  });

  it('normalizeTwitchChannelInput rejects invalid channel formats', () => {
    expect(normalizeTwitchChannelInput('https://youtube.com/someone')).toBe('');
    expect(normalizeTwitchChannelInput('https://www.twitch.tv/')).toBe('');
    expect(normalizeTwitchChannelInput('not a channel')).toBe('');
    expect(normalizeTwitchChannelInput('name/with/slash')).toBe('');
  });
});
