// The Node server's guard for "Bu mu?"'s site reads (task R3.1). A host name can point anywhere, so on Node each
// request's host is looked up first and refused when any of its addresses is private, loopback, link-local or
// otherwise not on the public internet, as the record service's fetcher does (fetching/guard.py). On Cloudflare the
// platform keeps a Worker off private addresses, so this file is Node only and never part of src/app.ts.

import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

const closed = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  closed.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["::", 127],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
  ["64:ff9b::", 96],
] as const)
  closed.addSubnet(net, bits, "ipv6");

/** Whether an address is one a page read may reach: public only. An IPv4 address mapped into IPv6 is read as IPv4. */
export function publicAddress(address: string): boolean {
  const mapped = /^::ffff:(\d{1,3}(\.\d{1,3}){3})$/i.exec(address);
  const v4 = mapped?.[1] ?? (isIP(address) === 4 ? address : null);
  if (v4 !== null) return !closed.check(v4, "ipv4");
  if (isIP(address) !== 6) return false;
  return !closed.check(address, "ipv6");
}

type Lookup = (host: string) => Promise<{ address: string }[]>;
const dnsLookup: Lookup = (host) => lookup(host, { all: true, verbatim: true });

/** A fetch that refuses a host whose addresses are not all public. A refused one fails as the network would. */
export function guardedFetch(send: typeof fetch = fetch, find: Lookup = dnsLookup): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const host = new URL(input instanceof Request ? input.url : String(input)).hostname.replace(
      /^\[|\]$/g,
      "",
    );
    const addresses = isIP(host) ? [{ address: host }] : await find(host);
    if (addresses.length === 0 || !addresses.every((a) => publicAddress(a.address)))
      throw new TypeError("fetch failed: not a public address");
    return send(input, init);
  }) as typeof fetch;
}
