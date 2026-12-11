// 要求の送り手（design.md の「ClientIp」、11.1）。直接の接続元が信頼する転送元（TRUSTED_PROXIES。
// 例：web のコンテナのネットワーク）でなければ、接続元そのもの。信頼する転送元なら、X-Forwarded-For を
// 右から見て、信頼する転送元に入らない最初のアドレス。
// X-Forwarded-For を読むのは信頼する転送元から来た要求だけなので、API に直接送った値は効かない。ただし、
// 信頼する転送元が利用者の送った X-Forwarded-For をそのまま渡すなら、利用者はその値で送り手を偽れる。
// Next.js（web）はそのまま渡すので、本番では X-Forwarded-For を付け直す転送元を web の前に置き、
// TRUSTED_PROXIES をその範囲に絞る（docs/development.md の「利用者の IP と TRUSTED_PROXIES」）
import { BlockList, isIP } from 'node:net';
import type { MiddlewareHandler } from 'hono';

export interface TrustedProxies {
  has(address: string): boolean;
}

/**
 * アドレスを比べられる形にする。"::ffff:172.18.0.3"（IPv4 と IPv6 の両方を受けるソケットでの IPv4 の
 * 接続元）は "172.18.0.3" に、ロードバランサが付けるポートと角括弧（"203.0.113.7:51234"、
 * "[2001:db8::1]:443"）は外す
 */
const normalize = (address: string): string => {
  const trimmed = address.trim();
  const unwrapped = /^\[([^\]]+)\](?::\d+)?$/.exec(trimmed)?.[1] ?? /^(\d+\.\d+\.\d+\.\d+):\d+$/.exec(trimmed)?.[1] ?? trimmed;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(unwrapped);
  return mapped?.[1] ?? unwrapped;
};

/** どの転送元も信頼しないときの値。空の値は環境変数がないものとして扱われるので、明示する */
export const NO_TRUSTED_PROXIES = 'none';

/**
 * カンマ区切りの IP と CIDR（IPv4 か IPv6）を読む。"none" はどれも信頼しない。誤った項目があれば
 * 例外を投げる
 */
export function parseTrustedProxies(value: string): TrustedProxies {
  const list = new BlockList();
  const entries = value.trim().toLowerCase() === NO_TRUSTED_PROXIES ? [] : value.split(',').map((s) => s.trim()).filter(Boolean);
  for (const raw of entries) {
    const [address = '', prefix, ...rest] = raw.split('/');
    const family = isIP(address);
    const bits = prefix === undefined ? undefined : Number(prefix);
    const maxBits = family === 6 ? 128 : 32;
    if (family === 0 || rest.length > 0 || (bits !== undefined && !(Number.isInteger(bits) && bits >= 0 && bits <= maxBits && prefix !== ''))) {
      throw new Error(`invalid trusted proxy: ${raw}`);
    }
    const type = family === 6 ? 'ipv6' : 'ipv4';
    if (bits === undefined) list.addAddress(address, type);
    else list.addSubnet(address, bits, type);
  }
  return {
    has: (address) => {
      const ip = normalize(address);
      const family = isIP(ip);
      return family !== 0 && list.check(ip, family === 6 ? 'ipv6' : 'ipv4');
    },
  };
}

export function resolveClientIp(peer: string | undefined, forwardedFor: string | undefined, trusted: TrustedProxies): string {
  if (peer === undefined || peer === '') return 'unknown';
  const direct = normalize(peer);
  if (!trusted.has(direct) || !forwardedFor) return direct;
  const hops = forwardedFor.split(',').map(normalize);
  for (let i = hops.length - 1; i >= 0; i--) {
    const hop = hops[i] ?? '';
    if (isIP(hop) === 0) return direct; // 壊れた経路は信頼できない
    if (!trusted.has(hop)) return hop;
  }
  return direct;
}

/** @hono/node-server が c.env に渡すもの：Node の要求。そのソケットに接続元のアドレスがある */
export interface NodeBindings {
  incoming?: { socket?: { remoteAddress?: string | undefined } };
}

export type ClientIpEnv = { Bindings: NodeBindings; Variables: { clientIp: string } };

/** 後ろのミドルウェアとルートのために、c.var.clientIp を決める */
export function clientIpMiddleware(trusted: TrustedProxies): MiddlewareHandler<ClientIpEnv> {
  return async (c, next) => {
    // bindings なしの app.request()（テスト）では、c.env は undefined
    const peer = (c.env as NodeBindings | undefined)?.incoming?.socket?.remoteAddress;
    c.set('clientIp', resolveClientIp(peer, c.req.header('X-Forwarded-For'), trusted));
    await next();
  };
}
