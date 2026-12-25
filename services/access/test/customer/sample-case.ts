// A written case (case/1) for the tests of the page, without a database: the invented supplier, its claims and checks from
// the fixtures, and the scores the real code gives them. test/db/customer-cli.test.ts makes the page from a real one.

import { join } from "node:path";
import {
  type ChecksFile,
  type ClaimsFile,
  type CustomerFile,
  checksFile,
  claimsFile,
  customerFile,
  type ReadingFile,
  readingFile,
  type VersionFile,
} from "../../src/customer/forms.js";
import { type WrittenCase, writtenCase } from "../../src/customer/page.js";
import { type ClaimFact, type Said, score } from "../../src/customer/score.js";
import { FIXTURES, json, version, yaml } from "./sample.js";

export const customer = (): CustomerFile =>
  customerFile.parse(yaml(join(FIXTURES, "customer.yaml")));

type Change = {
  name?: string;
  /** How the case was started: "list" when it is left out. */
  mode?: string;
  version?: (v: VersionFile) => void;
  claims?: (f: ClaimsFile) => void;
  checks?: (f: ChecksFile) => void;
  /** The writer's file, handed in after the check. */
  reading?: (f: ReadingFile) => void;
  /** What the customer said about a signal or a rule. */
  told?: { key: string; answer: Said["said"]; text: string; test?: boolean };
  /** The state it stands in, over the one "after the score" of this sample. */
  state?: Partial<WrittenCase["states"][number]>;
  written?: (w: WrittenCase) => void;
};

export function sampleCase(change: Change = {}): WrittenCase {
  const file = version();
  change.version?.(file);
  const handed = claimsFile.parse(json("claims.json"));
  change.claims?.(handed);
  const looked = checksFile.parse(json("checks.json"));
  for (const c of looked.checks) c.verdict = "holds";
  // The guess is checked too: against the claim it rests on.
  looked.checks.push({ claim: 5, verdict: "holds", saw: "Sayfada adı geçen tek yönetici o." });
  change.checks?.(looked);
  const { ours, people } = customer();
  const by = `ours:${ours[0]?.id}`;
  const at = (minute: number) => `2026-12-25T08:${String(minute).padStart(2, "0")}:00.000000+00:00`;

  const none = { event: null, happened_on: null, value: null, basis: null, quote: null };
  const claims = handed.claims.map(({ key, source, ...c }, i) => ({
    ...none,
    ...c,
    ...{ id: key, no: i + 1, source_address: source?.address ?? null, read_at: c.read_at ?? null },
    ...{ source_title: source?.title ?? null, source_date: source?.date ?? null },
    ...{
      looked_at: c.looked_at ?? null,
      searched: c.searched ?? null,
      who: "agent:researcher",
      at: at(10),
    },
  }));
  const { told } = change;
  if (told)
    claims.push({
      ...none,
      ...{
        id: "told",
        no: claims.length + 1,
        question: told.key,
        mark: "sourced",
        value: told.answer,
      },
      ...{
        text: told.text,
        absent: false,
        test: told.test ?? false,
        looked_at: null,
        searched: null,
        read_at: null,
      },
      ...{ source_address: null, source_title: null, source_date: null },
      ...{ who: `theirs:${people[0]?.id}`, at: at(30) },
    });
  const checks = looked.checks.map((k) => ({
    ...{ claim_id: claims[k.claim - 1]?.id ?? "", verdict: k.verdict, saw: k.saw },
    ...{ who: "agent:checker", at: at(20) },
  }));

  const said: Said[] = [
    ...handed.signals.map((s) => ({
      ...{ ...s, claims: s.claims.map(String) },
      kind: "signal" as const,
      key: s.signal,
      said: s.answer,
    })),
    ...handed.stops.map((s) => ({
      ...{ ...s, claims: s.claims.map(String) },
      ...{ kind: "rule" as const, key: s.rule, said: s.answer },
    })),
  ];
  if (told) {
    const kind = file.team.stop_rules.some((r) => r.key === told.key) ? "rule" : "signal";
    said.push({ kind, key: told.key, said: told.answer, claims: ["told"], why: null });
  }
  const facts: ClaimFact[] = claims.map((c) => ({
    ...{ id: c.id, question: c.question, mark: c.mark, event: c.event ?? null, who: c.who },
    ...{
      value: c.value ?? null,
      happenedOn: c.happened_on ?? null,
      readOn: "2026-12-25",
      test: c.test,
      erased: false,
      place: "stands",
    },
    verdict: checks.findLast((k) => k.claim_id === c.id)?.verdict ?? null,
  }));
  const name = change.name ?? "Örnek Ambalaj";
  const s = score({
    ...{ version: file, versionDay: "2026-12-25", mode: change.mode ?? "list", day: "2026-12-25" },
    ...{ brand: { names: [name], address: null }, claims: facts, said },
  });
  const id = { score_id: "s1", who: "rule:score", at: at(31) };

  const w = writtenCase.parse({
    ...{ format: "case/1", customer: customer().id },
    versions: [{ id: "v1", n: 1, at: at(0), folder: "2026-12-25-1", file }],
    case: {
      ...{ id: "c1", no: 1, name, address: "https://www.ornek-ambalaj.example" },
      ...{ fields: { country: "Türkiye" }, mode: change.mode ?? "list", who: by, at: at(0) },
    },
    ...{ claims, checks },
    ties: handed.ties.map((t) => ({ from_claim: t.from, to_claim: `${t.to}`, kind: t.kind })),
    scores: [{ ...id, ...s, id: "s1", n: 1, version_id: "v1" }],
    answers: s.answers.map((a) => ({ ...id, ...a, held_back: a.heldBack })),
    answer_claims: s.answers.flatMap((a) => a.claims.map((c) => ({ ...id, ...a, claim_id: c }))),
    states: [
      {
        ...{ state: "new", kind: "new", next_step: "Kısa bakış yapılır", next_on: "2026-12-26" },
        ...{
          owner: "agent:researcher",
          result: null,
          stop_rule: null,
          claim_id: null,
          reason: null,
        },
        ...{ version_id: "v1", who: by, at: at(0), until: at(32) },
      },
      {
        ...{ state: "to_decide", kind: "waiting", next_step: "Müşteri karar verir" },
        ...{ next_on: "2027-01-01", owner: `theirs:${people[0]?.id}`, result: null, reason: null },
        ...{ stop_rule: s.stop?.rule ?? null, claim_id: s.stop?.claim ?? null, version_id: "v1" },
        ...{ who: "rule:flow", at: at(32), until: null, ...change.state },
      },
    ],
    log: [
      { who: by, at: at(0), act: "added", result: null, ms: null, cost_usd: null },
      ...[
        {
          ...{ who: "agent:researcher", at: at(10), result: "file/1", ms: 720_000 },
          ended_at: handed.work.ended_at,
        },
        {
          ...{ who: "agent:checker", at: at(20), result: "checks/2", ms: 360_000 },
          ended_at: looked.work.ended_at,
        },
      ].map((l) => ({ ...l, act: "handed_in", cost_usd: 0 })),
    ],
  });
  if (change.reading) {
    const lines = readingFile.parse(json("reading.json"));
    change.reading(lines);
    write(w, lines, at(33));
  }
  change.written?.(w);
  return w;
}

/**
 * The writer's lines in the written case, as the database keeps them: guesses that rest on claims. Half a minute later the
 * checker says of each that it holds.
 */
export function write(w: WrittenCase, { lines, work }: ReadingFile, at: string): void {
  const by = { who: "agent:writer", at };
  const like = w.claims.find((c) => c.mark === "guess");
  const [none, ids] = [w.claims.length, w.claims.map((c) => c.id)];
  w.log.push({
    ...by,
    act: "handed_in",
    result: "reading/1",
    ms: 240_000,
    cost_usd: 0,
    ended_at: work?.ended_at ?? null,
  });
  for (const [i, l] of lines.entries()) {
    const id = `w${none + i}`;
    const words = {
      ...{ id, question: `reading_${l.about}`, text: l.text, basis: l.because },
      ...{ profile_lines: l.profile ?? null, version_id: "v1" },
    };
    w.claims.push({ ...like, ...by, ...words, about_person: null } as (typeof w.claims)[number]);
    for (const no of l.claims)
      w.ties.push({ from_claim: id, to_claim: ids[no - 1] ?? "", kind: "rests_on" });
  }
  const checker = { who: "agent:checker", at: at.replace(":00.", ":30.") };
  const took = { ms: 60_000, cost_usd: 0, ended_at: work?.ended_at ?? null };
  w.log.push({ ...checker, ...took, act: "handed_in", result: "checks/1" });
  for (const { id } of w.claims.slice(none))
    w.checks.push({
      ...checker,
      claim_id: id,
      verdict: "holds",
      saw: "Dayandığı cümleden çıkıyor.",
    });
}
