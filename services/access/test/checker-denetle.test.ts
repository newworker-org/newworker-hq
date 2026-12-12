// R4.1: the second reader's new parts. By code: a page dated before "this company since" breaks every draft of it.
// For the model: the Brain's subject in the data block, "about_subject" on each fact, and the two new reasons
// (another company, a target told as a fact). Made-up "Örnek" texts only. No database.

import { describe, expect, it } from "vitest";
import type { DraftRow, DraftView } from "../src/data/checks.js";
import {
  BROKEN_WORDS,
  beforeSince,
  CODE_BROKEN_WORDS,
  itemOf,
  parseAnswer,
  requestText,
} from "../src/work/checker.js";

const body =
  "Örnek Holding'in kardeş markası Örnek Kahve 2024'te 120 şubeye ulaştı. Örnek Franchise 2027'de 100 şubeye ulaşmayı hedefliyor.";
const draft = (id: string, quote: string, thing: string | null): DraftRow => ({
  id,
  task_id: "t",
  kind: "fact",
  short: "k",
  body: "b",
  passage_id: "p",
  true_from: null,
  thing,
  about_id: thing === null ? null : `${id}-thing`,
  created_at: "2026-12-11T00:00:00.000000",
  quote,
});
const subject = {
  name: "Örnek Franchise A.Ş.",
  legal_name: "Örnek Franchise Anonim Şirketi",
  unit: "network",
  since: "2019-03-01",
};
const viewOf = (date: string | null, s: DraftView["subject"] = subject): DraftView => ({
  record: { title: "Örnek sayfa", date, page_date: date, kind: "web" },
  subject: s,
  passages: [{ id: "p", page: 1, body, context: null }],
  drafts: [],
});

describe("the second reader's first tier, by code: before 'this company since'", () => {
  it("breaks a page dated before the company began, with code's own words", () => {
    expect(beforeSince(viewOf("2018-12-31"))).toBe(CODE_BROKEN_WORDS.before_since);
  });
  it("lets a page on or after it, an undated page, and a Brain with no 'since' through", () => {
    expect(beforeSince(viewOf("2019-03-01"))).toBeNull();
    expect(beforeSince(viewOf("2025-06-01"))).toBeNull();
    expect(beforeSince(viewOf(null))).toBeNull();
    expect(beforeSince(viewOf("2010-01-01", { ...subject, since: null }))).toBeNull();
    expect(beforeSince(viewOf("2010-01-01", null))).toBeNull();
  });
  it("judges only a web page by the day it states: a person's file, or a day taken from a file, is not judged", () => {
    const old = viewOf("2010-01-01");
    const file = {
      ...old,
      record: { title: "Örnek dosya", date: "2010-01-01", page_date: "2010-01-01", kind: "file" },
    };
    const fileDay = {
      ...old,
      record: { title: "Örnek sayfa", date: "2010-01-01", page_date: null, kind: "web" },
    };
    expect(beforeSince(file)).toBeNull();
    expect(beforeSince(fileDay)).toBeNull();
  });
});

describe("the model's tier: who the Brain is about", () => {
  it("marks a fact about the company itself, or about no thing, as about the subject; a fact about another thing is not", () => {
    const view = viewOf("2025-01-01");
    const onSelf = itemOf(view, draft("a", "120 şubeye ulaştı", null));
    const onName = itemOf(view, draft("b", "100 şubeye ulaşmayı hedefliyor", "Örnek Franchise"));
    const onOther = itemOf(view, draft("c", "kardeş markası Örnek Kahve", "Örnek Kahve"));
    for (const i of [onSelf, onName, onOther]) if (typeof i === "string") throw new Error(i);
    expect((onSelf as { about_subject: boolean }).about_subject).toBe(true);
    expect((onName as { about_subject: boolean }).about_subject).toBe(true);
    expect((onOther as { about_subject: boolean }).about_subject).toBe(false);
  });
  it("a sector Brain has no subject: no fact is about it, and the data block says null", () => {
    const view = viewOf("2025-01-01", null);
    const item = itemOf(view, draft("a", "120 şubeye ulaştı", null));
    if (typeof item === "string") throw new Error(item);
    expect(item.about_subject).toBe(false);
    expect(requestText(view.record, [item], view.subject)).toContain('"subject":null');
  });
  it("tells the model the name, the legal name and the unit, never the date, inside the data block", () => {
    const view = viewOf("2025-01-01");
    const item = itemOf(view, draft("a", "120 şubeye ulaştı", null));
    if (typeof item === "string") throw new Error(item);
    const text = requestText(view.record, [item], view.subject);
    const json = JSON.parse(text.slice(text.indexOf("<data>") + 7, text.indexOf("</data>")));
    expect(json.subject).toEqual({
      name: "Örnek Franchise A.Ş.",
      legal_name: "Örnek Franchise Anonim Şirketi",
      unit: "network",
    });
    expect(json.facts[0].about_subject).toBe(true);
  });
});

describe("the answer: the two new reasons", () => {
  it("keeps 'other_company' and 'target_as_fact' with their words", () => {
    const parsed = parseAnswer(
      JSON.stringify({
        verdicts: [
          { id: "a", verdict: "broken", reason: "other_company", note: "the sister brand" },
          { id: "b", verdict: "broken", reason: "target_as_fact" },
        ],
      }),
      new Set(["a", "b"]),
    );
    expect(parsed?.verdicts.map((v) => v.reason)).toEqual([
      `${BROKEN_WORDS.other_company} The model says: the sister brand`,
      BROKEN_WORDS.target_as_fact,
    ]);
  });
  it("never takes code's own reason from the model", () => {
    const parsed = parseAnswer(
      JSON.stringify({ verdicts: [{ id: "a", verdict: "broken", reason: "before_since" }] }),
      new Set(["a"]),
    );
    expect(parsed?.verdicts).toEqual([]);
    expect(parsed?.malformed).toBe(1);
  });
});
