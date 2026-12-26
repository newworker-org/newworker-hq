// The door of the test copy: only a visit that Cloudflare Access signed for this very application goes on.

import { describe, expect, it, vi } from "vitest";
import { AUD, accessKeyPair, TEAM } from "../../services/access/test/support/platform.js";

const pair = await accessKeyPair();
vi.mock("../../services/access/src/platform/access-keys.js", () => ({
  remoteAccessKeys: () => pair.keys,
}));
const { default: host } = await import("./host.js");

describe("the door", () => {
  const went: [string, string, string][] = [];
  const space = (where: string) => ({
    jurisdiction: (w: string) => space(w),
    idFromName: (name: string) => name,
    get: (id: unknown) => ({
      fetch: async (request: Request) => {
        went.push([where, String(id), request.url]);
        return new Response("in");
      },
    }),
  });
  const env = {
    ...{ COPY: space("anywhere"), HQ_ENV: "production" },
    ...{ CF_ACCESS_TEAM_DOMAIN: TEAM, CF_ACCESS_AUD: AUD },
  };
  const visit = (token?: string) =>
    host.fetch(
      new Request("https://hq-test.ornek.workers.dev/x", {
        headers: token ? { "cf-access-jwt-assertion": token } : {},
      }),
      env as never,
    );

  it("sends nobody on without a good token", async () => {
    expect((await visit()).status).toBe(403);
    expect((await visit("not.a.token")).status).toBe(403);
    expect((await visit(await pair.token({ audience: ["another"] }))).status).toBe(403);
    expect(went).toEqual([]);
  });

  it("sends a signed-in visit to the one object, in the EU", async () => {
    expect(await (await visit(await pair.token())).text()).toBe("in");
    expect(went).toEqual([["eu", "main", "https://hq-test.ornek.workers.dev/x"]]);
  });

  it("does not exist at all while our own side is closed, whatever a visitor shows", async () => {
    const { CF_ACCESS_AUD: _, ...closed } = env;
    const good = await pair.token();
    const answer = await host.fetch(
      new Request("https://hq-test.ornek.workers.dev/api/me", {
        headers: { "cf-access-jwt-assertion": good },
      }),
      { ...closed, HQ_ADDRESS: "https://app.ornek.example", HQ_OUR_SIDE: "closed" } as never,
    );
    expect(answer.status).toBe(404);
    expect(went).toHaveLength(1);
  });
});
