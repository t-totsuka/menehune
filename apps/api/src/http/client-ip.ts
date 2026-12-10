// The sender of a request (design.md "ClientIp", 11.1): the direct peer, unless the peer is a
// trusted proxy (TRUSTED_PROXIES, e.g. the web container's network); then the rightmost address of
// X-Forwarded-For that is not a trusted proxy. A sender cannot escape its count by sending its own
// X-Forwarded-For, because the header is read only from trusted peers.
import { BlockList, isIP } from 'node:net';
import type { MiddlewareHandler } from 'hono';

export interface TrustedProxies {
  has(address: string): boolean;
}

/** "::ffff:172.18.0.3" (an IPv4 peer on a dual-stack socket) -> "172.18.0.3". */
const normalize = (address: string): string => {
  const trimmed = address.trim();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(trimmed);
  return mapped?.[1] ?? trimmed;
};

/** Reads a comma-separated list of IPs and CIDRs (IPv4 or IPv6). Throws on an invalid entry. */
export function parseTrustedProxies(value: string): TrustedProxies {
  const list = new BlockList();
  for (const raw of value.split(',').map((s) => s.trim()).filter(Boolean)) {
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
    if (isIP(hop) === 0) return direct; // a broken chain cannot be trusted
    if (!trusted.has(hop)) return hop;
  }
  return direct;
}

/** What @hono/node-server passes as c.env: the Node request, whose socket has the peer address. */
export interface NodeBindings {
  incoming?: { socket?: { remoteAddress?: string | undefined } };
}

export type ClientIpEnv = { Bindings: NodeBindings; Variables: { clientIp: string } };

/** Sets c.var.clientIp for the middleware and routes after it. */
export function clientIpMiddleware(trusted: TrustedProxies): MiddlewareHandler<ClientIpEnv> {
  return async (c, next) => {
    // c.env is undefined in app.request() without bindings (tests).
    const peer = (c.env as NodeBindings | undefined)?.incoming?.socket?.remoteAddress;
    c.set('clientIp', resolveClientIp(peer, c.req.header('X-Forwarded-For'), trusted));
    await next();
  };
}
