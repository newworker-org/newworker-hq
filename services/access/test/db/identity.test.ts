// "Bu mu?" (task R3.1) against a real database, signed in as hq_access: POST /api/identity reads a site (a fake fetch,
// no network), its one search is a priced step of a house task, and POST /api/brains keeps the identity confirmed.

import { apiError, identityReply, newBrainReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readIdentityConfig } from "../../src/identity/config-file.js";
import { IDENTITY_WORKER } from "../../src/identity/search.js";
import { readWebSearchConfig } from "../../src/search/config.js";
import { devSettings, TestClock } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
// One capitalised word, as a company's name is written, so the legal name reads off the page.
const tag = `K${unique("k").slice(2)}`;
const domain = `ornek-${tag.toLowerCase()}.com.tr`;

const page = (title: string, body: string) =>
  `<html><head><title>${title}</title><meta property="og:site_name" content="${title}"></head><body><p>${body}</p><a href="/kvkk">KVKK</a></body></html>`;

/** A fetch over one fake site and serper's address; anything else fails as the network would. */
const sent: string[] = [];
const fakeFetch = (async (input: string | URL | Request, _init?: RequestInit) => {
  const url = String(input);
  sent.push(url);
  if (url === "https://google.serper.dev/search")
    return new Response(
      JSON.stringify({
        organic: [
          {
            title: "Firma kaydı",
            link: "https://ornek-rehber.com/f/1",
            snippet: `ÖRNEK ${tag.toLocaleUpperCase("tr-TR")} YAPI ANONİM ŞİRKETİ`,
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  const u = new URL(url);
  if (u.hostname !== domain) throw new TypeError("fetch failed");
  if (u.pathname === "/robots.txt") return new Response("", { status: 404 });
  if (u.pathname === "/")
    return new Response(page(`Örnek ${tag} Yapı`, "Konut projeleri. 2013'ten beri. © 2025"), {
      headers: { "content-type": "text/html" },
    });
  if (u.pathname === "/kvkk")
    return new Response(
      page("KVKK", `Veri Sorumlusu: Örnek ${tag} Yapı Anonim Şirketi | İstanbul`),
      {
        headers: { "content-type": "text/html" },
      },
    );
  return new Response("yok", { status: 404 });
}) as typeof fetch;

let h: ReturnType<typeof harness>;
let founderId: string;

beforeAll(async () => {
  h = harness(devSettings(email), {
    // A month of its own: the other tests in its shard spend in this month too, and the one priced search must not
    // meet the house month's cap they used up (0061 counts every Brain's Ask reserve against it).
    clock: new TestClock(Date.parse("2031-03-10T09:00:00Z")),
    identity: {
      config: readIdentityConfig(),
      search: { web: readWebSearchConfig(), serperKey: "ornek-test-key" },
      fetch: fakeFetch,
    },
  });
  founderId = (await addPerson(h.data, { email, name: "Örnek Kurucu" })).id;
});
afterAll(() => h.end());

describe("POST /api/identity", () => {
  it("reads the site given, confirms its legal name outside with one priced search, and calls no model", async () => {
    const reply = await h.call("/api/identity", {
      method: "POST",
      body: { name: `Örnek ${tag} Yapı`, site: domain },
    });
    expect(reply.status, JSON.stringify(reply.json)).toBe(200);
    const read = identityReply.parse(reply.json);
    expect(read).toMatchObject({ found: "one", searched: true, search_usd: 0.001 });
    expect(read.candidates[0]).toMatchObject({
      domain,
      sector: "İnşaat",
      since: "2013-01-01",
      legal: {
        name: `Örnek ${tag} Yapı Anonim Şirketi`,
        read_at: `https://${domain}/kvkk`,
        outside: "ornek-rehber.com",
      },
      brain: null,
    });
    // The search is a "found" step of a house task of "kimlik", priced, inside the caps; no model step.
    const steps = await asOwner<{
      verb: string;
      kind: string;
      cost_usd: string;
      brain_id: string | null;
    }>(
      `select s.verb, s.kind, s.cost_usd::text, s.brain_id::text from run_step s join task t on t.id = s.task_id
        where t.worker = $1 and t.asked_by = $2`,
      [IDENTITY_WORKER, founderId],
    );
    expect(steps).toEqual([{ verb: "found", kind: "tool", cost_usd: "0.001", brain_id: null }]);
    const tasks = await asOwner<{ state: string; brain_id: string | null }>(
      "select state, brain_id::text from task where worker = $1 and asked_by = $2",
      [IDENTITY_WORKER, founderId],
    );
    expect(tasks).toEqual([{ state: "done", brain_id: null }]);
    expect(sent.filter((u) => u.includes("anthropic"))).toEqual([]);
  });

  it("a name alone finds nothing when no own site carries it: bulunamadı", async () => {
    const reply = await h.call("/api/identity", {
      method: "POST",
      body: { name: "Örnek Hiç Yok" },
    });
    expect(identityReply.parse(reply.json)).toMatchObject({ found: "none", candidates: [] });
  });

  it("refuses an empty ask, and answers 503 where the door is not built", async () => {
    const empty = await h.call("/api/identity", { method: "POST", body: {} });
    expect(empty.status).toBe(400);
    const bare = harness(devSettings(email));
    try {
      const down = await bare.call("/api/identity", { method: "POST", body: { site: domain } });
      expect(down.status).toBe(503);
      expect(apiError.parse(down.json).error).toBe("identity_down");
    } finally {
      await bare.end();
    }
  });
});

describe("POST /api/brains with the identity confirmed", () => {
  const identity = {
    domain,
    legal_name: `Örnek ${tag} Yapı Anonim Şirketi`,
    legal_read_at: `https://${domain}/kvkk`,
    legal_outside: "ornek-rehber.com",
    unit: "network",
    since: "2013-04-01",
  };

  it("keeps it on the Brain, and Bu mu? names that Brain from then on", async () => {
    const made = await h.call("/api/brains", {
      method: "POST",
      body: { name: `Örnek ${tag} Yapı`, kind: "company", identity },
    });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const brain = newBrainReply.parse(made.json).brain;
    const [row] = await asOwner(
      "select domain, identity_state, identity_by::text, legal_name, legal_outside, unit from brain where slug = $1",
      [brain.slug],
    );
    expect(row).toMatchObject({
      domain,
      identity_state: "confirmed",
      identity_by: founderId,
      legal_name: identity.legal_name,
      legal_outside: "ornek-rehber.com",
      unit: "network",
    });
    const again = await h.call("/api/identity", { method: "POST", body: { site: domain } });
    expect(identityReply.parse(again.json).candidates[0]?.brain).toEqual({
      slug: brain.slug,
      name: brain.name,
    });
  });

  it("a second Brain for the same domain is refused and names the first", async () => {
    const twice = await h.call("/api/brains", {
      method: "POST",
      body: { name: `Örnek ${tag} İkinci`, kind: "company", identity },
    });
    expect(twice.status).toBe(409);
    expect(twice.json).toMatchObject({
      error: "domain_taken",
      brain: { name: `Örnek ${tag} Yapı` },
    });
  });

  it("a sector Brain takes no identity; a legal name must say where it was read", async () => {
    for (const body of [
      { name: `Örnek Sektör ${tag}`, kind: "sector", identity },
      {
        name: `Örnek Eksik ${tag}`,
        kind: "company",
        identity: { ...identity, domain: `b-${domain}`, legal_read_at: null },
      },
      {
        name: `Örnek Www ${tag}`,
        kind: "company",
        identity: { ...identity, domain: `www.${domain}` },
      },
    ]) {
      const reply = await h.call("/api/brains", { method: "POST", body });
      expect(reply.status, JSON.stringify(body)).toBe(400);
    }
  });
});
