// 3.2：直接の接続元が信頼する転送元のときだけ、X-Forwarded-For から送り手を決める
import { describe, expect, it } from 'vitest';
import { parseTrustedProxies, resolveClientIp } from './client-ip';

const trusted = parseTrustedProxies('172.16.0.0/12, 10.0.0.5, fd00::/8');

describe('parseTrustedProxies', () => {
  it('accepts IPv4 and IPv6 addresses and CIDRs', () => {
    expect(trusted.has('172.20.1.2')).toBe(true);
    expect(trusted.has('10.0.0.5')).toBe(true);
    expect(trusted.has('10.0.0.6')).toBe(false);
    expect(trusted.has('fd12::1')).toBe(true);
    expect(trusted.has('::ffff:172.18.0.3')).toBe(true);
    expect(trusted.has('not-an-ip')).toBe(false);
  });

  it('treats an empty list as no trusted proxy', () => {
    expect(parseTrustedProxies('').has('172.20.1.2')).toBe(false);
  });

  it('"none" はどの転送元も信頼しない（空の値は環境変数がないものとして扱われるため）', () => {
    expect(parseTrustedProxies('none').has('172.20.1.2')).toBe(false);
    expect(parseTrustedProxies(' NONE ').has('10.0.0.5')).toBe(false);
    expect(() => parseTrustedProxies('none, 10.0.0.5')).toThrow();
  });

  it('rejects an invalid entry', () => {
    expect(() => parseTrustedProxies('172.16.0.0/12, nope')).toThrow(/nope/);
    expect(() => parseTrustedProxies('10.0.0.0/33')).toThrow(/10\.0\.0\.0\/33/);
  });
});

describe('resolveClientIp', () => {
  it('ignores X-Forwarded-For from a peer that is not trusted', () => {
    expect(resolveClientIp('203.0.113.9', '198.51.100.1', trusted)).toBe('203.0.113.9');
  });

  it('takes the rightmost untrusted address behind a trusted peer', () => {
    expect(resolveClientIp('172.18.0.3', '198.51.100.1', trusted)).toBe('198.51.100.1');
    expect(resolveClientIp('172.18.0.3', '1.1.1.1, 198.51.100.1, 10.0.0.5', trusted)).toBe('198.51.100.1');
    expect(resolveClientIp('::ffff:172.18.0.3', '2001:db8::7', trusted)).toBe('2001:db8::7');
  });

  it('falls back to the peer when the header is missing, all trusted, or broken', () => {
    expect(resolveClientIp('172.18.0.3', undefined, trusted)).toBe('172.18.0.3');
    expect(resolveClientIp('172.18.0.3', '10.0.0.5, 172.18.0.9', trusted)).toBe('172.18.0.3');
    expect(resolveClientIp('172.18.0.3', '198.51.100.1, garbage', trusted)).toBe('172.18.0.3');
  });

  it('転送元がポートや角括弧を付けたアドレスも読む（ロードバランサの書き方）', () => {
    expect(resolveClientIp('172.18.0.3', '203.0.113.7:51234', trusted)).toBe('203.0.113.7');
    expect(resolveClientIp('172.18.0.3', '[2001:db8::1]:443', trusted)).toBe('2001:db8::1');
    expect(resolveClientIp('172.18.0.3', '[2001:db8::1]', trusted)).toBe('2001:db8::1');
    expect(resolveClientIp('172.18.0.3', '203.0.113.7, 10.0.0.5:8080', trusted)).toBe('203.0.113.7');
  });

  it('returns "unknown" when the peer address is not available', () => {
    expect(resolveClientIp(undefined, '198.51.100.1', trusted)).toBe('unknown');
  });
});
