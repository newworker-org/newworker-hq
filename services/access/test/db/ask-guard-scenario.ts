// The one fixed question of the measure guard (spec ask.md §7a line 16; brief w2b3b-ask-engine), and
// the small Brain it is asked on. The recording in ../fixtures/ask-guard-775213d.json was made from
// this file at commit 775213d (scripts in its header); ask-guard.ts asks the same question on the
// branch, once through the exam and once as a first Ask turn, and compares.
//
// Only made-up "Örnek" data. Every value here is fixed, so two runs send the same requests.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workersSync } from "../../src/cli/workers-sync.js";
import type { ExamData } from "../../src/data/exam.js";
import type { Data } from "../../src/data/index.js";
import { loadExam, runExam } from "../../src/exam/run.js";
import { fakeMeaning, type MeaningProvider } from "../../src/model/meaning.js";
import type { ModelReply, ModelRequest } from "../../src/model/provider.js";
import { ANSWER_SYSTEM } from "../../src/work/cited-answer.js";
import { createHandlers } from "../../src/work/handlers.js";
import { readSearchConfig } from "../../src/work/search-config.js";
import { FakeModel, reply } from "../support/model.js";
import { TestClock } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner } from "./support.js";

/** The test clock of the guard: a day the meaning model has a price on (config/models.yaml), so search by meaning runs. */
export const guardClock = () => new TestClock(new Date("2026-12-01T09:00:00.000Z").getTime());

export const GUARD_QUESTION = "Örnek Yapı A.Ş. teminat mektubu tutarı nedir?";

/** What the route builds for every signed-in person until wave 5 (api.md): level 4, every area of the kind. */
export async function everyArea(kind: string): Promise<string[]> {
  const rows = await asOwner<{ code: string }>(
    "select code from section where brain_kind = $1 order by pos, code",
    [kind],
  );
  return rows.map((r) => r.code);
}

const PASSAGES = [
  "Örnek Yapı A.Ş. teminat mektubu tutarı 2.500.000 TL olarak belirlendi.",
  "Örnek Yapı A.Ş. ile sözleşme 10 Ocak 2027 tarihinde imzalandı.",
  "Örnek Lojistik deposu Ankara'da mart ayında açıldı.",
];

/** A company Brain with one record, three passages and a checked fact on each. Answers the Brain's id. */
export async function seedGuardBrain(slug: string): Promise<{ id: string; slug: string }> {
  const brain =
    (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Guard Şirketi') returning id::text",
        [slug],
      )
    )[0]?.id ?? "";
  const one = async <R extends Record<string, unknown>>(sql: string, values: unknown[]) =>
    (await asOwner<R>(sql, values, true))[0] as R;
  const record = (
    await one<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, state, sensitivity)
       values ($1, 'note', 'typed', 'Örnek sözleşme notu', 'parsed', 1) returning id::text`,
      [brain],
    )
  ).id;
  const thing = (
    await one<{ id: string }>(
      "insert into thing (brain_id, kind, name, section_code) values ($1, 'company', 'Örnek Yapı A.Ş.', 'B') returning id::text",
      [brain],
    )
  ).id;
  for (const [i, body] of PASSAGES.entries()) {
    const passage = (
      await one<{ id: string }>(
        `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
         values ($1, $2, 1, $3, $4, $5, 1) returning id::text`,
        [record, brain, i * 1000, i * 1000 + body.length, body],
      )
    ).id;
    await one(
      `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, passage_id,
                          worker, worker_version, quote, trust, state, true_from, date_basis, check_verdict,
                          checked_by_worker, checked_by_version, checked_at)
       values ($1, 'fact', $2, 'B', $3, $4, 'worker', $5, $6, 'ornek-reader', 1, $4, 'checked', 'live',
               '2027-01-10', 'stated', 'holds', 'ornek-checker', 1, now())
       returning id::text`,
      [brain, i < 2 ? thing : null, body.slice(0, 40), body, record, passage],
    );
  }
  return { id: brain, slug };
}

const userText = (req: ModelRequest) => {
  const c = req.messages[0]?.content;
  return typeof c === "string" ? c : JSON.stringify(c ?? "");
};

/** The fake model of the guard: the sort, the rewrites and the answer call, each with a fixed reply. */
export function guardModel(clock: TestClock): FakeModel {
  const fake = new FakeModel(clock);
  fake.script = (req) => {
    const text = userText(req);
    if (text.startsWith("SORT:")) {
      return JSON.stringify({ names: ["Örnek Yapı A.Ş."], words: ["teminat"], kind: "lookup" });
    }
    if (text.startsWith("REWRITE:")) {
      return JSON.stringify({
        turkish: "Örnek Yapı teminat tutarı.",
        english: "Örnek Yapı guarantee amount.",
        keywords: "teminat mektubu tutar",
      });
    }
    if (text.startsWith("RESORT:")) return JSON.stringify({ best: [] });
    return "Örnek cevap.";
  };
  fake.intercept = (req) => {
    if (req.system !== ANSWER_SYSTEM) return null;
    const blocks = (req.messages[0]?.content ?? []) as {
      type: string;
      source?: string;
      title?: string;
      content?: { text: string }[];
    }[];
    const results = blocks.filter((b) => b.type === "search_result");
    const first = results[0];
    const content = first
      ? [
          {
            type: "text",
            text: first.content?.[0]?.text ?? "",
            citations: [
              {
                type: "search_result_location",
                search_result_index: 0,
                source: first.source,
                title: first.title,
                start_block_index: 0,
                end_block_index: 1,
                cited_text: first.content?.[0]?.text ?? "",
              },
            ],
          },
        ]
      : [{ type: "text", text: "Dosyalar bunu söylemiyor.", citations: null }];
    return { ...reply(req.model, fake.usage, ""), content } as unknown as ModelReply;
  };
  return fake;
}

/** The fake meaning, and every list of texts it was asked for. */
export function guardMeaning(): { meaning: MeaningProvider; asked: string[][] } {
  const asked: string[][] = [];
  const base = fakeMeaning();
  return {
    asked,
    meaning: {
      embed: async (texts) => {
        asked.push([...texts]);
        return base.embed(texts);
      },
    },
  };
}

/** The Answerer's task input of the one task in this Brain. */
export async function taskInputs(brainId: string): Promise<unknown[]> {
  const rows = await asOwner<{ input: unknown }>(
    "select input from task where brain_id = $1 and worker = 'answerer' order by created_at",
    [brainId],
  );
  return rows.map((r) => r.input);
}

export type GuardRecording = {
  requests: unknown[];
  counted: unknown[];
  meaning: string[][];
  taskInputs: unknown[];
  search: unknown;
  steps: unknown[];
};

/** The steps of the Answerer's task, without what changes from run to run. */
export async function stepsOf(brainId: string): Promise<unknown[]> {
  return asOwner(
    `select s.n, s.kind, s.verb, s.target, s.state, s.model, s.error
       from run_step s join task t on t.id = s.task_id
      where t.brain_id = $1 and t.worker = 'answerer' order by s.n`,
    [brainId],
  );
}

/**
 * A name for each id of the guard Brain, so a recording can be compared across databases: the Brain, its
 * record, thing, passages and facts by the order they were written, the asker, and each answer row.
 * Ids are made fresh in every database, so they are masked; their place is kept by the name.
 */
export async function guardNames(brainId: string, askerId: string): Promise<Map<string, string>> {
  const names = new Map<string, string>([
    [brainId, "<brain>"],
    [askerId, "<asker>"],
  ]);
  const add = async (sql: string, label: string) => {
    const rows = await asOwner<{ id: string }>(sql, [brainId], true);
    for (const [i, r] of rows.entries()) names.set(r.id, `<${label}-${i + 1}>`);
  };
  await add("select id::text from record where brain_id = $1 order by id", "record");
  await add("select id::text from thing where brain_id = $1 order by id", "thing");
  await add("select id::text from passage where brain_id = $1 order by start_char", "passage");
  await add(
    "select c.id::text from claim c join passage p on p.id = c.passage_id where c.brain_id = $1 order by p.start_char",
    "fact",
  );
  await add("select id::text from answer where brain_id = $1 order by created_at, id", "answer");
  return names;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/** The recording with every id swapped for its name. An id with no name becomes "<unknown-id>". */
export function maskIds<T>(value: T, names: Map<string, string>): T {
  return JSON.parse(
    JSON.stringify(value).replace(UUID, (id) => names.get(id) ?? "<unknown-id>"),
  ) as T;
}

/** The asker of the guard question: a founder, as the exam's --by person and as the signed-in person. */
export const GUARD_ASKER = "ornek-guard@example.com";

/** The month's cap high enough for the fake calls, and the real cards in worker_card. Once per database. */
export async function guardSetUp(data: Data): Promise<{ askerId: string }> {
  await asOwner(
    "insert into budget (scope, usd) values ('month', '1000') on conflict (scope) do update set usd = excluded.usd",
  );
  if ((await workersSync({ ACCESS_DATABASE_URL: ACCESS_URL }, () => {})) !== 0) {
    throw new Error("workers:sync failed");
  }
  const person = await addPerson(data, {
    email: GUARD_ASKER,
    name: "Örnek Guard Kişisi",
    role: "founder",
  });
  return { askerId: person.id };
}

/**
 * The exam's way of asking the guard question (pnpm engine:exam load, then run), with the real handlers, the
 * guard's fake model and meaning, and config/search.yaml as engine:exam reads it. Answers the recording, ids masked.
 */
export async function recordExamWay(
  parts: { data: Data; exam: ExamData },
  askerId: string,
  slug: string,
): Promise<GuardRecording> {
  const brain = await seedGuardBrain(slug);
  const sections = await everyArea("company");
  const lines: string[] = [];
  const say = (l: string) => lines.push(l);
  const text = JSON.stringify({
    questions: [
      {
        question: GUARD_QUESTION,
        kind: "lookup",
        true_answer: "Örnek doğru cevap: iki buçuk milyon.",
        level: 2,
        asked_as: { level: 4, sections },
      },
    ],
  });
  const loaded = await loadExam(parts, { text, slug, by: GUARD_ASKER, anyMix: true }, say);
  if (loaded !== 0) throw new Error(`the exam did not load: ${lines.join(" / ")}`);
  const clock = guardClock();
  const fake = guardModel(clock);
  const m = guardMeaning();
  const search = readSearchConfig();
  const out = await runExam(
    parts,
    {
      data: parts.data,
      provider: fake,
      clock,
      log: () => {},
      handlers: createHandlers(parts.data),
      meaning: m.meaning,
      search,
      settleMs: 2_000,
      stepRetryMs: [0, 0],
    },
    {
      slug,
      by: GUARD_ASKER,
      outDir: join(mkdtempSync(join(tmpdir(), "hq-sheet-")), "exam"),
      anyMix: true,
    },
    say,
  );
  if (out.code !== 0) throw new Error(`the exam did not run: ${lines.join(" / ")}`);
  const names = await guardNames(brain.id, askerId);
  return maskIds(
    {
      requests: fake.sent,
      counted: fake.counted,
      meaning: m.asked,
      taskInputs: await taskInputs(brain.id),
      search,
      steps: await stepsOf(brain.id),
    },
    names,
  );
}

/**
 * The recording in an order that does not hang on timing. The Answerer sends its sort and its rewrites at the same
 * moment, and asks the meaning door beside them (work/search-prep.ts), so which of them is sent or written first
 * changes from run to run. Requests, counts and meaning lists are sorted by their text, and steps lose their
 * number "n" and are sorted the same way. Nothing inside a request is changed.
 */
export function canonical(rec: GuardRecording): GuardRecording {
  const sorted = (list: unknown[]) =>
    list
      .map((x) => JSON.stringify(x))
      .sort()
      .map((x) => JSON.parse(x) as unknown);
  return {
    ...rec,
    requests: sorted(rec.requests),
    counted: sorted(rec.counted),
    meaning: sorted(rec.meaning) as string[][],
    steps: sorted(
      rec.steps.map((s) => {
        const { n: _n, ...rest } = s as Record<string, unknown>;
        return rest;
      }),
    ),
  };
}
