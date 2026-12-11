// "Bu mu?" on Node (task R3.1): a site's host is looked up first, and a private, loopback or link-local address is
// refused before anything is sent. A typed news site is never read as the company's own.

import { describe, expect, it, vi } from "vitest";
import { guardedFetch, publicAddress } from "../src/identity/guard-node.js";

describe("the Node guard", () => {
  it("knows a public address from a private one", () => {
    for (const a of ["93.184.216.34", "2606:4700::1111", "::ffff:93.184.216.34"])
      expect(publicAddress(a)).toBe(true);
    for (const a of [
      "127.0.0.1",
      "10.1.2.3",
      "172.20.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "fe80::1",
      "fd00::1",
      "::ffff:127.0.0.1",
      "::ffff:10.0.0.1",
      "nonsense",
    ])
      expect(publicAddress(a), a).toBe(false);
  });

  it("sends nothing to a name that points at a private address", async () => {
    const send = vi.fn(async () => new Response("ok"));
    const find = async (host: string) =>
      host === "ornek-metadata.nip.io"
        ? [{ address: "169.254.169.254" }]
        : [{ address: "93.184.216.34" }];
    const guarded = guardedFetch(send as unknown as typeof fetch, find);
    await expect(guarded("https://ornek-metadata.nip.io/")).rejects.toThrow(/not a public address/);
    await expect(guarded("http://127.0.0.1:8080/")).rejects.toThrow(/not a public address/);
    expect(send).not.toHaveBeenCalled();
    const ok = await guarded("https://ornek-yapi.com.tr/");
    expect(await ok.text()).toBe("ok");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("refuses a name with any one private address among public ones", async () => {
    const send = vi.fn(async () => new Response("ok"));
    const guarded = guardedFetch(send as unknown as typeof fetch, async () => [
      { address: "93.184.216.34" },
      { address: "10.0.0.5" },
    ]);
    await expect(guarded("https://ornek.com.tr/")).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
});
