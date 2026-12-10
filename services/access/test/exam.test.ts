// Task E6, the exam: pure parts. The folders never loaded, the leak guard, the question file, the
// score and the marking sheet. Made-up "Örnek" text only. The database parts are test/db/exam.ts.

import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readNeverLoad, underNeverLoad } from "../src/exam/folders.js";
import { findLeaks, findQuestionCopies, prepare, windowsOf } from "../src/exam/guard.js";
import { EXAM_MIX, mixProblems, readQuestionFile } from "../src/exam/questions.js";
import { aimFor, scoreExam as score } from "../src/exam/score.js";
import { readSheet, renderSheet } from "../src/exam/sheet.js";

const NEVER = readNeverLoad();
const AIMS = { score: 14, of: 20 };
const scoreExam = (rows: Parameters<typeof score>[0], aims = AIMS) => score(rows, aims);

describe("the folders the load never takes", () => {
  it("the real list names the exam folder and product/proof", () => {
    expect(NEVER).toEqual(expect.arrayContaining([["exam"], ["product", "proof"]]));
  });

  it.each([
    ["/a/b/exam/x.txt", "exam"],
    ["/a/b/Exam/x.txt", "exam"],
    ["/a/newworker-hq/product/proof/q.yaml", "product/proof"],
    ["/a/PRODUCT/Proof", "product/proof"],
  ])("%s is refused", (path, folder) => {
    expect(underNeverLoad(path, NEVER)).toBe(folder);
  });

  it.each(["/a/b/examples/x.txt", "/a/product/x/proof/q.yaml", "/a/b/exam.txt", "/a/b/c.txt"])(
    "%s is not",
    (path) => {
      expect(underNeverLoad(path, NEVER)).toBeNull();
    },
  );

  it("follows a link higher up even when the folder asked for does not exist yet", () => {
    const root = mkdtempSync(join(tmpdir(), "hq-never-"));
    mkdirSync(join(root, "notlar"));
    symlinkSync(join(root, "notlar"), join(root, "exam"));
    // <root>/exam is a link to <root>/notlar, which is not a never-load folder.
    expect(underNeverLoad(join(root, "exam", "runs"), NEVER)).toBeNull();
    // And a link into the exam folder is seen as the exam folder.
    mkdirSync(join(root, "gercek", "exam"), { recursive: true });
    symlinkSync(join(root, "gercek", "exam"), join(root, "kisa"));
    expect(underNeverLoad(join(root, "kisa", "runs"), NEVER)).toBe("exam");
  });

  it("follows a link before it looks at the names", () => {
    const root = mkdtempSync(join(tmpdir(), "hq-never-"));
    mkdirSync(join(root, "exam"));
    writeFileSync(join(root, "exam", "a.txt"), "Örnek");
    symlinkSync(join(root, "exam"), join(root, "gunluk"));
    expect(underNeverLoad(join(root, "gunluk", "a.txt"), NEVER)).toBe("exam");
  });
});

describe("the leak guard", () => {
  const answer = "Örnek Yapı A.Ş. 2026 yılında Ankara'da iki yeni depo açtı.";
  const leaks = (body: string, a = answer) =>
    findLeaks(prepare([{ id: "q1", answer: a }]), [{ id: "p1", body }]);

  it("finds a true answer in a passage word for word", () => {
    expect(leaks(`Notlar. ${answer} Başka bir cümle.`)).toHaveLength(1);
  });

  it("finds it through Turkish case, curly quotes, line breaks and a hyphen at a line break", () => {
    expect(leaks("ÖRNEK YAPI A.Ş. 2026 YILINDA ANKARA’DA İKİ YENİ DEPO AÇTI")).toHaveLength(1);
    expect(leaks("örnek yapı a.ş. 2026\nyılında   Ankara'da iki ye-\nni depo açtı")).toHaveLength(
      1,
    );
  });

  it("finds five words of it, not only all of it", () => {
    expect(
      leaks("Toplantıda şunu duyduk: yılında Ankara'da iki yeni depo, sonra kapandı."),
    ).toHaveLength(1);
  });

  it("does not find four words, or a passage that says something else", () => {
    expect(leaks("Ankara'da iki yeni depo.")).toEqual([]);
    expect(leaks("Örnek Yapı A.Ş. Konya'da bir fabrika kurdu.")).toEqual([]);
  });

  it("does not cut a word in half", () => {
    const five = "Örnek Yapı Anonim Şirketi kuruldu";
    expect(leaks("xörnek yapı anonim şirketi kuruldu", five)).toEqual([]);
    expect(leaks("örnek yapı anonim şirketi kurulduk", five)).toEqual([]);
    expect(leaks("örnek yapı anonim şirketi kuruldu", five)).toHaveLength(1);
  });

  it("an answer of fewer than five words cannot be tested, and the guard says so by having no window", () => {
    expect(windowsOf("Örnek A.Ş. iki")).toEqual([]);
  });

  it("folds I, İ, ı and i, and accents, to one letter", () => {
    const a = "Örnek şirketin İzmir deposu kapandı geçen yıl";
    expect(leaks("ORNEK SIRKETIN IZMIR DEPOSU KAPANDI GECEN YIL", a)).toHaveLength(1);
    expect(leaks("ÖRNEK ŞIRKETIN IZMIR DEPOSU KAPANDI GEÇEN YIL", a)).toHaveLength(1);
  });

  it("a passage that holds a question's own words is a copy of the exam", () => {
    const q = [{ id: "q1", body: "Örnek Yapı A.Ş. kaç depo açtı?" }];
    expect(
      findQuestionCopies(q, [{ id: "p1", body: "Not: ÖRNEK YAPI A.Ş. KAÇ DEPO AÇTI? Sonra." }]),
    ).toHaveLength(1);
    expect(findQuestionCopies(q, [{ id: "p1", body: "Örnek Yapı A.Ş. iki depo açtı." }])).toEqual(
      [],
    );
  });

  it("a question of fewer than 5 words only warns; one of 5 or more is a copy", () => {
    const text = "Depo nerede açılacak, henüz belli değil.";
    const short = findQuestionCopies(
      [{ id: "q1", body: "Depo nerede?" }],
      [{ id: "p1", body: text }],
    );
    expect(short).toMatchObject([{ short: true }]);
    const long = findQuestionCopies(
      [{ id: "q2", body: "Depo nerede açılacak, henüz belli mi?" }],
      [{ id: "p1", body: "Depo nerede açılacak, henüz belli mi? Evet." }],
    );
    expect(long).toMatchObject([{ short: false }]);
  });

  it("names the question and the passage", () => {
    expect(leaks(answer)[0]).toMatchObject({ question: "q1", passage: "p1" });
  });
});

describe("the question file", () => {
  const q = (kind: string, n: number) => ({
    question: `Örnek soru ${kind} ${n}?`,
    kind,
    true_answer: `Örnek cevap ${n}`,
    level: 2,
    asked_as: { level: 2, sections: ["B"] },
  });
  const file = (counts: Record<string, number>) => ({
    questions: Object.entries(counts).flatMap(([kind, n]) =>
      Array.from({ length: n }, (_, i) => q(kind, i)),
    ),
  });
  const yaml = (o: unknown) => JSON.stringify(o);

  it("reads the form", () => {
    const r = readQuestionFile(yaml(file({ lookup: 1 })));
    expect(r.ok && r.file.exam).toBe("brain");
    expect(r.ok && r.file.questions[0]).toMatchObject({ kind: "lookup", level: 2 });
  });

  it("refuses a key that is not in the form, a missing true answer and a level out of range", () => {
    const bad = (patch: Record<string, unknown>) =>
      readQuestionFile(yaml({ questions: [{ ...q("lookup", 1), ...patch }] }));
    expect(bad({ answer: "x" }).ok).toBe(false);
    expect(bad({ true_answer: "" }).ok).toBe(false);
    expect(bad({ level: 5 }).ok).toBe(false);
    expect(bad({ kind: "guess" }).ok).toBe(false);
    expect(bad({ asked_as: { level: 2 } }).ok).toBe(false);
    expect(readQuestionFile("questions: [").ok).toBe(false);
  });

  it("holds the spec's mix: 8, 4, 4, 2, 2", () => {
    expect(EXAM_MIX).toEqual({ lookup: 8, count: 4, across: 4, over_time: 2, refuse: 2 });
    const full = readQuestionFile(
      yaml(file({ lookup: 8, count: 4, across: 4, over_time: 2, refuse: 2 })),
    );
    expect(full.ok && mixProblems(full.file.questions)).toEqual([]);
    const short = readQuestionFile(
      yaml(file({ lookup: 8, count: 4, across: 4, over_time: 2, refuse: 1 })),
    );
    expect(short.ok && mixProblems(short.file.questions)).toEqual([
      "refuse: 1 questions, the exam needs 2",
    ]);
  });
});

describe("the score", () => {
  const m = (mark: "right" | "partly" | "wrong" | "missed" | null, o = {}) => ({
    mark,
    madeUp: false,
    leak: false,
    ...o,
  });
  const many = (n: number, row: ReturnType<typeof m>) => Array.from({ length: n }, () => row);

  it("Right 1, Partly half, Wrong and Missed 0", () => {
    const r = scoreExam([m("right"), m("partly"), m("wrong"), m("missed")]);
    expect(r.score).toBe(1.5);
    expect([r.right, r.partly, r.wrong, r.missed]).toEqual([1, 1, 1, 1]);
  });

  it("Partly is exactly half a Right: 10 Right and 8 Partly are 14", () => {
    expect(
      scoreExam([...many(10, m("right")), ...many(8, m("partly")), ...many(2, m("wrong"))]).score,
    ).toBe(14);
  });

  it("Missed is not Right", () => {
    expect(scoreExam(many(20, m("missed"))).score).toBe(0);
  });

  it("14 of 20 passes; 13.5 does not", () => {
    expect(aimFor(20, AIMS)).toBe(14);
    expect(aimFor(20, { score: 16, of: 20 })).toBe(16);
    expect(
      scoreExam(many(15, m("right")).concat(many(5, m("wrong"))), { score: 16, of: 20 }).passed,
    ).toBe(false);
    expect(scoreExam([...many(14, m("right")), ...many(6, m("wrong"))]).passed).toBe(true);
    const r = scoreExam([...many(13, m("right")), m("partly"), ...many(6, m("wrong"))]);
    expect(r.score).toBe(13.5);
    expect(r.passed).toBe(false);
    expect(r.failedBecause).toEqual(["score"]);
  });

  it("one made-up answer fails the exam, whatever the score", () => {
    const r = scoreExam([...many(19, m("right")), m("right", { madeUp: true })]);
    expect(r.score).toBe(20);
    expect(r.passed).toBe(false);
    expect(r.failedBecause).toEqual(["made_up"]);
  });

  it("one leak fails the exam, whatever the score", () => {
    const r = scoreExam([...many(19, m("right")), m("right", { leak: true })]);
    expect(r.passed).toBe(false);
    expect(r.failedBecause).toEqual(["leak"]);
  });

  it("an exam with an unmarked question is not complete, and does not pass", () => {
    const r = scoreExam([...many(19, m("right")), m(null)]);
    expect(r.complete).toBe(false);
    expect(r.passed).toBe(false);
  });
});

describe("the marking sheet", () => {
  const sheet = renderSheet({
    runId: "11111111-1111-4111-8111-111111111111",
    brain: "ornek-sirket",
    exam: "brain",
    startedAt: "2026-11-28T10:00:00Z",
    questions: [
      {
        n: 1,
        id: "22222222-2222-4222-8222-222222222222",
        kind: "lookup",
        question: 'Örnek "A.Ş." kaç depo açtı?\nİki mi?',
        trueAnswer: "İki depo: Ankara ve İzmir.",
        askerMaySee: "level 2 or lower, areas B",
        known: ["Örnek A.Ş. iki depo açtı."],
        thinking: "Belki üç: emin değilim.",
        found: true,
        facts: [
          { id: "f1", statement: "Örnek A.Ş. iki depo açtı.", date: "no date", quote: "iki depo" },
        ],
        passages: [
          { sentence: 0, recordTitle: "Örnek belge.pdf", quote: "iki depo açtı ve kapattı" },
        ],
        note: null,
      },
    ],
  });
  const fill = (mark: string, extra = "") =>
    sheet
      .replace('mark: ""', `mark: ${mark}`)
      .replace("made_up: false", `made_up: ${extra || "false"}`);

  it("shows the source of a passage sentence: the record's title and the exact quote (S1)", () => {
    expect(sheet).toContain("passages_used:");
    expect(sheet).toContain('source: "Örnek belge.pdf"');
    expect(sheet).toContain('quote: "iki depo açtı ve kapattı"');
  });

  it("is valid YAML that keeps every string as it was written", () => {
    const empty = readSheet(sheet);
    expect(empty).toMatchObject({ ok: false });
    const r = readSheet(fill("right"));
    expect(r).toEqual({
      ok: true,
      sheet: {
        runId: "11111111-1111-4111-8111-111111111111",
        brain: "ornek-sirket",
        rows: [
          {
            id: "22222222-2222-4222-8222-222222222222",
            mark: "right",
            madeUp: false,
            leak: false,
            why: null,
          },
        ],
      },
    });
  });

  it("shows Thinking apart and says it is not graded", () => {
    expect(sheet).toContain("thinking_not_graded");
    expect(sheet).toContain("Thinking is shown apart and is not graded");
  });

  it("refuses an empty mark, a mark that is not one of the four, and a made_up that is not true or false", () => {
    expect(readSheet(sheet).ok).toBe(false);
    expect(readSheet(fill("fine")).ok).toBe(false);
    expect(readSheet(fill("right", "maybe")).ok).toBe(false);
  });

  it("reads made_up and leak", () => {
    const r = readSheet(fill("wrong", "true").replace("leak: false", "leak: true"));
    expect(r.ok && r.sheet.rows[0]).toMatchObject({ madeUp: true, leak: true });
  });
});

describe("no worker tool reads the exam's questions", () => {
  const SRC = join(import.meta.dirname, "..", "src");
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? files(join(dir, e.name))
        : e.name.endsWith(".ts")
          ? [join(dir, e.name)]
          : [],
    );

  it("nothing in src/work or src/model names an exam table or the exam's data module", () => {
    const hits = [...files(join(SRC, "work")), ...files(join(SRC, "model"))].filter((f) =>
      /exam_question|exam_run|exam_mark|createExamData|data\/exam|exam\/|true_answer/.test(
        // Comments may name a table; only code counts.
        readFileSync(f, "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/^\s*\/\/.*$/gm, ""),
      ),
    );
    expect(hits).toEqual([]);
  });

  it("no function of the Data object, whatever its name, reads the exam's tables", () => {
    // A worker tool reaches only what createData builds. Every file of src/data except the ones
    // that belong to the exam and its samples is read as text, so a function named anything at all
    // that touches exam_question, exam_run, exam_mark or the true answers is found.
    const dir = join(SRC, "data");
    // results.ts writes measure_result, which names the exam run it counts (exam_run_id). Like the
    // exam's own files it is not built into createData: the last line holds that for all of them.
    const own = new Set(["exam.ts", "exam-samples.ts", "exam-score.ts", "results.ts"]);
    const hits = files(dir)
      .filter((f) => !own.has(f.slice(dir.length + 1)))
      .filter((f) =>
        // Comments may name a table; only code counts.
        /exam_question|exam_run|exam_mark|true_answer|true_by|createExamData|createSampleData|\.\/exam/.test(
          readFileSync(f, "utf8")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/^\s*\/\/.*$/gm, ""),
        ),
      );
    expect(hits).toEqual([]);
    expect(readFileSync(join(dir, "index.ts"), "utf8")).not.toMatch(/from "\.\/(exam|results)/);
  });
});
