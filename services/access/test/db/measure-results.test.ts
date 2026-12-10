// M1: one command, one result row. The exam command is a stand-in that writes a marked run, so no
// model is called. Made-up "Örnek" data. Each test fails when its rule is taken out of
// src/cli/measure.ts or src/data/results.ts.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { measure } from "../../src/cli/measure.js";
import { createResultData } from "../../src/data/results.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, asOwner, unique } from "./support.js";

const env = { ACCESS_DATABASE_URL: ACCESS_URL };

describe("pnpm measure (M1)", () => {
  let pool: ReturnType<typeof nodePool>;
  let brain = "";
  let slug = "";
  let email = "";
  let dir = "";
  let file = "";
  const ids = Array.from({ length: 20 }, (_, i) => `q${i + 1}`);

  /** A stand-in for engine:exam: "run" does nothing, "key-mark" writes the given marks. */
  const examWith =
    (mark: (id: string) => "right" | "wrong", calls: string[][] = []) =>
    async (_env: NodeJS.ProcessEnv, args: string[]) => {
      calls.push(args);
      if (args[0] === "key-mark") {
        const out = args[args.indexOf("--out") + 1] as string;
        mkdirSync(out, { recursive: true });
        writeFileSync(
          join(out, "key-marks.json"),
          JSON.stringify({
            marks: ids.map((id) => ({ id, mark: mark(id), answered_absent: false })),
            scoreboard: { answers: ids.map((id) => ({ id, dollars: 0.01, seconds: 1 })) },
          }),
        );
      }
      return 0;
    };
  const run = async (exam: ReturnType<typeof examWith>, extra: string[] = []) => {
    const lines: string[] = [];
    const out = join(dir, "exam", unique("run"));
    const code = await measure(
      env,
      [
        "run",
        "--brain",
        slug,
        "--file",
        file,
        "--set",
        "quick-20",
        "--by",
        email,
        "--out",
        out,
        "--paid",
        ...extra,
      ],
      (l) => lines.push(l),
      exam,
    );
    const id = /Result ([0-9a-f-]{36})/.exec(lines.join("\n"))?.[1] ?? "";
    return { code, lines, id };
  };

  beforeAll(async () => {
    pool = nodePool(ACCESS_URL, () => {});
    slug = unique("ornek-measure");
    email = `${unique()}@example.com`;
    const made = await asOwner<{ id: string }>(
      "insert into brain (kind, slug, name) values ('company', $1, 'Örnek Ölçüm') returning id::text",
      [slug],
    );
    brain = made[0]?.id ?? "";
    const person = await asOwner<{ id: string }>(
      "insert into person (email, name) values ($1, 'Örnek Kişi') returning id::text",
      [email],
    );
    // The exam the Brain holds: as many questions as the file, so the price is right.
    for (const id of ids) {
      await asOwner(
        `insert into exam_question (brain_id, exam, kind, body, true_answer, true_by, asked_as_level, sensitivity_stated, frozen)
         values ($1, 'brain', 'lookup', $2, 'Örnek', $3, 2, 2, true)`,
        [brain, `Örnek soru ${id}?`, person[0]?.id],
        true,
      );
    }
    dir = mkdtempSync(join(tmpdir(), "ornek-measure-db-"));
    file = join(dir, "q.json");
    const q = (id: string) => ({
      id,
      question: `Örnek soru ${id}?`,
      kind: "lookup",
      true_answer: "Örnek",
      level: 2,
      asked_as: { level: 2, sections: ["B"] },
    });
    writeFileSync(file, JSON.stringify({ questions: ids.map(q) }));
  });
  afterAll(async () => {
    await pool.end();
    rmSync(dir, { recursive: true, force: true });
  });

  it("runs, marks and writes one row; the same marks twice give the same counts", async () => {
    const calls: string[][] = [];
    const a = await run(examWith((id) => (id < "q2" ? "right" : "wrong"), calls));
    const b = await run(examWith((id) => (id < "q2" ? "right" : "wrong")));
    expect([a.code, b.code]).toEqual([0, 0]);
    expect(calls.map((c) => c[0])).toEqual(["run", "key-mark"]);
    const results = createResultData(pool);
    const one = await results.one(brain, a.id);
    const two = await results.one(brain, b.id);
    expect(one?.kind).toBe("answers");
    expect(one?.set_name).toBe("quick-20");
    expect(Number(one?.cost_usd)).toBeCloseTo(0.2, 10);
    expect(two?.counts).toEqual(one?.counts);
    expect(one?.code_version).toBe(two?.code_version);
    expect(one?.config_version).toBe(two?.config_version);
  });

  it("weighs a run against an earlier one and writes the keep rule's verdict", async () => {
    const before = await run(examWith(() => "wrong"));
    const after = await run(
      examWith(() => "right"),
      ["--compare", before.id],
    );
    expect(after.lines.join("\n")).toContain("Keep rule: keep");
    const row = await createResultData(pool).one(brain, after.id);
    expect([row?.compared_to, row?.verdict]).toEqual([before.id, "keep"]);
    const worse = await run(
      examWith((id) => (id === "q1" ? "wrong" : "right")),
      ["--compare", after.id],
    );
    expect(worse.lines.join("\n")).toContain("Keep rule: drop");
  });

  it("a needs_yes result takes one decision, through decide", async () => {
    const before = await run(examWith((id) => (id === "q20" ? "right" : "wrong")));
    const after = await run(
      examWith((id) => (id === "q20" ? "wrong" : "right")),
      ["--compare", before.id],
    );
    expect(after.lines.join("\n")).toContain("needs_yes");
    const say: string[] = [];
    expect(
      await measure(env, ["decide", "--brain", slug, after.id, "yes", "--by", email], (l) =>
        say.push(l),
      ),
    ).toBe(0);
    expect(
      await measure(env, ["decide", "--brain", slug, after.id, "no", "--by", email], (l) =>
        say.push(l),
      ),
    ).toBe(1);
    expect((await createResultData(pool).one(brain, after.id))?.decision).toBe("yes");
  });

  it("refuses to weigh against a run of another set, before paying", async () => {
    const other = await run(
      examWith(() => "wrong"),
      ["--set", "sunday"],
    );
    const calls: string[][] = [];
    const r = await run(
      examWith(() => "right", calls),
      ["--compare", other.id],
    );
    expect(r.code).toBe(1);
    expect(calls).toEqual([]);
  });

  it("a run that stops after it may have paid still writes a row, with the estimate as cost", async () => {
    const r = await run(async (_e, args) => (args[0] === "run" ? 1 : 0));
    expect(r.code).toBe(1);
    const row = await createResultData(pool).one(brain, r.id);
    expect(row?.counts).toEqual({ stopped_at: "run", questions: 20 });
    expect(Number(row?.cost_usd)).toBeCloseTo(1.2, 10);
  });

  it("refuses when the Brain's exam does not hold the file's questions", async () => {
    const small = join(dir, "small.json");
    writeFileSync(
      small,
      JSON.stringify({
        questions: [
          {
            question: "Örnek?",
            kind: "lookup",
            true_answer: "Örnek",
            level: 2,
            asked_as: { level: 2, sections: ["B"] },
          },
        ],
      }),
    );
    const lines: string[] = [];
    const calls: string[][] = [];
    const code = await measure(
      env,
      [
        "run",
        "--brain",
        slug,
        "--file",
        small,
        "--set",
        "quick-20",
        "--by",
        email,
        "--out",
        join(dir, "exam", "s"),
        "--paid",
      ],
      (l) => lines.push(l),
      examWith(() => "right", calls),
    );
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("holds 20 questions and the file 1");
    expect(calls).toEqual([]);
  });

  it("refuses a paid run that would pass the month's cap, and runs nothing", async () => {
    await asOwner(
      `insert into measure_result (brain_id, kind, set_name, code_version, config_version, counts, cost_usd, started_how, started_at)
       values ($1, 'answers', 'sunday', 'a', 'c', '{}', 149.5, 'schedule', now())`,
      [brain],
      true,
    );
    const calls: string[][] = [];
    const r = await run(examWith(() => "right", calls));
    expect(r.code).toBe(1);
    expect(r.lines.join("\n")).toContain("Refused");
    expect(calls).toEqual([]);
  });
});
