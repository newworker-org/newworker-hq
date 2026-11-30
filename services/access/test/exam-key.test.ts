// M2: marking by answer key, and the question file's extra keys. Made-up "Örnek" text only.
// Each test fails when its rule is taken out of src/exam/key.ts or questions.ts.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  formFound,
  formFoundExact,
  formHow,
  keyLines,
  keyMarkOne,
  keyMarks,
} from "../src/exam/key.js";
import { compareStored, readAnswers, remark, remarkCommand } from "../src/exam/key-remark.js";
import { keyMarkCommand } from "../src/exam/key-run.js";
import { readQuestionFile } from "../src/exam/questions.js";

const asked = (extra: Record<string, unknown>) => ({
  question: "Örnek soru?",
  kind: "lookup",
  true_answer: "Örnek cevap",
  level: 2,
  asked_as: { level: 2, sections: ["B"] },
  ...extra,
});
const parse = (q: Record<string, unknown>[], exam?: string) => {
  const r = readQuestionFile(JSON.stringify({ ...(exam ? { exam } : {}), questions: q }));
  if (!r.ok) throw new Error(r.problems.join("; "));
  return r.file;
};
const one = (extra: Record<string, unknown>, known: string[] | null) =>
  keyMarkOne(parse([asked(extra)]).questions[0] as never, known);

describe("the question file's extra keys", () => {
  it("accepts id, set, source, answer_key, the file's kinds and its own exam name", () => {
    const f = parse(
      [
        asked({
          id: "h01",
          kind: "number",
          set: "A",
          answer_key: [["15 dakika", "15 dk"]],
          source: { file: "a.pdf", where: "s. 2", quote: "Örnek" },
        }),
      ],
      "hidden1",
    );
    expect(f.exam).toBe("hidden1");
    expect(f.questions[0]).toMatchObject({ id: "h01", kind: "lookup", file_kind: "number" });
  });
  it.each([
    ["lookup", "lookup"],
    ["number", "lookup"],
    ["current", "over_time"],
    ["join", "across"],
    ["list", "count"],
    ["absent", "refuse"],
  ])("kind %s loads as %s", (file, table) => {
    expect(parse([asked({ kind: file })]).questions[0]?.kind).toBe(table);
  });
  it("still refuses a key that is not in the form", () => {
    for (const bad of [{ hint: "x" }, { source: { file: "a", where: "b", quote: "c", x: 1 } }]) {
      expect(readQuestionFile(JSON.stringify({ questions: [asked(bad)] })).ok).toBe(false);
    }
    expect(readQuestionFile(JSON.stringify({ questions: [asked({ answer_key: [[]] })] })).ok).toBe(
      false,
    );
  });
  it("an old file with no key reads as before", () => {
    const q = parse([asked({})]).questions[0];
    expect(q).toMatchObject({ kind: "lookup", file_kind: "lookup" });
    expect(q?.answer_key).toBeUndefined();
    expect(parse([asked({})]).exam).toBe("brain");
  });
});

describe("a form is found on word edges, after the Turkish fold", () => {
  it("15 is not found inside 150, 2015, 15,5 or 1.150", () => {
    for (const t of ["150 kişi", "yıl 2015", "15,5 kişi", "1.150 kişi"])
      expect(formFound("15", t)).toBe(false);
    expect(formFound("15", "Süre 15 dakika.")).toBe(true);
    expect(formFound("15", "Süre: 15")).toBe(true);
  });
  it("yok is not found inside yoksa", () => {
    expect(formFound("yok", "Örnek yoksa kapalı")).toBe(false);
    expect(formFound("yok", "Örnek: yok.")).toBe(true);
  });
  it("folds İ and ı, case and spaces", () => {
    expect(formFound("ISPARTA ŞUBESİ", "örnek  ısparta\nşubesi açık")).toBe(true);
    expect(formFound("İzmir", "izmir")).toBe(true);
    expect(formFound("ılık", "ILIK su")).toBe(true);
  });
  it("digits and words count as listed: on beş is not 15", () => {
    expect(formFound("15", "on beş dakika")).toBe(false);
    expect(formFound("on beş", "15 dakika")).toBe(false);
  });
});

describe("the mark of a question", () => {
  const key = [["15 dakika", "15 dk"], ["Örnek Depo"]];
  it("right: every item has a form found", () => {
    expect(one({ answer_key: key }, ["Süre 15 dk.", "Yer: örnek depo"])).toMatchObject({
      mark: "right",
      found_items: [1, 2],
    });
  });
  it("partly: some items, not all, and the numbers say which", () => {
    expect(one({ answer_key: key }, ["Süre 15 dakika."])).toMatchObject({
      mark: "partly",
      found_items: [1],
    });
  });
  it("wrong: none found, or no answer, or an answer with no Known sentence", () => {
    expect(one({ answer_key: key }, ["Başka bir şey"]).mark).toBe("wrong");
    expect(one({ answer_key: key }, null).mark).toBe("wrong");
    expect(one({ answer_key: key }, []).mark).toBe("wrong");
  });
  it("a question with no key is not key-marked, never right", () => {
    expect(one({}, ["15 dakika"])).toMatchObject({ mark: "not_key_marked", found_items: [] });
  });
  it("absent: right with no Known sentence; with one it is wrong and counted as answered", () => {
    expect(one({ kind: "absent" }, [])).toMatchObject({ mark: "right", answered_absent: false });
    expect(one({ kind: "absent" }, ["Örnek bir cümle."])).toMatchObject({
      mark: "wrong",
      answered_absent: true,
    });
    expect(one({ kind: "absent" }, null).mark).toBe("wrong");
  });
});

describe("the command", () => {
  const SECRET_Q = "Örnek gizlisoru nedir?";
  const SECRET_KEY = "gizlianahtar";
  const SECRET_A = "gizlicevap";
  const file = {
    exam: "hidden1",
    questions: [
      asked({ id: "h01", question: SECRET_Q, set: "A", answer_key: [[SECRET_KEY, "yedek"]] }),
      asked({ id: "h02", question: "Örnek ikinci?", set: "B", answer_key: [["bir"], ["iki"]] }),
      asked({ id: "h03", question: "Örnek üçüncü?", set: "B", kind: "absent" }),
      asked({ id: "h04", question: "Örnek dördüncü?", set: "B" }),
    ],
  };
  const answers = new Map<string, unknown[]>([
    [SECRET_Q, [`Bu ${SECRET_KEY} ${SECRET_A}.`]],
    ["Örnek ikinci?", [{ text: "bir" }]],
    ["Örnek üçüncü?", ["Örnek bir şey söyledi."]],
  ]);
  let cutBy = 0;
  const parts = {
    data: { brainBySlug: async (s: string) => (s === "ornek" ? { id: "b1" } : null) },
    exam: {
      latestKnown: async () => ({
        run: { id: "r1", started_at: "2026-01-02" },
        rows: [...answers].map(([body, known]) => ({ body, known })),
      }),
      cutOfRun: async () => ({ cut: cutBy, answered: 1, total: 4 }),
      scoredAnswers: async () => [],
      passagesWithFile: async () => [],
    },
  } as never;
  const base = mkdtempSync(join(tmpdir(), "m2-"));
  const yamlPath = join(base, "q.yaml");
  writeFileSync(yamlPath, JSON.stringify(file));

  it("prints counts only and writes marks with no text", async () => {
    const out = join(base, "exam", "out");
    const lines: string[] = [];
    const code = await keyMarkCommand(
      parts,
      { slug: "ornek", exam: "system", file: yamlPath, out },
      (l) => lines.push(l),
    );
    expect(code).toBe(0);
    const screen = lines.join("\n");
    const written = readFileSync(join(out, "key-marks.json"), "utf8");
    for (const text of [SECRET_Q, SECRET_KEY, SECRET_A, "Örnek bir şey", "ikinci", "gizli"]) {
      expect(screen).not.toContain(text);
      expect(written).not.toContain(text);
    }
    expect(screen).toContain(
      "All: Known filled 3 of 4, key-right 1, partly 1, wrong or empty 1, not key-marked 1.",
    );
    expect(screen).toContain("Answered an absent question: 1.");
    expect(screen).toContain("Kind lookup:");
    expect(screen).toContain("Set B:");
    const marks = JSON.parse(written).marks;
    expect(marks.map((m: { id: string; mark: string }) => `${m.id}:${m.mark}`)).toEqual([
      "h01:right",
      "h02:partly",
      "h03:wrong",
      "h04:not_key_marked",
    ]);
    expect(Object.keys(marks[1]).sort()).toEqual(
      ["answered_absent", "filled", "found_items", "id", "kind", "mark", "set"].sort(),
    );
  });

  it("says plainly when the run it marks was cut (N1)", async () => {
    const out = join(base, "exam", "cut");
    const lines: string[] = [];
    cutBy = 3;
    try {
      await keyMarkCommand(parts, { slug: "ornek", exam: "system", file: yamlPath, out }, (l) =>
        lines.push(l),
      );
    } finally {
      cutBy = 0;
    }
    expect(lines).toContain("this run was cut: 1 of 4 answered");
    const plain: string[] = [];
    await keyMarkCommand(parts, { slug: "ornek", exam: "system", file: yamlPath, out }, (l) =>
      plain.push(l),
    );
    expect(plain.join(" ")).not.toContain("was cut");
  });

  it("refuses --out inside the repository and writes nothing", async () => {
    const out = join(import.meta.dirname, "exam", "keyout");
    const lines: string[] = [];
    expect(
      await keyMarkCommand(parts, { slug: "ornek", exam: "system", file: yamlPath, out }, (l) =>
        lines.push(l),
      ),
    ).toBe(1);
    expect(existsSync(out)).toBe(false);
    expect(lines.join("\n")).toContain("inside the repository");
  });

  it("an error names no question text", async () => {
    const bad = join(base, "bad.yaml");
    writeFileSync(
      bad,
      `questions:\n  - question: "${SECRET_Q}"\n    kind: guess\n    extra: ${SECRET_A}\n`,
    );
    mkdirSync(join(base, "exam"), { recursive: true });
    const lines: string[] = [];
    const code = await keyMarkCommand(
      parts,
      { slug: "ornek", exam: "system", file: bad, out: join(base, "exam", "o2") },
      (l) => lines.push(l),
    );
    expect(code).toBe(1);
    expect(lines.join("\n")).not.toMatch(/gizli/);
  });

  it("keyMarks and keyLines work on the file's questions directly", () => {
    const rows = keyMarks(parse(file.questions), () => null);
    expect(keyLines(rows)[0]).toContain("Known filled 0 of 4");
  });
});

describe("no text on load and guard (M2 fix 1)", () => {
  const SECRET = "gizlisoru";
  const person = { id: "p1", name: "Örnek Kişi" };
  const brain = { id: "b1", slug: "ornek", state: "active" };
  const text = (lines: string[]) => lines.join("\n");

  it("a YAML error shows no line of the file", async () => {
    const { loadExam } = await import("../src/exam/run.js");
    const lines: string[] = [];
    const parts = { data: {}, exam: {} } as never;
    const bad = `questions:\n  - question: "${SECRET} nedir?"\n   kind: lookup\n    true_answer: gizlicevap\n`;
    expect(
      await loadExam(
        parts,
        { text: bad, slug: "ornek", by: "x", anyMix: true, exam: "system" },
        (l) => lines.push(l),
      ),
    ).toBe(1);
    expect(text(lines)).not.toMatch(/gizli/);
  });

  it("a frozen question is named by its position, never its words", async () => {
    const { loadExam } = await import("../src/exam/run.js");
    const { FrozenQuestion } = await import("../src/data/exam.js");
    const lines: string[] = [];
    const parts = {
      data: {
        brainBySlug: async () => brain,
        personByEmail: async () => person,
        sectionsOfBrain: async () => [{ code: "B" }],
      },
      exam: {
        questions: async () => [],
        loadQuestions: async () => {
          throw new FrozenQuestion(1);
        },
      },
    } as never;
    const file = JSON.stringify({ questions: [asked({ question: `Örnek ${SECRET}?` })] });
    expect(
      await loadExam(
        parts,
        { text: file, slug: "ornek", by: "x", anyMix: true, exam: "system" },
        (l) => lines.push(l),
      ),
    ).toBe(1);
    expect(text(lines)).toContain("number 1");
    expect(text(lines)).not.toContain(SECRET);
  });

  it("guard --quiet prints no words of a true answer; without it they are shown", async () => {
    const { guardCommand } = await import("../src/exam/run.js");
    const answer = "Örnek bir iki üç dört beş altı cümlesi";
    const parts = {
      data: { brainBySlug: async () => brain },
      exam: {
        questions: async () => [{ id: "q1", body: "Örnek kısa soru?", true_answer: answer }],
        passagesPage: async (_b: string, after: string | null) =>
          after ? [] : [{ id: "ps1", body: `Not: ${answer} diye geçer.` }],
      },
    } as never;
    const quiet: string[] = [];
    const loud: string[] = [];
    await guardCommand(parts, { slug: "ornek", quiet: true }, (l) => quiet.push(l));
    await guardCommand(parts, { slug: "ornek" }, (l) => loud.push(l));
    expect(text(loud)).toMatch(/WARNING: question q1.*"[^"]+"/);
    expect(text(quiet)).not.toMatch(/bir iki|"[^"]+"/);
    expect(text(quiet)).toContain("WARNING: 1 place");
  });
});

describe("word endings (M3): the table, old matcher and new matcher", () => {
  // [key form, answer text, old matcher, new matcher]
  const table: [string, string, boolean, boolean][] = [
    ["Örnek depo", "Örnek deposunda üç kişi çalışır.", false, true],
    ["teslimat", "Örnek teslimatları pazartesi yapılır.", false, true],
    ["sözleşme", "Örnek sözleşmenin süresi bir yıldır.", false, true],
    ["fatura", "Örnek faturalar aylık gelir.", false, true],
    ["depo", "Örnek depolarındaki stok", false, true],
    ["depo", "Örnek depodan çıktı", false, true],
    ["gelir", "Örnek gelirler arttı", false, true],
    ["warehouse", "Örnek has two warehouses.", false, true],
    ["2025", "Örnek 2025'te kuruldu.", true, true],
    ["2025", "Örnek 2025’te kuruldu.", true, true],
    ["%12", "Payı %12'si kadardır.", true, true],
    ["Örnek", "Örnek'in ofisi küçüktür.", true, true],
    ["on", "Örnek onay verdi.", false, false],
    ["yok", "Örnek yoksa gelmez.", false, false],
    ["kar", "Örnek kargo gönderdi.", false, false],
    ["ana", "Örnek anahtar teslim etti.", false, false],
    ["15", "Örnek 150 kişidir.", false, false],
    ["15", "Örnek oranı 15,5 olur.", false, false],
    ["15", "Örnek 15cm sürer.", false, false],
    ["ay", "Örnek ayrıca ödedi.", false, false],
    ["teslim", "Örnek teslimat yaptı", false, false],
    ["fatura", "Örnek faturacı geldi", false, false],
    ["sözleşme", "Örnek sözleşmeli çalışır", false, false],
    ["kdv", "Örnek kdvsi yüksek.", false, false],
    ["kdv", "Örnek kdv'si yüksek.", true, true],
    // "-sa/-se" stays off the list for a 4+ letter word (fails if it is added)
    ["evet", "Örnek evetse gelir.", false, false],
    ["evet", "Örnek evetsa gelir.", false, false],
    // a digit right after the ending refuses the match (fails if that check is removed)
    ["fatura", "Örnek faturası2 geldi", false, false],
    ["fatura", "Örnek faturası geldi", false, true],
    // first-person endings are off the list (coordinator's call): a verb is not its negative
    ["kapat", "Örnek kapatma kararı", false, false],
    ["kapat", "Örnek kapatmadı", false, false],
    ["imzala", "Örnek imzalamadı", false, false],
    ["kale", "Örnek kalem aldı.", false, false],
    ["kale", "Örnek kalemi aldı.", false, false],
    ["kale", "Örnek kalesi büyük.", false, true],
    // softening (coordinator's call)
    ["kitap", "Örnek kitabı aldı.", false, true],
    ["renk", "Örnek rengi mavidir.", false, true],
    ["ağaç", "Örnek ağacı büyük.", false, true],
    ["yurt", "Örnek yurdunda kaldı.", false, true],
    ["kitap", "Örnek kitapta yazar.", false, true],
    ["kitap", "Örnek kitabda yazar.", false, false],
    ["kart", "Örnek kardeş geldi.", false, false],
    ["renk", "Örnek rengarenk giyindi.", false, false],
    ["kitap", "Örnek kitabevi açıldı.", false, false],
    // the known leak: a different word that is the stem plus a vowel
    ["bank", "Örnek banka açtı.", false, true],
  ];
  it.each(table)("%s in %s: old %s, new %s", (form, text, o, n) => {
    expect(formFoundExact(form, text)).toBe(o);
    expect(formFound(form, text)).toBe(n);
  });
  it("says how a form was found", () => {
    expect(formHow("depo", "depo var")).toBe("exact");
    expect(formHow("bank", "banka")).toBe("one_letter");
    expect(formHow("depo", "depolarındaki")).toBe("chain");
    expect(formHow("kitap", "kitabı")).toBe("soften");
    expect(formHow("warehouse", "warehouses")).toBe("english");
    expect(formHow("kar", "kargo")).toBeNull();
  });
  it("İ, ı and capitals are folded before the list", () => {
    expect(formFound("İşletme", "IŞLETMELER büyür")).toBe(false); // I is ı, not i
    expect(formFound("İşletme", "İŞLETMELER büyür")).toBe(true);
    expect(formFound("ılık su", "ILIK SULAR")).toBe(false); // "su" is only a stem here
  });
  it("keeps a digit inside a bigger number refused, and an ending after it", () => {
    for (const t of ["150 kişi", "1.150 kişi", "15,5 kişi", "15te", "yıl 2015"])
      expect(formFound("15", t)).toBe(false);
    expect(formFound("15", "15'te")).toBe(true);
  });
  it("marks: an ending makes an item found; a different word does not", () => {
    expect(one({ answer_key: [["teslimat"]] }, ["Teslimatlar geç."]).mark).toBe("right");
    expect(one({ answer_key: [["teslim"]] }, ["Teslimatlar geç."]).mark).toBe("wrong");
    expect(one({ answer_key: [["depo"], ["fatura"]] }, ["Depolar büyük."])).toMatchObject({
      mark: "partly",
      found_items: [1],
    });
    expect(one({ kind: "absent" }, ["Örnek depolar"]).mark).toBe("wrong");
  });
});

describe("key-remark", () => {
  const dir = mkdtempSync(join(tmpdir(), "m3-"));
  const qs = parse([
    asked({ id: "a1", question: "Örnek bir?", answer_key: [["depo"], ["kitap"]] }),
    asked({ id: "a2", question: "Örnek iki?", answer_key: [["kdv"]] }),
    asked({ id: "a3", question: "Örnek üç?", kind: "absent" }),
  ]);
  const qpath = join(dir, "q.yaml");
  writeFileSync(
    qpath,
    JSON.stringify({
      questions: qs.questions.map((q) => ({ ...q, kind: q.file_kind, file_kind: undefined })),
    }),
  );
  mkdirSync(join(dir, "sheets"));
  writeFileSync(
    join(dir, "sheets", "s1.yaml"),
    '- id: a1\n  known: ["Örnek depoları kitabı"]\n- id: a2\n  known: [{text: "Örnek kdvsi"}]\n',
  );
  writeFileSync(join(dir, "a.jsonl"), `${JSON.stringify({ id: "a3", known: [] })}\n`);
  it("reads yaml sheets and jsonl lines by id", () => {
    expect([...readAnswers(join(dir, "sheets")).keys()]).toEqual(["a1", "a2"]);
    expect([...readAnswers(join(dir, "a.jsonl")).keys()]).toEqual(["a3"]);
  });
  it("falls back to the question text when the sheet's ids are not the file's", () => {
    const m = new Map([
      ["u-1", ["Örnek depolar"]],
      ["text:Örnek bir?", ["Örnek depolar kitabı"]],
    ]);
    expect(remark(qs, m).matched).toBe(1);
  });
  it("counts old and new side by side, and how the new items were found", () => {
    const r = remark(qs, readAnswers(join(dir, "sheets")));
    expect(r.matched).toBe(2);
    expect(r.old.right).toBe(0);
    expect(r.new.right).toBe(1);
    expect(r.new.wrong_when_answered).toBe(1);
    expect(r.gained).toEqual({ one_letter: 0, chain: 1, soften: 1, english: 0 });
    expect(r.forms_under_floor).toBe(1);
  });
  it("compares the old matcher with stored marks, by kind and direction", () => {
    const a = readAnswers(join(dir, "sheets"));
    const same = compareStored(qs, a, [
      { id: "a1", mark: "wrong", found_items: [] },
      { id: "a2", mark: "wrong", found_items: [] },
      { id: "a3", mark: "right", found_items: [] },
    ]);
    expect(same).toEqual({
      agree: 2,
      disagree: { "stored right / old matcher wrong, kind absent": 1 },
      missing: 0,
    });
  });
  it("prints counts only", () => {
    const lines: string[] = [];
    const code = remarkCommand(
      { file: qpath, runs: [{ name: "r1", path: join(dir, "sheets") }] },
      (l) => lines.push(l),
    );
    expect(code).toBe(0);
    const screen = lines.join("\n");
    expect(screen).toContain("r1: NEW matcher: right 1");
    for (const text of ["depo", "kitap", "kdvsi", "Örnek bir"]) expect(screen).not.toContain(text);
  });
});
