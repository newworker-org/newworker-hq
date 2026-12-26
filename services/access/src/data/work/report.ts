// The report of a case: a document in parts, made from what stands in the database and nothing else. The answer comes
// first, every line that states a fact carries the numbers of its findings, and what fell in its check is left out.

import { askedOf, isAsked } from "../../customer/forms.js";
import { MEANS } from "../../customer/reading.js";
import { WORDS } from "../../customer/work/words.js";
import { adviceOf, briefOf, claimsShown, hasReport, scoreFace } from "./case.js";
import { FACE } from "./faces.js";
import { type CaseRow, type ClaimRow, type Face, factsOf, holds } from "./facts.js";
import { refOf, type Team } from "./teams.js";
import { rowsOf, WorkRefused, type WorkTx } from "./tx.js";

/** A finding with a day stands in its part's table: three of them are a story, one is a sentence. */
const TABLE_FROM = 3;
const inTurkish = (day: string | null) => (day ? day.split("-").reverse().join(".") : "");

/** Other companies, one row each: what is known of it, since when, and where it stands. */
function sideBySide(claims: readonly ClaimRow[], day: (d: string | null) => string) {
  const names = [...new Set(claims.map((c) => c.value ?? ""))];
  return {
    head: ["Şirket", "Ne yapıyor", "Tarih", "Kaynak"],
    rows: names.map((name) => {
      const mine = claims.filter((c) => c.value === name);
      return [
        name,
        mine.map((c) => c.text).join(" "),
        mine.map((c) => day(c.happened_on ?? c.source_date)).find((d) => d !== "") ?? "",
        mine.map((c) => c.no).join(", "),
      ];
    }),
  };
}

export async function reportOf(tx: WorkTx, team: Team, row: CaseRow) {
  const f = await factsOf(tx, team, row);
  if (!hasReport(f)) throw new WorkRefused("not_found");
  const file = team.file.team;
  const score = f.scores.findLast((z) => z.stage === "file");
  const brief = briefOf(f);
  const stands = f.claims.filter(
    (c) => c.verdict !== "does_not_hold" && c.verdict !== "cannot_open",
  );
  const partOf = new Map(file.questions.map((q) => [q.key, q.part]));
  const line = (c: ClaimRow) => ({ text: c.text, claims: [c.no], mark: c.mark });
  /** The questions about other companies: their claims stand side by side, one row for each company. */
  const compared = new Set(file.questions.filter((q) => q.compares).map((q) => q.key));
  const events = new Map(file.events.map((e) => [e.key, e.name]));

  const parts = file.file_parts.flatMap((p) => {
    const mine = stands.filter((c) => partOf.get(c.question) === p.key);
    const lead = f.reading.get(p.key);
    const means = f.reading.get(MEANS + p.key)?.text ?? null;
    if (mine.length === 0 && !lead) return [];
    const dated = mine
      .filter((c) => c.happened_on !== null && holds(c))
      .toSorted((a, b) => (b.happened_on ?? "").localeCompare(a.happened_on ?? ""));
    const beside = mine.filter((c) => compared.has(c.question) && c.value !== null && holds(c));
    const isBeside = new Set(beside.map((c) => c.value)).size >= 2;
    const isTable = !isBeside && dated.length >= TABLE_FROM;
    const inTable = isBeside ? beside : isTable ? dated : [];
    return [
      {
        ...{ key: p.key, name: p.name, lead: lead?.text ?? null, means },
        lines: mine.filter((c) => !inTable.includes(c)).map(line),
        table: isBeside
          ? sideBySide(beside, inTurkish)
          : isTable
            ? {
                head: ["Tarih", "Olay", "Ne oldu", "Kaynak"],
                rows: dated.map((c) => [
                  inTurkish(c.happened_on),
                  events.get(c.event ?? "") ?? "",
                  c.text,
                  `${c.no}`,
                ]),
              }
            : null,
      },
    ];
  });
  if (brief.against)
    parts.push({
      ...{ key: "karsi_gorus", name: "Karşı görüş", lead: null, means: null, table: null },
      lines: [{ ...brief.against, mark: "guess" }],
    });
  const open = stands.filter((c) => c.mark === "unknown");
  if (open.length > 0 || brief.unknown)
    parts.push({
      ...{ key: "bilinmeyenler", name: "Bilinmeyenler", means: null, table: null },
      lead: brief.unknown
        ? `${brief.unknown.text}${brief.unknown.points ? ` (${brief.unknown.points} puan)` : ""}`
        : null,
      lines: open.map(line),
    });

  const runs = await rowsOf<{
    no: number;
    cost: number;
    ms: number | null;
    version: number;
    ended: string;
  }>(
    tx,
    `select r.no, v.n as version, coalesce(r.ended_at, r.at) as ended, (extract(epoch from r.ended_at - r.started_at) * 1000)::bigint as ms,
            (select coalesce(sum(s.cost_usd), 0)::float8 from case_step s where s.run_id = r.id) as cost
       from case_run r join team_version v on v.id = r.version_id where r.case_id = $1 and r.started_at is not null order by r.at`,
    [row.id],
  );
  const last = runs.at(-1);
  const asked = askedOf(file).filter((q) => isAsked(q.depth, "standard"));
  const sourced = f.every.filter((c) => c.mark === "sourced");
  const read = new Set(
    f.pages.filter((p) => p.opened === "content" || p.opened === "part").map((p) => p.address),
  );
  const shut = new Set(f.pages.map((p) => p.address).filter((a) => !read.has(a)));
  return {
    ...{ about: row.face, team: refOf(team), title: `${row.face.name}: ${file.words.team}` },
    ...{ at: last?.ended ?? score?.at ?? row.at, version: last?.version ?? team.version.n },
    ...{ runNo: last?.no ?? null, outcome: score?.outcome ?? null, verdict: brief.verdict },
    // The answer first: what we say, the reasons for it, the strongest reason against, what nobody knows.
    summary: [
      ...(brief.verdict
        ? [{ text: brief.verdict, claims: briefClaims(f, file.front?.reason?.line) }]
        : [{ text: WORDS.outcome[score?.outcome ?? "under_line"], claims: [] }]),
      ...brief.reasons,
      ...(brief.against ? [brief.against] : []),
    ].slice(0, 5),
    ...{ advice: adviceOf(f), score: scoreFace(f), parts, claims: claimsShown(f) },
    method: {
      questions: asked.length,
      answered: asked.filter((q) =>
        f.claims.some((c) => c.question === q.key && c.mark === "sourced" && holds(c)),
      ).length,
      ...{ pagesRead: read.size, pagesShut: shut.size, claims: f.every.length },
      held: sourced.filter(holds).length,
      costUsd: Math.round(runs.reduce((n, r) => n + r.cost, 0) * 100) / 100,
      ms: runs.reduce((n, r) => n + (r.ms ?? 0), 0),
    },
  };
}

function briefClaims(f: Awaited<ReturnType<typeof factsOf>>, key: string | undefined): number[] {
  const c = key === undefined ? undefined : f.reading.get(key);
  if (!c) return [];
  return f.ties
    .filter((t) => t.kind === "rests_on" && t.from_claim === c.id)
    .flatMap((t) => f.noOf.get(t.to_claim) ?? [])
    .toSorted((a, b) => a - b);
}

/** Every finished file of a team, the newest first. */
export async function outputsOf(tx: WorkTx, team: Team) {
  const { front, states, results } = team.file.team;
  const rows = await rowsOf<{
    about: Face;
    outcome: "passed" | "one_answer" | "under_line" | "stopped" | null;
    verdict: string | null;
    at: string;
    version: number;
    no: number;
    claims: number;
    held: number;
    state: string | null;
    result: string | null;
  }>(
    tx,
    `select ${FACE} as about, z.outcome, z.at, v.n as version, r.no, n.claims, n.held, d.state, d.result,
            (select k.text from case_claim k where k.case_id = c.id and k.question = $2 and k.erased_at is null order by k.no desc limit 1) as verdict
       from customer_case c
       join lateral (select outcome, run_id, at from case_score where case_id = c.id and stage = 'file' order by n desc limit 1) z on true
       join lateral (select x.no, x.version_id from case_run x where x.case_id = c.id and x.goal = 'file' and x.state = 'done' order by x.at desc limit 1) r on true
       join team_version v on v.id = r.version_id
       left join lateral (select count(*)::int as claims, count(*) filter (where h.verdict = 'holds')::int as held
                            from case_claim k left join lateral (select verdict from case_claim_check h where h.claim_id = k.id order by h.at desc, h.id limit 1) h on true
                           where k.case_id = c.id and not starts_with(k.question, 'reading_')) n on true
       left join lateral (select s.state, s.result from case_state s where s.case_id = c.id and s.because = 'person' order by s.at desc limit 1) d on true
      where c.product_id = $1 and exists (select from case_claim k where k.case_id = c.id and starts_with(k.question, 'reading_') and k.erased_at is null)
      order by z.at desc limit 500`,
    [team.productId, front?.reason ? `reading_${front.reason.line}` : ""],
  );
  return {
    rows: rows.map((r) => ({
      ...{
        about: r.about,
        title: `${r.about.name} raporu`,
        outcome: r.outcome,
        verdict: r.verdict,
      },
      ...{ at: r.at, version: r.version, runNo: r.no, claims: r.claims, held: r.held },
      decision:
        results.find((x) => x.key === r.result)?.name ??
        states.find((s) => s.key === r.state)?.name ??
        null,
    })),
  };
}
