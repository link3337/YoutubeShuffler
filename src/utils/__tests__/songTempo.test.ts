import { describe, expect, it } from 'vitest';
import { getGifSpeed, isPossibleTempo } from '../songTempo';

describe('song tempo', () => {
  it('turns the tempo into a speed within limits', () => {
    expect(getGifSpeed(undefined)).toBe(1);
    expect(getGifSpeed(120)).toBe(1);
    expect(getGifSpeed(90)).toBe(0.75);
    expect(getGifSpeed(45)).toBe(0.5);
    expect(getGifSpeed(240)).toBe(2);
  });

  it('limits how far a tempo can be corrected', () => {
    expect(isPossibleTempo(38.75)).toBe(false);
    expect(isPossibleTempo(155)).toBe(true);
    expect(isPossibleTempo(310)).toBe(false);
  });
});
