// The deploy of the test copy (scripts/lib/test-copy.ts), against a Cloudflare that keeps what it is given, as the real one
// does. Nothing here reaches the internet. The database's half is services/access/test/db/test-copy.test.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readRunOffer } from "../../services/access/src/case-run/config.js";
import {
  asStranger,
  behindTheDoor,
  PEOPLE,
  passwords,
  scrub,
  setUpDoor,
  takeAddress,
  workerSecrets,
  workerVars,
} from "./test-copy.js";
import { readPlace } from "./test-copy-place.js";
import { plus } from "./test-copy-samples.js";

const ROOT = join(import.meta.dirname, "..", "..");
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const EMAIL = "kisi@ornek.example";
const TEAM = "ornek.cloudflareaccess.com";
type App = Record<string, unknown> & { id: string; policies: Record<string, unknown>[] };

function cloudflare(start: { subdomain?: string; apps?: App[]; workers?: string[] } = {}) {
  const state = { subdomain: start.subdomain, apps: start.apps ?? [] };
  const written: string[] = [];
  const at = `/client/v4/accounts/${ACCOUNT}`;
  const ok = (result: unknown) => Response.json({ success: true, errors: [], result });
  const no = (status: number, code: number) =>
    Response.json({ success: false, errors: [{ code, message: "gizli" }] }, { status });
  /** What Cloudflare adds to what it is given. */
  const kept = (body: Record<string, unknown>, id: string): App => ({
    ...body,
    id,
    aud: `aud-of-${id}`,
    policies: (body.policies as Record<string, unknown>[]).map((p, i) => ({
      ...{ id: `p${i}`, exclude: [], require: [], precedence: i + 1, reusable: false },
      ...p,
    })),
  });
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const what = `${method} ${url.pathname.replace(at, "")}`;
    if (method !== "GET") written.push(what);
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer cfat_ornek");
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    switch (what) {
      case "GET /client/v4/accounts":
        return ok([{ id: ACCOUNT }]);
      case "GET /workers/scripts":
        return ok((start.workers ?? []).map((id) => ({ id })));
      case "GET /workers/subdomain":
        return state.subdomain ? ok({ subdomain: state.subdomain }) : no(404, 10007);
      case "PUT /workers/subdomain":
        state.subdomain = body.subdomain;
        return ok(body);
      case "GET /access/organizations":
        return ok({ auth_domain: TEAM });
      case "GET /access/apps":
        return ok(state.apps.filter((a) => a.domain === url.searchParams.get("domain")));
      case "POST /access/apps":
        state.apps.push(kept(body, "new"));
        return ok(state.apps.at(-1));
      default: {
        const id = url.pathname.split("/").at(-1);
        const i = state.apps.findIndex((a) => a.id === id);
        if (i < 0) return no(404, 11021);
        if (method === "PUT") state.apps[i] = kept(body, String(id));
        return ok(state.apps[i]);
      }
    }
  };
  return { state, written, cf: { token: "cfat_ornek", fetch: fetcher } };
}
const rulesOf = (a: App | undefined) => a?.policies.map((p) => [p.decision, p.include]);
const RIGHT = [
  ["allow", [{ email: { email: EMAIL } }]],
  ["non_identity", [{ any_valid_service_token: {} }]],
];

describe("the app's address", () => {
  const PLACE = {
    zone: "ornek.example",
    host: "app.ornek.example",
    mailFrom: "g@app.ornek.example",
    container: true,
    ourSide: "closed",
  } as const;
  const domain = (
    has: {
      account?: string;
      holder?: string;
      records?: string[];
      mail?: boolean;
      would?: string[];
    } = {},
  ) => {
    const { cf } = cloudflare({ subdomain: "ornek-ad" });
    const sent: unknown[] = [];
    const ok = (result: unknown) => Response.json({ success: true, errors: [], result });
    const fetcher: typeof fetch = async (input, init) => {
      const { pathname } = new URL(String(input));
      if (pathname.endsWith("/subdomains/preview")) {
        const would = has.would ?? ["cf-bounce.app.ornek.example", "_dmarc.app"];
        return ok({ errors: [], records: would.map((name) => ({ name, type: "TXT" })) });
      }
      if (init?.method === "POST") {
        sent.push([pathname, JSON.parse(String(init.body))]);
        return ok({ tag: "x" });
      }
      if (pathname.endsWith("/zones"))
        return ok([{ id: "zone", account: { id: has.account ?? ACCOUNT } }]);
      if (pathname.endsWith("/workers/domains"))
        return ok(has.holder ? [{ hostname: PLACE.host, service: has.holder }] : []);
      if (pathname.endsWith("/dns_records"))
        return ok((has.records ?? []).map((name) => ({ name })));
      if (pathname.endsWith("/subdomains"))
        return ok(has.mail === undefined ? [] : [{ name: PLACE.host, enabled: has.mail }]);
      return cf.fetch(input, init);
    };
    return { sent, take: () => takeAddress({ ...cf, fetch: fetcher }, PLACE) };
  };

  it("is free: mails are switched on for the address alone, never for the domain", async () => {
    const { sent, take } = domain();
    expect(await take()).toEqual({ account: ACCOUNT, mailIsNew: true });
    expect(sent).toEqual([
      ["/client/v4/zones/zone/email/sending/subdomains", { name: "app.ornek.example" }],
    ]);
  });
  it.each(["hq-test", "hq-test-small"])("is ours, with %s: nothing is written", async (holder) => {
    const { sent, take } = domain({
      holder,
      records: ["app.ornek.example"],
      mail: true,
    });
    expect(await take()).toEqual({ account: ACCOUNT, mailIsNew: false });
    expect(sent).toEqual([]);
  });
  it.each([
    ["another Worker", { holder: "baska" }, /Another Worker/],
    ["a record made by hand", { records: ["app.ornek.example"] }, /has records already/],
    ["a domain of another account", { account: "other" }, /not in this account/],
    ["mails switched off", { mail: false }, /switched off/],
    ["a mail rule for the whole domain", { would: ["_dmarc.ornek.example"] }, /office mail/],
    ["a mail record of the domain", { would: ["cf-bounce.app.ornek.example", "@"] }, /office mail/],
    ["no word on what would be written", { would: [] }, /office mail/],
  ])("%s ends the deploy before anything is written", async (_, has, why) => {
    const { sent, take } = domain(has);
    await expect(take()).rejects.toThrow(why);
    expect(sent).toEqual([]);
  });

  it("the file's mails come from the app's address, below the domain of the office mail", () => {
    const { zone, host, mailFrom } = readPlace();
    expect(mailFrom.endsWith(`@${host}`)).toBe(true);
    expect(host).not.toBe(zone);
  });

  it("answers a stranger with the sign-in page and with no to all the rest, or the deploy fails", async () => {
    const right: Record<string, number> = { "/c/giris": 200, "/api/me": 404, "/cases": 404 };
    const app = (change: Record<string, number>) => async (input: string | URL | Request) =>
      new Response(null, {
        status: { ...right, ...change }[new URL(String(input)).pathname] ?? 401,
      });
    const wait = async () => {};
    await expect(asStranger("h.example", app({}), wait)).resolves.toBeUndefined();
    await expect(asStranger("h.example", app({ "/api/me": 200 }), wait)).rejects.toThrow(
      "/api/me answered 200 and not 404",
    );
  });
});

describe("the addresses of the invented people", () => {
  it("lie in the person's own mailbox, also when the address has a word already", () => {
    expect(plus("kisi@ornek.example", "kerem")).toBe("kisi+kerem@ornek.example");
    expect(plus("kisi+is@ornek.example", "nil")).toBe("kisi+is.nil@ornek.example");
  });
});

describe("the sign-in, before anything is online", () => {
  it("is made for one person and for the robots of this account, and for nobody else", async () => {
    const { state, cf } = cloudflare({ subdomain: "ornek-ad" });
    const door = await setUpDoor(cf, EMAIL);
    expect(door).toEqual({
      account: ACCOUNT,
      subdomain: "ornek-ad",
      host: "hq-test.ornek-ad.workers.dev",
      team: TEAM,
      aud: "aud-of-new",
    });
    const [app] = state.apps;
    expect(app).toMatchObject({ type: "self_hosted", domain: door.host });
    expect(app?.destinations).toEqual([{ type: "public", uri: door.host }]);
    expect(rulesOf(app)).toEqual(RIGHT);
  });

  it("an account without a name for its Workers gets one that says nothing", async () => {
    const { state, cf } = cloudflare();
    const door = await setUpDoor(cf, EMAIL);
    expect(state.subdomain).toMatch(/^[a-z]{12}$/);
    expect(door.host).toBe(`hq-test.${state.subdomain}.workers.dev`);
  });

  it("a second deploy finds it and writes nothing", async () => {
    const { written, cf } = cloudflare({ subdomain: "ornek-ad" });
    const first = await setUpDoor(cf, EMAIL);
    written.length = 0;
    expect(await setUpDoor(cf, EMAIL)).toEqual(first);
    expect(written).toEqual([]);
  });

  it.each<[string, (a: App) => void]>([
    ["another person", (a) => (a.policies[0] = { ...a.policies[0], include: [{ everyone: {} }] })],
    ["a rule that lets everyone by", (a) => a.policies.push({ decision: "bypass", include: [] })],
    [
      "a path that is open",
      (a) => {
        const open = [{ behavior: "public", path_pattern: "/api/*" }];
        a.destinations = [{ type: "public", uri: a.domain, overrides: open }];
      },
    ],
  ])("one that was changed by hand is put right: %s", async (_, change) => {
    const { state, written, cf } = cloudflare({ subdomain: "ornek-ad" });
    const { host, aud } = await setUpDoor(cf, EMAIL);
    change(state.apps[0] as App);
    written.length = 0;
    expect(await setUpDoor(cf, EMAIL)).toMatchObject({ aud });
    expect(written).toEqual(["PUT /access/apps/new"]);
    expect(rulesOf(state.apps[0])).toEqual(RIGHT);
    expect(state.apps[0]?.destinations).toEqual([{ type: "public", uri: host }]);
  });

  it("one that does not stand as asked stops the deploy", async () => {
    const { cf } = cloudflare({ subdomain: "ornek-ad" });
    const deaf: typeof fetch = async (input, init) => {
      const r = await cf.fetch(input, init);
      if (init?.method !== "GET" || !/apps\/new$/.test(String(input))) return r;
      const body = (await r.json()) as { result: App };
      body.result.policies.push({ decision: "bypass", include: [{ everyone: {} }] });
      return Response.json(body);
    };
    await expect(setUpDoor({ ...cf, fetch: deaf }, EMAIL)).rejects.toThrow(
      "The sign-in does not stand as it should. Nothing was put online",
    );
  });

  it("the live HQ's account is refused before anything is written", async () => {
    const { written, cf } = cloudflare({ subdomain: "ornek-ad", workers: ["hq-access"] });
    await expect(setUpDoor(cf, EMAIL)).rejects.toThrow("the account of the live HQ");
    expect(written).toEqual([]);
  });

  it("a refusal is told by what was asked and its number, never in Cloudflare's words", async () => {
    const { cf } = cloudflare();
    const refuse: typeof fetch = async (input, init) =>
      init?.method === "PUT"
        ? Response.json(
            { errors: [{ code: 10_000, message: `gizli ${ACCOUNT}` }] },
            { status: 403 },
          )
        : cf.fetch(input, init);
    const failed = await setUpDoor({ ...cf, fetch: refuse }, EMAIL).catch((e: Error) => e.message);
    expect(failed).toBe("the name for the Workers: Cloudflare answered 403, number 10000");
  });
});

describe("the four logins", () => {
  const url = "postgresql://ornek:parola@ep-ornek.eu-central-1.aws.neon.tech/db";
  it("have the same passwords at each deploy, four different ones, and not the owner's", () => {
    const first = Object.values(passwords(url));
    expect(Object.values(passwords(url))).toEqual(first);
    expect(new Set([...first, "parola"]).size).toBe(5);
    for (const p of first) expect(p).toMatch(/^[\w-]{40,}$/);
    expect(Object.values(passwords(url.replace("parola", "baska")))).not.toEqual(first);
  });
});

describe("what the Worker is given", () => {
  it("is the page's own login, the hub's, and the sign-in's two values. Never the owner's address, and no key that costs", () => {
    const door = { account: ACCOUNT, subdomain: "ornek-ad", host: "h", team: TEAM, aud: "a" };
    const hub = "postgres://hq_customer:x@h/db";
    expect(workerSecrets(door, "postgres://hq_access:x@h/db", hub)).toEqual({
      ACCESS_DATABASE_URL: "postgres://hq_access:x@h/db",
      HUB_DATABASE_URL: hub,
      CF_ACCESS_AUD: "a",
      CF_ACCESS_TEAM_DOMAIN: TEAM,
    });
    expect(Object.keys(workerSecrets(null, "a", hub))).toEqual([
      ...["ACCESS_DATABASE_URL", "HUB_DATABASE_URL"],
    ]);
  });
  it("the small version gets the one mailbox and what an order may ask for, in one setting", () => {
    expect(workerSecrets(null, "a", "b", "kisi@ornek.example")).toMatchObject({
      MAIL_ONLY_TO: "kisi@ornek.example",
    });
    const { RUN_OFFER = "" } = workerVars({ ...readPlace(), container: false });
    expect(JSON.parse(RUN_OFFER)).toEqual(readRunOffer());
    expect(RUN_OFFER.length).toBeLessThan(5000);
    expect(workerVars({ ...readPlace(), container: true })).not.toHaveProperty("RUN_OFFER");
  });
  it("and where the app stands. Our own side is closed unless the file opens it", () => {
    expect(workerVars(readPlace())).toMatchObject({ HQ_OUR_SIDE: "closed" });
    expect(workerVars({ ...readPlace(), ourSide: "open" })).not.toHaveProperty("HQ_OUR_SIDE");
  });
});

describe("the words of a tool that failed", () => {
  it("are shown without any value, address, account or e-mail", () => {
    const said = `Uploading to registry.cloudflare.com/${ACCOUNT}/hq-test-hq:1a2b
\u001b[31m✘ \u001b[31;1mERROR\u001b[0m A request to the Cloudflare API (/accounts/${ACCOUNT}/workers) failed. [code: 10000]
 https://hq-test.ornek-ad.workers.dev and kisi@ornek.example, postgres://hq_access:gizli@ep-x.neon.tech/db, ep-x.neon.tech, ozel-deger`;
    const shown = scrub(said, ["ozel-deger", "ep-x.neon.tech"]);
    expect(shown).not.toMatch(/0123|ornek|neon|gizli|ozel|\[31m/);
    expect(shown).toContain("failed. [code: 10000]");
  });
  it("are cut to their end", () => {
    const shown = scrub(Array.from({ length: 500 }, (_, i) => `line ${i}`).join("\n"), []);
    expect(shown.split("\n")).toHaveLength(60);
    expect(shown).toContain("line 499");
  });
});

describe("a visitor without a sign-in", () => {
  const answers = (...list: Response[]) => {
    let i = 0;
    return async () => list[Math.min(i++, list.length - 1)]?.clone() as Response;
  };
  const wait = async () => {};
  const to = (location: string) => new Response(null, { status: 302, headers: { location } });

  it("is sent to the sign-in, also when the address needs a moment", async () => {
    const f = answers(
      new Response("", { status: 404 }),
      to(`https://${TEAM}/cdn-cgi/access/login/x`),
    );
    await expect(behindTheDoor("h.example", TEAM, f, wait)).resolves.toBeUndefined();
  });
  it.each([
    ["the page itself", new Response("<html>")],
    ["the Worker's own no", new Response("Not signed in.", { status: 403 })],
    ["somewhere else", to("https://baska.example/")],
  ])("gets %s: the deploy fails", async (_, answer) => {
    await expect(behindTheDoor("h.example", TEAM, answers(answer), wait)).rejects.toThrow(
      "is not sent to the sign-in",
    );
  });
});

describe("the set-up robot", () => {
  it("comes in as the person this deploy makes, who is not a founder", () => {
    const settings = readFileSync(join(ROOT, "infra", "test", "wrangler.jsonc"), "utf8");
    expect(/"HQ_ROBOT_PERSON_EMAIL": "([^"]+)"/.exec(settings)?.[1]).toBe(PEOPLE.robot.email);
    expect(PEOPLE.robot.role).toBe("engineer");
  });
});
