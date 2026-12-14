// Contract line F5.8, Şirket kartı by hand (migration 0082), against the real database: a person sets and removes
// fields, each edit lands in card_edit in the same piece of work, and a research close run over the edited card keeps
// the person's fields. Names start with "Örnek".

import { randomUUID } from "node:crypto";
import type { PersonRole } from "@hq/contracts";
import { type CompanyCard, cardFieldReply, cardHistoryReply, cardReply } from "@hq/contracts";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SignedIn } from "../../src/auth/sign-in.js";
import type { NewStep } from "../../src/data/money.js";
import { cardRoutes } from "../../src/routes/card.js";
import { readCloseConfig } from "../../src/work/close-config.js";
import { mergeFound } from "../../src/work/close-rules.js";
import { devSettings, ORIGIN } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
});
afterAll(() => h.end());

type Brain = { id: string; slug: string };
async function madeBrain(): Promise<Brain> {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name: `Örnek Kart ${unique("x")}`, kind: "company" },
  });
  expect(reply.status, JSON.stringify(reply.json)).toBe(201);
  return (reply.json as { brain: Brain }).brain;
}

/** A card as research left it: one found field in "what", with no facts named, and a found voice. */
async function foundCard(brainId: string): Promise<void> {
  const card: CompanyCard = {
    title: "Örnek Ltd.",
    tags: ["Örnek"],
    groups: [
      { key: "who", fields: [] },
      { key: "shape", fields: [] },
      { key: "what", fields: [{ label: "Ürün", value: "Örnek bulunan ürün", state: "found" }] },
      { key: "run", fields: [] },
    ],
    voice: { label: "Ses", value: "Örnek kendi sözleri", state: "found" },
    for_us: [],
  };
  await asOwner(
    "update brain set card = $2::jsonb where id = $1",
    [brainId, JSON.stringify(card)],
    true,
  );
}

const put = (slug: string, body: unknown, headers: Record<string, string> = {}) =>
  h.call(`/api/brains/${slug}/card/field`, { method: "PUT", body, headers });
const history = async (slug: string, limit?: number) => {
  const r = await h.call(`/api/brains/${slug}/card/history${limit ? `?limit=${limit}` : ""}`);
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return cardHistoryReply.parse(r.json).edits;
};
const stored = async (brainId: string) =>
  (await asOwner<{ card: CompanyCard }>("select card from brain where id = $1", [brainId], true))[0]
    ?.card as CompanyCard;
const group = (card: CompanyCard, key: string) =>
  card.groups.find((g) => g.key === key)?.fields ?? [];

describe("contract line F5.8: PUT card/field", () => {
  it("adds a field at the end of its group, on a Brain with no card yet, and the GET card reads it", async () => {
    const b = await madeBrain();
    const r = await put(b.slug, {
      group: "shape",
      label: "  Çalışan  ",
      value: " 40 kişi ",
      state: "ours",
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const { card } = cardFieldReply.parse(r.json);
    expect(group(card, "shape")).toEqual([{ label: "Çalışan", value: "40 kişi", state: "ours" }]);
    expect(card.groups.map((g) => g.key)).toEqual(["who", "shape", "what", "run"]);
    const read = cardReply.parse((await h.call(`/api/brains/${b.slug}/card`)).json);
    expect(read.card && group(read.card, "shape")).toEqual([
      { label: "Çalışan", value: "40 kişi", state: "ours" },
    ]);
  });

  it("overwrites a found field: the state is the person's, its facts go; a found field cannot be removed", async () => {
    const b = await madeBrain();
    await foundCard(b.id);
    const refused = await put(b.slug, { group: "what", label: "ürün", value: null, state: "ours" });
    expect(refused.status).toBe(409);
    expect(refused.json).toEqual({ error: "found_field" });
    const r = await put(b.slug, {
      group: "what",
      label: "ÜRÜN",
      value: "Örnek düzeltilmiş ürün",
      state: "confirmed",
    });
    expect(r.status).toBe(200);
    expect(group(await stored(b.id), "what")).toEqual([
      { label: "Ürün", value: "Örnek düzeltilmiş ürün", state: "confirmed" },
    ]);
  });

  it("removes a field a person added; a field the card does not hold is 404 no_field", async () => {
    const b = await madeBrain();
    expect(
      (await put(b.slug, { group: "run", label: "Vardiya", value: "Örnek iki", state: "ours" }))
        .status,
    ).toBe(200);
    const gone = await put(b.slug, { group: "run", label: "vardiya", value: null, state: "ours" });
    expect(gone.status).toBe(200);
    expect(group(cardFieldReply.parse(gone.json).card, "run")).toEqual([]);
    const again = await put(b.slug, { group: "run", label: "Vardiya", value: null, state: "ours" });
    expect(again.status).toBe(404);
    expect(again.json).toEqual({ error: "no_field" });
  });

  it("voice keeps its own label; for_us rows have no state", async () => {
    const b = await madeBrain();
    await foundCard(b.id);
    const v = await put(b.slug, {
      group: "voice",
      label: "ignored",
      value: "Örnek bizim sözümüz",
      state: "ours",
    });
    expect(cardFieldReply.parse(v.json).card.voice).toEqual({
      label: "Ses",
      value: "Örnek bizim sözümüz",
      state: "ours",
    });
    const f = await put(b.slug, {
      group: "for_us",
      label: "Not",
      value: "Örnek iç not",
      state: "confirmed",
    });
    expect(cardFieldReply.parse(f.json).card.for_us).toEqual([
      { label: "Not", value: "Örnek iç not" },
    ]);
  });

  it("a history line for each edit, newest first, with who; limit takes the newest", async () => {
    const b = await madeBrain();
    await foundCard(b.id);
    await put(b.slug, { group: "what", label: "Ürün", value: "Örnek yeni", state: "ours" });
    await put(b.slug, { group: "shape", label: "Yıl", value: "2001", state: "ours" });
    await put(b.slug, { group: "shape", label: "Yıl", value: null, state: "ours" });
    const all = await history(b.slug);
    expect(all.map((e) => [e.group, e.label, e.before, e.after])).toEqual([
      ["shape", "Yıl", { label: "Yıl", value: "2001", state: "ours" }, null],
      ["shape", "Yıl", null, { label: "Yıl", value: "2001", state: "ours" }],
      [
        "what",
        "Ürün",
        { label: "Ürün", value: "Örnek bulunan ürün", state: "found" },
        { label: "Ürün", value: "Örnek yeni", state: "ours" },
      ],
    ]);
    expect(all.every((e) => e.by.name === "Örnek Kurucu")).toBe(true);
    expect((await history(b.slug, 1)).map((e) => e.after)).toEqual([null]);
    const bad = await h.call(`/api/brains/${b.slug}/card/history?limit=51`);
    expect(bad.status).toBe(400);
  });

  it("refuses a bad body (blank, too long, a control character, another key, another state) and writes nothing", async () => {
    const b = await madeBrain();
    for (const body of [
      { group: "what", label: "   ", value: "x", state: "ours" },
      { group: "what", label: "x".repeat(81), value: "x", state: "ours" },
      { group: "what", label: "Örnek", value: "x".repeat(501), state: "ours" },
      { group: "what", label: "Örnek\n", value: "a\u0007b", state: "ours" },
      { group: "what", label: "Örnek", value: "x", state: "found" },
      { group: "what", label: "Örnek", value: "x", state: "ours", claims: [] },
      { group: "tags", label: "Örnek", value: "x", state: "ours" },
    ]) {
      const r = await put(b.slug, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
    expect(await history(b.slug)).toEqual([]);
  });

  it("keeps keys it does not know, removes a for_us row, and the reply is what GET card reads", async () => {
    const b = await madeBrain();
    await asOwner(
      "update brain set card = $2::jsonb where id = $1",
      [
        b.id,
        JSON.stringify({
          title: null,
          tags: [],
          groups: [{ key: "what", fields: [] }],
          voice: null,
          for_us: [{ label: "Not", value: "Örnek" }],
          ornek_extra: { kept: true },
        }),
      ],
      true,
    );
    const r = await put(b.slug, { group: "for_us", label: "not", value: null, state: "ours" });
    expect(r.status).toBe(200);
    const reply = cardFieldReply.parse(r.json).card;
    expect(reply.for_us).toEqual([]);
    const raw = (await stored(b.id)) as CompanyCard & { ornek_extra?: unknown };
    expect(raw.ornek_extra).toEqual({ kept: true });
    const read = cardReply.parse((await h.call(`/api/brains/${b.slug}/card`)).json);
    expect(reply).toEqual(read.card);
  });

  it("a stored card that is not a company card is 409 card_unreadable and stays as it is", async () => {
    const b = await madeBrain();
    await asOwner("update brain set card = $2::jsonb where id = $1", [b.id, '{"ornek": 1}'], true);
    const r = await put(b.slug, { group: "what", label: "Örnek", value: "x", state: "ours" });
    expect(r.status).toBe(409);
    expect(r.json).toEqual({ error: "card_unreadable" });
    expect(await stored(b.id)).toEqual({ ornek: 1 });
  });

  it("a stored label that breaks the history's rule is cleaned in the history, never a 500", async () => {
    const b = await madeBrain();
    const long = `Örnek ${"uzun ".repeat(30)}`;
    await asOwner(
      "update brain set card = $2::jsonb where id = $1",
      [
        b.id,
        JSON.stringify({
          title: null,
          tags: [],
          groups: [{ key: "what", fields: [{ label: ` ${long}`, value: "x", state: "ours" }] }],
          voice: { label: " Örnek\tSes ", value: "x", state: "found" },
          for_us: [],
        }),
      ],
      true,
    );
    const r = await put(b.slug, {
      group: "what",
      label: long.trim().slice(0, 80),
      value: "y",
      state: "ours",
    });
    // The typed label (80 characters) does not match the longer stored one: it is a new field.
    expect(r.status).toBe(200);
    const v = await put(b.slug, { group: "voice", label: "x", value: "Örnek ses", state: "ours" });
    expect(v.status).toBe(200);
    const edits = await history(b.slug);
    expect(edits.map((e) => [e.group, e.label])).toEqual([
      ["voice", "Örnek Ses"],
      ["what", long.trim().slice(0, 80)],
    ]);
  });

  it("a body over 4 KB and a limit of 0 or not a number are 400", async () => {
    const b = await madeBrain();
    const big = await put(b.slug, {
      group: "what",
      label: "Örnek",
      value: "x",
      state: "ours",
      pad: "x".repeat(5000),
    });
    expect(big.status).toBe(400);
    for (const q of ["0", "abc", "1.5"]) {
      expect((await h.call(`/api/brains/${b.slug}/card/history?limit=${q}`)).status, q).toBe(400);
    }
  });

  it("an archived Brain is 409 brain_archived; no such Brain is 404", async () => {
    const b = await madeBrain();
    await asOwner("update brain set life = 'archived' where id = $1", [b.id], true);
    const r = await put(b.slug, { group: "what", label: "Örnek", value: "x", state: "ours" });
    expect(r.status).toBe(409);
    expect(r.json).toEqual({ error: "brain_archived" });
    const missing = await put(unique("ornek-yok"), {
      group: "what",
      label: "Örnek",
      value: "x",
      state: "ours",
    });
    expect(missing.status).toBe(404);
  });

  it("our Onlar view (a customer's face) can neither edit nor read the history", async () => {
    const b = await madeBrain();
    const r = await put(
      b.slug,
      { group: "what", label: "Örnek", value: "x", state: "ours" },
      { "x-hq-view": "owner" },
    );
    expect(r.status).toBe(403);
    const hist = await h.call(`/api/brains/${b.slug}/card/history`, {
      headers: { "x-hq-view": "owner" },
    });
    expect(hist.status).toBe(403);
  });
});

describe("contract line F5.8: who may edit the card (editCard), the route file alone", () => {
  it("a founder and an engineer reach the Brain; a guest and a customer are refused before anything is read", async () => {
    for (const role of ["founder", "engineer", "guest", "customer"] as PersonRole[]) {
      const app = new Hono<SignedIn>();
      app.use("*", async (c, next) => {
        c.set("person", {
          id: randomUUID(),
          email: `${unique("ornek")}@example.com`,
          name: "Örnek Kişi",
          role,
          disabled_at: null,
        } as unknown as SignedIn["Variables"]["person"]);
        return next();
      });
      app.route("/api", cardRoutes(h.data));
      const put_ = await app.request(`${ORIGIN}/api/brains/ornek-yok-boyle/card/field`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ group: "what", label: "Örnek", value: "x", state: "ours" }),
      });
      const get = await app.request(`${ORIGIN}/api/brains/ornek-yok-boyle/card/history`);
      const allowed = role === "founder" || role === "engineer";
      expect(put_.status, role).toBe(allowed ? 404 : 403);
      expect(get.status, role).toBe(allowed ? 404 : 403);
    }
  });
});

describe("contract line F5.8: a research close keeps a person's fields", () => {
  it("the close's merge under the card's lock writes found values beside them and never over them", async () => {
    const b = await madeBrain();
    await foundCard(b.id);
    await put(b.slug, { group: "what", label: "Ürün", value: "Örnek bizim ürün", state: "ours" });
    await put(b.slug, {
      group: "run",
      label: "Satış",
      value: "Örnek onaylı satış",
      state: "confirmed",
    });
    await put(b.slug, { group: "voice", label: "Ses", value: "Örnek bizim ses", state: "ours" });
    const task =
      (
        await asOwner<{ id: string }>(
          `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state, attempts)
           values ($1, 'research-close', 'research', 'hand', '{}'::jsonb, 1, 'running', 1) returning id::text`,
          [b.id],
          true,
        )
      )[0]?.id ?? "";
    const kept = {
      title: null,
      tags: [],
      fields: [
        { group: "what" as const, label: "Ürün", value: "Örnek bulunan yeni ürün", refs: [] },
        { group: "run" as const, label: "satış", value: "Örnek bulunan satış", refs: [] },
        { group: "shape" as const, label: "Biçim", value: "Örnek bulunan biçim", refs: [] },
      ],
      voice: "Örnek bulunan ses",
      pack: null,
      dropped: 0,
    };
    const step: NewStep = {
      taskId: task,
      worker: "research-close",
      workerVersion: 1,
      kind: "action",
      verb: "wrote",
      target: "close card",
      state: "ok",
      model: null,
      tokensIn: null,
      tokensOut: null,
      tokensCacheRead: null,
      tokensCacheWrite: null,
      tokensCacheWrite1h: null,
      costUsd: "0",
      ms: null,
      error: null,
      message: null,
      at: new Date(),
    };
    const out = await h.data.close.writeCard(
      b.id,
      { taskId: task, attempts: 1 },
      kept,
      (s) => mergeFound(s, kept, readCloseConfig().tagsMax),
      step,
    );
    expect(out).toMatchObject({ kind: "written", fields: 1, keptOurs: 1, keptConfirmed: 1 });
    const card = await stored(b.id);
    expect(group(card, "what")).toEqual([
      { label: "Ürün", value: "Örnek bizim ürün", state: "ours" },
    ]);
    expect(group(card, "run")).toEqual([
      { label: "Satış", value: "Örnek onaylı satış", state: "confirmed" },
    ]);
    expect(group(card, "shape")).toEqual([
      { label: "Biçim", value: "Örnek bulunan biçim", state: "found" },
    ]);
    expect(card.voice).toEqual({ label: "Ses", value: "Örnek bizim ses", state: "ours" });
  });
});

describe("contract line F7.5: PUT card/tag", () => {
  const tag = (slug: string, body: unknown) =>
    h.call(`/api/brains/${slug}/card/tag`, { method: "PUT", body });

  it("adds a tag as ours on a Brain with no card, refuses it twice, and the history names the part tags", async () => {
    const b = await madeBrain();
    const r = await tag(b.slug, { tag: "  Örnek Tekstil ", op: "add" });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const card = cardFieldReply.parse(r.json).card;
    expect(card.tags).toEqual(["Örnek Tekstil"]);
    expect(card.tags_ours).toEqual(["Örnek Tekstil"]);
    expect((await stored(b.id)).tags_ours).toEqual(["Örnek Tekstil"]);
    const again = await tag(b.slug, { tag: "örnek tekstil", op: "add" });
    expect(again.status).toBe(409);
    expect(again.json).toEqual({ error: "tag_exists" });
    const lines = await history(b.slug);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      group: "tags",
      label: "Örnek Tekstil",
      before: null,
      after: { label: "Örnek Tekstil", state: "ours" },
    });
    const read = await h.call(`/api/brains/${b.slug}/card`);
    expect(cardReply.parse(read.json).card?.tags).toEqual(["Örnek Tekstil"]);
  });

  it("adding a tag research found makes it ours where it stands; removing a found tag remembers it as gone", async () => {
    const b = await madeBrain();
    await foundCard(b.id);
    const mine = await tag(b.slug, { tag: "ÖRNEK", op: "add" });
    expect(mine.status, JSON.stringify(mine.json)).toBe(200);
    expect(cardFieldReply.parse(mine.json).card).toMatchObject({
      tags: ["Örnek"],
      tags_ours: ["Örnek"],
    });
    const removed = await tag(b.slug, { tag: "örnek", op: "remove" });
    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    const card = await stored(b.id);
    expect(card.tags).toEqual([]);
    expect(card.tags_ours).toBeUndefined();
    expect(card.tags_gone).toEqual(["örnek"]);
    const missing = await tag(b.slug, { tag: "örnek", op: "remove" });
    expect(missing.status).toBe(404);
    expect(missing.json).toEqual({ error: "no_tag" });
    const lines = await history(b.slug);
    expect(lines.map((l) => [l.group, l.before, l.after])).toEqual([
      ["tags", { label: "Örnek", state: "ours" }, null],
      ["tags", { label: "Örnek", state: "found" }, { label: "Örnek", state: "ours" }],
    ]);
    // Added again by hand: no longer gone.
    await tag(b.slug, { tag: "Örnek", op: "add" });
    expect((await stored(b.id)).tags_gone).toBeUndefined();
  });

  it("refuses a 13th tag (tags_full) and a bad body, and writes nothing then", async () => {
    const b = await madeBrain();
    for (let i = 1; i <= 12; i += 1) {
      const r = await tag(b.slug, { tag: `Örnek ${i}`, op: "add" });
      expect(r.status, JSON.stringify(r.json)).toBe(200);
    }
    const full = await tag(b.slug, { tag: "Örnek 13", op: "add" });
    expect(full.status).toBe(409);
    expect(full.json).toEqual({ error: "tags_full" });
    for (const body of [
      { tag: "", op: "add" },
      { tag: "x".repeat(41), op: "add" },
      { tag: "Ör\nnek", op: "add" },
      { tag: "Örnek", op: "flip" },
      { tag: "Örnek", op: "add", extra: 1 },
    ]) {
      const r = await tag(b.slug, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
    expect(await history(b.slug)).toHaveLength(12);
  });

  it("an archived Brain is 409 brain_archived; no such Brain is 404; our Onlar view cannot tag", async () => {
    const b = await madeBrain();
    const view = await h.call(`/api/brains/${b.slug}/card/tag`, {
      method: "PUT",
      body: { tag: "Örnek", op: "add" },
      headers: { "x-hq-view": "owner" },
    });
    expect(view.status).toBe(403);
    await asOwner("update brain set life = 'archived' where id = $1", [b.id], true);
    expect((await tag(b.slug, { tag: "Örnek", op: "add" })).status).toBe(409);
    expect((await tag("ornek-yok-boyle", { tag: "Örnek", op: "add" })).status).toBe(404);
  });

  it("a research close keeps a person's tag it refuses and does not bring back a tag a person removed", async () => {
    const b = await madeBrain();
    await foundCard(b.id);
    await tag(b.slug, { tag: "Örnek", op: "remove" });
    await tag(b.slug, { tag: "Örnek Bizim", op: "add" });
    const merged = mergeFound(
      await stored(b.id),
      {
        title: null,
        tags: ["örnek", "Örnek Yeni"],
        fields: [],
        voice: null,
        refused: { title: false, tags: ["örnek bizim"], fields: [] },
      },
      readCloseConfig().tagsMax,
    );
    if (merged === "unreadable") throw new Error("the card did not read");
    expect(merged.card.tags).toEqual(["Örnek Bizim", "Örnek Yeni"]);
  });
});
