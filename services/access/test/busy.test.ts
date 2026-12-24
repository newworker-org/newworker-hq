import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { busyServer } from "../src/platform/busy.js";

let server: ReturnType<typeof busyServer> | undefined;
afterEach(() => server?.close());

async function ask(due: () => Promise<{ loop: boolean }>) {
  const log: string[] = [];
  server = busyServer(0, due, (l) => log.push(l));
  await new Promise((done) => server?.once("listening", done));
  const { port } = server.address() as AddressInfo;
  return { res: await fetch(`http://127.0.0.1:${port}/`), log };
}

describe("the port that says whether a job runs", () => {
  it.each([true, false])("%s", async (loop) => {
    const { res } = await ask(async () => ({ loop }));
    expect(await res.json()).toEqual({ busy: loop });
  });

  it("gives no answer when the database gives none, and logs no address", async () => {
    const { res, log } = await ask(async () => {
      throw new Error("connect ECONNREFUSED db.example.com");
    });
    expect(res.status).toBe(503);
    expect(log.join()).not.toContain("example.com");
  });
});
