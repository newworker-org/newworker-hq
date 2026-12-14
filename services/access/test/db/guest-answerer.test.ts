// Task F5.7, review: a prospect's question run end to end by the Answerer on its real card, with the fake model. The
// fence in work/run.ts: the packet holds only what the link reads, and a Known sentence that names no fact the link
// reads (it quotes the part of a passage no shared fact holds) is dropped before the answer is stored. The same
// question asked as one of ours keeps it. Own database (vitest.config.ts): it raises the month's cap and runs the
// Answerer's model calls. Sample names start with "Örnek".

import { randomInt } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { workersSync } from "../../src/cli/workers-sync.js";
import { type AskRoom, createGuestData } from "../../src/data/guest.js";
import { createData, type Data } from "../../src/data/index.js";
import type { ModelReply } from "../../src/model/provider.js";
import { nodeCrypto, nodePool } from "../../src/platform/node.js";
import type { DbPool } from "../../src/platform/types.js";
import { ANSWER_SYSTEM } from "../../src/work/cited-answer.js";
import { createHandlers } from "../../src/work/handlers.js";
import { type LoopDeps, tick } from "../../src/work/run.js";
import { FakeModel, reply } from "../support/model.js";
import { devSettings, TestClock } from "../support/platform.js";
import { ACCESS_URL, asOwner, harness, OWNER_URL, unique } from "./support.js";

type Result = { source: string; title: string; content: { text: string }[] };

const SHOWN = "Örnek kazan basıncı bu hafta yüksek ölçüldü ve not edildi.";
const BESIDE = "Ölçüm sabah vardiyasında Örnek Usta tarafından okundu.";
const HIDDEN = "Örnek kazan gizli bakım notu ÖRNEK-GİZLİ-2.";

let h: ReturnType<typeof harness>;
let pool: ReturnType<typeof nodePool>;
let data: Data;
let deps: LoopDeps;
let fake: FakeModel;
const clock = new TestClock();

beforeAll(async () => {
  h = harness(devSettings(`${unique("ornek-kurucu")}@example.com`));
  pool = nodePool(ACCESS_URL, () => {});
  data = createData(pool);
  fake = new FakeModel(clock);
  deps = {
    data,
    provider: fake,
    clock,
    log: () => {},
    handlers: createHandlers(data),
    settleMs: 2_000,
    stepRetryMs: [0, 0],
  };
  await asOwner(
    "insert into budget (scope, usd) values ('month', '1000') on conflict (scope) do update set usd = excluded.usd",
  );
  expect(await workersSync({ ACCESS_DATABASE_URL: ACCESS_URL }, () => {})).toBe(0);
  const text = (req: { messages: { content: unknown }[] }) =>
    String(req.messages[0]?.content ?? "");
  fake.script = (req) => {
    if (text(req).startsWith("SORT:"))
      return JSON.stringify({ names: ["Örnek Kazan Birimi"], words: ["kazan"], kind: "lookup" });
    if (text(req).startsWith("REWRITE:"))
      return JSON.stringify({ turkish: "Örnek kazan", english: "Örnek boiler", keywords: "kazan" });
    if (text(req).startsWith("RESORT:")) return JSON.stringify({ best: [] });
    throw new Error("a call the Answerer does not make");
  };
  // The answer: one sentence for each block of every result, each citing its own block word for word.
  fake.intercept = (req) => {
    if (req.system !== ANSWER_SYSTEM && !String(req.system ?? "").startsWith(`${ANSWER_SYSTEM}\n`))
      return null;
    const results = ((req.messages[0]?.content ?? []) as { type: string }[]).filter(
      (b) => b.type === "search_result",
    ) as unknown as Result[];
    const done = reply(req.model, fake.usage, "");
    return {
      ...done,
      content: results.flatMap((r, i) =>
        r.content.map((block, at) => ({
          type: "text",
          text: block.text,
          citations: [
            {
              type: "search_result_location",
              search_result_index: i,
              source: r.source,
              title: r.title,
              start_block_index: at,
              end_block_index: at + 1,
              cited_text: block.text,
            },
          ],
        })),
      ),
    } as unknown as ModelReply;
  };
});
afterAll(async () => {
  await pool.end();
  await h.end();
});

async function ownerTx<T>(run: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local hq.all_brains = 'on'");
    const out = await run(c);
    await c.query("commit");
    return out;
  } finally {
    await c.end();
  }
}
const one = async (c: pg.Client, sql: string, values: unknown[]) =>
  ((await c.query<{ id: string }>(sql, values)).rows[0] as { id: string }).id;

/** One Brain: passage 1 holds a shared fact and a sentence no fact holds; passage 2 holds a fact no edition cites. */
async function world() {
  return ownerTx(async (c) => {
    const brain = await one(
      c,
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Şirket') returning id::text",
      [unique("ornek-guest-answer")],
    );
    const unit = await one(
      c,
      "insert into thing (brain_id, kind, name, section_code) values ($1, 'org', 'Örnek Kazan Birimi', 'B') returning id::text",
      [brain],
    );
    const record = await one(
      c,
      `insert into record (brain_id, kind, origin, title, state, sensitivity, fetched_at)
       values ($1, 'note', 'typed', 'Örnek Kazan Defteri', 'parsed', 1, now()) returning id::text`,
      [brain],
    );
    const passage = (at: number, body: string) =>
      one(
        c,
        `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
         values ($1, $2, 1, $3, $4, $5, 1) returning id::text`,
        [record, brain, at, at + body.length, body],
      );
    const p1 = await passage(0, `${SHOWN} ${BESIDE}`);
    const p2 = await passage(1000, HIDDEN);
    const fact = (body: string, p: string) =>
      one(
        c,
        `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, passage_id, worker,
                            worker_version, quote, seen_by, trust, state, check_verdict, checked_by_worker,
                            checked_by_version, checked_at)
         values ($1, 'fact', $2, 'B', left($3, 40), $3, 'worker', $4, $5, 'ornek-reader', 1, $3, 'room', 'checked', 'live', 'holds',
                 'ornek-checker', 1, now())
         returning id::text`,
        [brain, unit, body, record, p],
      );
    const shared = await fact(SHOWN, p1);
    const hidden = await fact(HIDDEN, p2);
    const line = { text: "Örnek özet.", claims: [shared] };
    const report = await one(
      c,
      `insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
       values ($1, 'brain', '', 1, true, $2::jsonb, 1, 'reporter') returning id::text`,
      [
        brain,
        JSON.stringify({ lead: line, notable: [], people: [], changed: [], gaps: [], next: [] }),
      ],
    );
    await c.query(
      "insert into report_claim (report_id, brain_id, claim_id, used) values ($1, $2, $3, true)",
      [report, brain, shared],
    );
    await c.query("set constraints report_cites_linked immediate");
    await c.query("update report set frozen = true where id = $1", [report]);
    const token = nodeCrypto.randomToken();
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await c.query(
      `insert into share_link (brain_id, token_sha256, code_sha256, sections, allow_flags, allow_answers, expires_at,
                               report_id)
       values ($1, $2, $3, array['I', 'B', 'D', 'N', 'Y'], false, true, now() + interval '5 days', $4)`,
      [brain, await nodeCrypto.sha256Hex(token), await nodeCrypto.sha256Hex(code), report],
    );
    return { brain, p1, p2, shared, hidden, token, code };
  });
}

const room: () => Promise<AskRoom> = async () => {
  const now = new Date();
  return {
    budgetUsd: "0.5",
    month: {
      from: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
      to: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
      today: now.toISOString().slice(0, 10),
    },
  };
};

type Stored = {
  known: { n: number; sentence: string; facts: string[] }[];
  found: boolean;
  used: { claim_id: string; sentence: number }[];
  gaps: number;
};
async function stored(brain: string, task: string): Promise<Stored> {
  const rows = await asOwner<{ id: string; known: Stored["known"]; found: boolean }>(
    "select id::text, known, found from answer where task_id = $1",
    [task],
    true,
  );
  const a = rows[0];
  if (!a) throw new Error("no answer row");
  const used = await asOwner<{ claim_id: string; sentence: number }>(
    "select claim_id::text, sentence from answer_fact where answer_id = $1 and use = 'used' order by sentence",
    [a.id],
    true,
  );
  const gaps = await asOwner<{ n: string }>(
    "select count(*) as n from claim where brain_id = $1 and kind = 'gap'",
    [brain],
    true,
  );
  return { known: a.known, found: a.found, used, gaps: Number(gaps[0]?.n) };
}

describe("a guest's question through the Answerer (task F5.7, review)", () => {
  it("keeps only the Known sentences that name a fact the link reads; ours keeps them all", async () => {
    const w = await world();
    const guest = createGuestData(h.platform.guestDb as DbPool, nodeCrypto);
    const asked = await guest.ask(w.token, w.code, "Örnek kazan ne durumda?", room);
    expect(asked.answer).toBe("ok");
    if (asked.answer !== "ok") return;
    fake.sent.length = 0;
    const ran = await tick(deps, asked.task, { rounds: false });
    expect(ran).toMatchObject({ kind: "ran", state: "done", task: asked.task });
    // The model saw passage 1 only, never the passage of the fact no edition cites.
    const sentToModel = JSON.stringify(fake.sent);
    expect(sentToModel).toContain(BESIDE);
    expect(sentToModel).not.toContain("ÖRNEK-GİZLİ");
    const g = await stored(w.brain, asked.task);
    expect(g.known.map((k) => [k.n, k.sentence, k.facts])).toEqual([[0, SHOWN, [w.shared]]]);
    expect(g.found).toBe(true);
    expect(g.used).toEqual([{ claim_id: w.shared, sentence: 0 }]);
    expect(g.gaps).toBe(0);

    // The same passage asked as one of ours: the sentence that names no fact stays Known.
    const ours = await data.queueAnswer(
      w.brain,
      {
        question: "Örnek kazan ne durumda?",
        asked_by: null,
        asked_as: { level: 2, sections: ["I", "B", "D", "N", "Y"] },
      },
      "0.5",
    );
    await tick(deps, ours.task, { rounds: false });
    const o = await stored(w.brain, ours.task);
    expect(o.known.map((k) => k.sentence)).toContain(BESIDE);
    expect(o.known.find((k) => k.sentence === BESIDE)?.facts).toEqual([]);
  }, 30_000);
});
