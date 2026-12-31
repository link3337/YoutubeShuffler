import { expect, it } from 'vitest';
import { pickArtist } from '../artist';

it.each([
  ['Odo', 'Ado', 'Ado'],
  ['アイドル', 'YOASOBI - Topic', 'YOASOBI'],
  ['Intro - Remastered', 'Some Band - Topic', 'Some Band'],
  ['【Ado】踊', 'Ado', ''],
  ['Rick Astley - Never Gonna Give You Up', 'Rick Astley', ''],
  ['Artist - Song', 'Some Label', ''],
  ['Song', '', '']
])('for "%s" by "%s" shows "%s"', (title, channel, artist) => {
  expect(pickArtist(title, channel)).toBe(artist);
});
