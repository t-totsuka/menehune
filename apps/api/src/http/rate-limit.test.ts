import { describe, expect, it } from 'vitest';
import { parseRateLimitRule } from './rate-limit';

describe('parseRateLimitRule', () => {
  it('reads "requests/seconds"', () => {
    expect(parseRateLimitRule('300/60')).toEqual({ limit: 300, windowSeconds: 60 });
    expect(parseRateLimitRule(' 2 / 1 ')).toEqual({ limit: 2, windowSeconds: 1 });
  });

  it('rejects other forms', () => {
    for (const value of ['300', '300/', '/60', '0/60', '300/0', '-1/60', '1.5/60', 'a/b', '300/60/1']) {
      expect(() => parseRateLimitRule(value), value).toThrow();
    }
  });
});
