// The runs of a team as rows, and one run whole: its stages and gates in order, and its steps. What an agent or a page
// said stands in no answer: a step is told by code, from its kind and the numbers beside it.

import type { WorkRunStage } from "@hq/contracts";
import { gatesOf } from "../../customer/work/gates.js";
import { number, usd, WORDS, whyRun } from "../../customer/work/words.js";
import { FACE } from "./faces.js";
import { caseRow, type Face, factsOf, findingsOf } from "./facts.js";
import { type Measured, measured } from "./gates.js";
import { type NameOf, namesOf } from "./names.js";
import type { Team } from "./teams.js";
import { mayDo, rowsOf, WorkRefused, type WorkTx } from "./tx.js";

/** Which parts of a run belong to which stage of the line. */
const PARTS = [
  { stage: "on_bakis", parts: ["door", "terms", "quick", "logo"] },
  { stage: "arastirma", parts: ["gather"] },
  { stage: "denetim", parts: ["check", "repair", "recheck"] },
  { stage: "puan", parts: ["sceptic", "ideas", "attack", "write", "file"] },
] as const;

export type RunRow = {
  id: string;
  no: number;
  product_id: string;
  case_id: string;
  case_no: number;
  about: Face;
  goal: "card" | "file";
  state: "waiting" | "running" | "done" | "stopped" | "failed";
  reason: string | null;
  detail: string | null;
  limit: number;
  who: string;
  at: string;
  started: string | null;
  ended: string | null;
  ms: number | null;
  cost: number;
  part: string | null;
  /** Its open gate, if it stands at one. */
  gate: string | null;
  /** The newest of its case, and the case takes work: a run at its limit still asks. */
  asks_money: boolean;
  /** What was said in it is still there, so it can go on. */
  has_words: boolean;
  /** It left a file: the writer's lines. One that ended without them is no finished file in any count. */
  wrote: boolean;
};

/** A team whose file says "stop" at the limit asks nobody: its run is over. */
export const ASKS_AT_LIMIT = `not exists (select from team_version v where v.id = r.version_id and v.file #>> '{team,limits,on_limit}' = 'stop')`;

/**
 * How long a run worked, in milliseconds: from step to step. A gap longer than ten minutes, and longer than the step that
 * ends it, is a person who had not answered yet, a switch or a service that was off, and counts for nothing.
 */
const GAP = `case when s.at - coalesce(lag(s.at) over (order by s.n), r.started_at) <= greatest(interval '10 minutes', coalesce(s.ms, 0) * interval '1.5 milliseconds')
    then greatest(s.at - coalesce(lag(s.at) over (order by s.n), r.started_at), interval '0') else coalesce(s.ms, 0) * interval '1 millisecond' end`;
export const WORKED_MS = `(select (extract(epoch from sum(g.gap)) * 1000)::bigint from (select ${GAP} as gap from case_step s where s.run_id = r.id) g)`;

/** The writer's lines are what makes a run a finished file. "r": the name of the run in the query around it. */
const WROTE = (
  r: string,
) => `exists (select from case_claim w join team_version y on y.id = ${r}.version_id
     where w.case_id = ${r}.case_id and w.run_id = ${r}.id and starts_with(w.question, 'reading_')
       and exists (select from jsonb_array_elements(y.file #> '{team,agents}') a where a ->> 'job' = 'case_write' and w.who = 'agent:' || (a ->> 'key')))`;
export const wroteFile = (r: string) =>
  `${r}.state = 'done' and ${r}.goal = 'file' and ${WROTE(r)}`;

const RUN = `select r.id, r.no, c.product_id, r.case_id, c.no as case_no, ${FACE} as about, r.goal, r.state, r.reason, r.detail, r.limit_usd::float8 as limit, r.who, r.at,
    r.started_at as started, r.ended_at as ended,
    case when r.started_at is not null then coalesce(${WORKED_MS}, 0) end as ms, r.has_words, ${WROTE("r")} as wrote,
    (select coalesce(sum(s.cost_usd), 0)::float8 from case_step s where s.run_id = r.id) as cost,
    (select s.part from case_step s where s.run_id = r.id order by s.n desc limit 1) as part,
    (select g.gate from work_gate g where g.run_id = r.id and g.state = 'open') as gate,
    r.state = 'stopped' and r.reason = 'money' and r.has_words and ${ASKS_AT_LIMIT} and not exists (select from case_run x where x.case_id = r.case_id and x.at > r.at)
      and exists (select from case_state t where t.case_id = r.case_id and t.until is null and t.kind <> 'closed') as asks_money
  from case_run r join customer_case c on c.id = r.case_id`;

/** The line of a run: the work and the gates in their order. A quick look ends after its own gate. */
function lineOf(team: Team, goal: "card" | "file") {
  const gates = gatesOf(team.file.team).filter((g) => g.key !== "spend");
  const line: { key: string; name: string; stage: string; gate: boolean }[] = [];
  for (const s of team.stages) {
    if (PARTS.some((p) => p.stage === s.key))
      line.push({ key: s.key, name: s.name, stage: s.key, gate: false });
    for (const g of gates)
      if (g.after === s.key) line.push({ key: g.key, name: g.name, stage: s.key, gate: true });
    if (goal === "card" && s.key === "on_bakis") break;
  }
  return line;
}
const stageOfPart = (part: string | null) =>
  PARTS.find((p) => (p.parts as readonly string[]).includes(part ?? ""))?.stage ?? null;

export const isAsking = (r: Pick<RunRow, "gate" | "asks_money">) => r.gate !== null || r.asks_money;

export function runRow(team: Team, r: RunRow, names: NameOf) {
  const line = lineOf(team, r.goal);
  const at = stageOfPart(r.part);
  const here = r.gate
    ? line.findIndex((l) => l.gate && l.key === r.gate)
    : line.findIndex((l) => !l.gate && l.stage === at);
  const isDone = r.state === "done";
  const n = isDone ? line.length : Math.max(here, 0);
  const rule = team.file.team.stop_rules.find((x) => x.key === r.detail)?.name ?? null;
  const gate = gatesOf(team.file.team).find((g) => g.key === r.gate)?.name ?? null;
  return {
    ...{ id: r.id, no: r.no, team: team.key, about: r.about, goal: WORDS.goal[r.goal] },
    state: isAsking(r) ? ("asks" as const) : r.state,
    stage: {
      name: line[isDone ? line.length - 1 : n]?.name ?? "",
      ...{ n, of: line.length },
    },
    ...{ startedAt: r.started, endedAt: r.ended, ms: r.ms, costUsd: cents(r.cost) },
    ...{ limitUsd: r.limit, by: names(r.who).name },
    line: noFile(r)
      ? WORDS.noFile
      : r.state === "running" || isDone
        ? null
        : whyRun({ ...r, limitUsd: r.limit, rule, gate }),
  };
}
const cents = (n: number) => Math.round(n * 10_000) / 10_000;
const noFile = (r: RunRow) => r.state === "done" && r.goal === "file" && !r.wrote;

/**
 * What the rest of a run will roughly cost: what the last finished files of its team cost from the part it stands at, less
 * what it spent there itself. Null: fewer than three are finished, so nobody knows.
 */
export async function restsOf(
  tx: Pick<WorkTx, "query">,
  runs: readonly RunRow[],
): Promise<Map<string, number>> {
  if (runs.length === 0) return new Map();
  type Sum = { of: string; part: string; usd: number; n: number };
  const [all] = await tx.query<{ usual: Sum[]; spent: Sum[] }>(
    `with f as (select x.id, x.product_id from (select r.id, c.product_id, row_number() over (partition by c.product_id order by r.ended_at desc) as at
                   from case_run r join customer_case c on c.id = r.case_id where c.product_id = any($1::uuid[]) and ${wroteFile("r")}) x where x.at <= 50),
          n as (select product_id, count(*)::int as n from f group by 1)
     select (select coalesce(json_agg(x), '[]') from (select f.product_id as of, s.part, sum(s.cost_usd)::float8 as usd, max(n.n) as n
               from f join n using (product_id) join case_step s on s.run_id = f.id group by 1, 2) x) as usual,
            (select coalesce(json_agg(x), '[]') from (select s.run_id as of, s.part, sum(s.cost_usd)::float8 as usd, 1 as n
               from case_step s where s.run_id = any($2::uuid[]) group by 1, 2) x) as spent`,
    [[...new Set(runs.map((r) => r.product_id))], runs.map((r) => r.id)],
  );
  const parts = PARTS.flatMap((p) => p.parts as readonly string[]);
  return new Map(
    runs.flatMap((r) => {
      const left = parts.slice(Math.max(0, parts.indexOf(r.part ?? "")));
      const usual = all?.usual.filter((x) => x.of === r.product_id) ?? [];
      const n = usual[0]?.n ?? 0;
      if (n < 3) return [];
      const add = (of: readonly Sum[]) =>
        of.filter((x) => left.includes(x.part)).reduce((sum, x) => sum + x.usd, 0);
      const spent = add(all?.spent.filter((x) => x.of === r.id) ?? []);
      return [[r.id, Math.max(0.01, Math.round(100 * (add(usual) / n - spent)) / 100)] as const];
    }),
  );
}

type Where = { team?: Team; caseId?: string; state?: string; ids?: string[] };
/** The runs of these teams that a filter leaves, the newest first. */
export async function runsBy(
  tx: WorkTx,
  { team, caseId, state, ids }: Where,
  page: { limit: number; offset: number } = { limit: 50, offset: 0 },
): Promise<RunRow[]> {
  return rowsOf<RunRow>(
    tx,
    `select * from (${RUN}
       where ($1::uuid is null or c.product_id = $1) and ($2::uuid is null or r.case_id = $2) and ($3::uuid[] is null or r.id = any($3))) x
      where $4::text is null or $4 = case when gate is not null or asks_money then 'asks' else state end
      order by at desc, no desc limit $5 offset $6`,
    [
      ...[team?.productId ?? null, caseId ?? null, ids ?? null, state ?? null],
      ...[page.limit, page.offset],
    ],
  );
}

export const RUNS_PAGE = 50;
export async function runList(
  tx: WorkTx,
  team: Team,
  asked: { state?: string | undefined; page: number },
) {
  const names = await namesOf(tx);
  const [n] = await tx.query<{ total: number }>(
    `select count(*)::int as total from case_run r join customer_case c on c.id = r.case_id
      where c.product_id = $1 and ($2::text is null or $2 = case
        when exists (select from work_gate g where g.run_id = r.id and g.state = 'open') then 'asks'
        when r.state = 'stopped' and r.reason = 'money' and r.has_words and ${ASKS_AT_LIMIT} and not exists (select from case_run x where x.case_id = r.case_id and x.at > r.at)
             and exists (select from case_state t where t.case_id = r.case_id and t.until is null and t.kind <> 'closed') then 'asks'
        else r.state end)`,
    [team.productId, asked.state ?? null],
  );
  const rows = await runsBy(
    tx,
    { team, ...(asked.state ? { state: asked.state } : {}) },
    { limit: RUNS_PAGE, offset: (asked.page - 1) * RUNS_PAGE },
  );
  return { rows: rows.map((r) => runRow(team, r, names)), total: n?.total ?? 0 };
}

const isId = (id: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/** A run of this team, or "not_found". */
export async function runOf(tx: WorkTx, team: Team, id: string): Promise<RunRow> {
  const [run] = isId(id) ? await runsBy(tx, { team, ids: [id] }) : [];
  if (!run) throw new WorkRefused("not_found");
  return run;
}

type Sums = {
  part: string;
  ms: number;
  calls: number;
  searches: number;
  pages: number;
  failed: number;
  cost: number;
};

/** One run whole. "waits" is what it asks, which the caller reads with the other approvals (approvals.ts). */
export async function wholeRun(tx: WorkTx, team: Team, r: RunRow) {
  const names = await namesOf(tx);
  const [more] = await tx.query<{
    version: number;
    patch: object | null;
    note: string | null;
    team: Team["file"]["team"];
    sums: Sums[];
    shut: number;
  }>(
    `select v.n as version, case when v.for_run then v.patch end as patch, v.note, v.file -> 'team' as team,
            (select coalesce(json_agg(x), '[]') from (
               select s.part, (extract(epoch from sum(g.gap)) * 1000)::bigint as ms,
                      count(*) filter (where s.kind = 'model')::int as calls, count(*) filter (where s.kind = 'search')::int as searches,
                      count(*) filter (where s.kind = 'page' and p.opened in ('content', 'part'))::int as pages,
                      count(*) filter (where s.state = 'failed')::int as failed, sum(s.cost_usd)::float8 as cost
                 from case_step s join (select s.n, ${GAP} as gap from case_step s where s.run_id = r.id) g on g.n = s.n
                      left join case_page p on p.id = s.page_id where s.run_id = r.id group by s.part) x) as sums,
            (select count(*)::int from case_page p where p.run_id = r.id and p.opened not in ('content', 'part')) as shut
       from case_run r join team_version v on v.id = r.version_id where r.id = $1`,
    [r.id],
  );
  if (!more) throw new WorkRefused("not_found");
  // The run keeps the version it began with, so its gates are measured by that one.
  const own: Team = { ...team, file: { ...team.file, team: more.team } };
  const facts = await factsOf(tx, own, await caseRow(tx, team, String(r.case_no)));
  const mine = facts.every.filter((c) => c.run_id === r.id && c.mark === "sourced");
  const { held, checked } = findingsOf(mine);
  const gates = measured(facts, r, await answeredGates(tx, r.id), names);
  const row = runRow(own, r, names);
  const stages = stagesOfRun(own, r, more.sums, gates, {
    claims: facts.every.filter((c) => c.run_id === r.id).length,
    ...{ held, checked },
    score: facts.scores.findLast((z) => z.run_id === r.id && z.stage === "file") ?? null,
    quick: facts.scores.find((z) => z.run_id === r.id && z.stage === "card") ?? null,
  });
  const sum = (of: (s: Sums) => number) => more.sums.reduce((n, s) => n + of(s), 0);
  const mayAct = mayDo(tx.me.role, "decider");
  return {
    ...row,
    ...{ teamName: own.file.team.words.team, version: more.version, stages },
    totals: {
      ...{ searches: sum((s) => s.searches), pages: sum((s) => s.pages), shut: more.shut },
      claims: facts.every.filter((c) => c.run_id === r.id).length,
      ...{ held, dropped: mine.filter((c) => c.verdict === "does_not_hold").length },
    },
    can: {
      stop: mayAct && (r.state === "running" || r.state === "waiting"),
      // One that asks goes on with its answer (routes/work-acts.ts), so nobody goes around it here.
      goOn:
        mayAct &&
        (r.state === "stopped" || r.state === "failed") &&
        r.gate === null &&
        r.has_words &&
        !["words_gone", "rule", "case_closed", "money"].includes(r.reason ?? ""),
    },
    /** What this start changed, for the one who knows how to say a patch in words (the plan and the configuration). */
    patch: more.patch,
  };
}

export type GateAnswer = {
  gate: string;
  state: "open" | "passed" | "refused" | "withdrawn";
  answered_by: string | null;
  answered_at: string | null;
  /** Whether what the gate checks held when it asked. */
  held: boolean | null;
};
export const answeredGates = (tx: WorkTx, runId: string) =>
  rowsOf<GateAnswer>(
    tx,
    "select gate, state, answered_by, answered_at, held from work_gate where run_id = $1 order by at",
    [runId],
  );

function stagesOfRun(
  team: Team,
  r: RunRow,
  sums: readonly Sums[],
  gates: ReadonlyMap<string, Measured>,
  out: {
    claims: number;
    held: number;
    checked: number;
    score: { proven: number; possible: number } | null;
    quick: { proven: number; possible: number } | null;
  },
): WorkRunStage[] {
  const line = lineOf(team, r.goal);
  const at = stageOfPart(r.part);
  const here = line.findIndex((l) => !l.gate && l.stage === at);
  const file = team.file.team;
  const jobs: Record<string, string[]> = {
    on_bakis: ["case_research"],
    arastirma: ["case_research"],
    denetim: ["case_check"],
    puan: ["case_write"],
  };
  const said: Record<string, string | null> = {
    on_bakis: out.quick
      ? `Ön puan ${out.quick.proven}, en çok ${out.quick.possible} olabilir`
      : null,
    arastirma: out.claims > 0 ? `${number(out.claims)} bulgu yazıldı` : null,
    denetim: out.checked > 0 ? `${out.held} / ${out.checked} bulgu doğrulandı` : null,
    puan: out.score ? `${out.score.proven} / 100 puan` : null,
  };
  return line.map((l, i): WorkRunStage => {
    if (l.gate) {
      const g = gates.get(l.key);
      const open = r.gate === l.key;
      return {
        ...{ key: l.key, name: l.name, kind: "gate" },
        state: open
          ? "asks"
          : !g || g.state === "ahead"
            ? "ahead"
            : g.state === "stopped"
              ? "stopped"
              : g.state === "skipped"
                ? "skipped"
                : "done",
        waved: g?.waved ?? false,
        ...{ agents: [], line: g && g.state !== "ahead" ? g.line : null, ms: null },
        ...{ calls: 0, searches: 0, pages: 0, costUsd: 0, checks: g?.checks ?? [] },
      };
    }
    const parts = PARTS.find((p) => p.stage === l.stage)?.parts as readonly string[];
    const mine = sums.filter((s) => parts.includes(s.part));
    const add = (of: (s: Sums) => number) => mine.reduce((n, s) => n + of(s), 0);
    const isHere = i === here && r.state !== "done";
    const agents = file.agents.filter((a) =>
      a.stage ? a.stage === l.key : jobs[l.stage]?.includes(a.job),
    );
    return {
      ...{ key: l.key, name: l.name, kind: "work", waved: false },
      state:
        mine.length === 0
          ? r.state === "done" || i < here
            ? "skipped"
            : "ahead"
          : !isHere || r.gate !== null
            ? "done"
            : r.state === "failed"
              ? "failed"
              : r.state === "stopped"
                ? "stopped"
                : "running",
      ...{
        agents: agents.map((a) => a.name),
        line: mine.length > 0 ? (said[l.stage] ?? null) : null,
      },
      ms: mine.length === 0 ? null : add((s) => s.ms),
      ...{ calls: add((s) => s.calls), searches: add((s) => s.searches) },
      ...{ pages: add((s) => s.pages), costUsd: cents(add((s) => s.cost)), checks: [] },
    };
  });
}

type StepRow = {
  n: number;
  at: string;
  who: string;
  part: string;
  kind: "order" | "model" | "search" | "page" | "picture" | "hand_in" | "note";
  state: "ok" | "failed" | "skipped";
  ms: number | null;
  cost: number;
  error: string | null;
  address: string | null;
  title: string | null;
  opened: string | null;
  words: string | null;
};
const SHUT = "Site bu sayfayı programlara açmıyor, okunmadı";

/** The steps of a run, or of one stage of it, in their order. */
export async function runSteps(tx: WorkTx, r: RunRow, stage: string | undefined) {
  const parts = stage === undefined ? null : PARTS.find((p) => p.stage === stage)?.parts;
  const names = await namesOf(tx);
  const rows = await rowsOf<StepRow>(
    tx,
    `select s.n, s.at, s.who, s.part, s.kind, s.state, s.ms, s.cost_usd::float8 as cost, s.error, p.address, p.title, p.opened,
            case when s.kind = 'search' then left(s.message ->> 'objective', 200) end as words
       from case_step s left join case_page p on p.id = s.page_id
      where s.run_id = $1 and ($2::text[] is null or s.part = any($2)) order by s.n limit 2000`,
    [r.id, stage === undefined ? null : (parts ?? [])],
  );
  // What an agent hands in is scored in the same breath, and the rule of the score signs last. The agent did the step.
  let agent = "";
  return {
    steps: rows.map((s) => {
      if (s.who.startsWith("agent:")) agent = s.who;
      const who = s.kind === "hand_in" && agent !== "" ? agent : s.who;
      return {
        ...{ n: s.n, at: s.at, kind: s.kind, state: s.state, address: s.address, ms: s.ms },
        ...{ who: names(who).name, costUsd: cents(s.cost), line: lineOfStep(s) },
      };
    }),
  };
}

/** A view that could not be had: the file goes on without it, and says so. */
const LEFT_OUT: Record<string, string> = {
  sceptic: "Karşı görüş alınamadı, dosya onsuz sürdü",
  ideas: "Fikirler alınamadı, dosya onlarsız sürdü",
  attack: "Fikirler sınanamadı, bu yüzden dosyaya girmedi",
};
function lineOfStep(s: StepRow): string {
  switch (s.kind) {
    case "order":
      return "İş verildi";
    case "model":
      return s.state === "failed"
        ? "Model yanıt vermedi, yeniden denenecek"
        : s.part === "check" || s.part === "recheck"
          ? "Kaynakla karşılaştırdı"
          : s.part === "write"
            ? "Yazdı"
            : "Okudu ve değerlendirdi";
    case "search":
      return s.words ? `Aradı: ${s.words}` : "Web’de aradı";
    case "page":
    case "picture":
      if (s.opened === "shut") return SHUT;
      if (s.opened === "content" || s.opened === "part")
        return s.title ? `Okudu: ${s.title}` : "Sayfayı okudu";
      return s.state === "skipped" ? "Sayfa atlandı" : "Sayfa açılmadı";
    case "hand_in":
      if (s.state !== "ok") return "Teslim kabul edilmedi, düzeltilecek";
      if (s.part === "check" || s.part === "recheck") return "Denetimini teslim etti";
      if (s.part === "sceptic") return "Karşı görüşünü teslim etti";
      if (s.part === "ideas") return "Fikirlerini teslim etti";
      if (s.part === "attack") return "Fikirleri eledi";
      return s.part === "write" ? "Raporun satırlarını teslim etti" : "Bulgularını teslim etti";
    default:
      if (s.state === "skipped" && LEFT_OUT[s.part]) return LEFT_OUT[s.part] ?? "";
      if (s.part === "logo") return "Şirketin logosuna baktı";
      return s.part === "door" ? "Listelerinize baktı" : "Kural çalıştı";
  }
}

/** What the runs of a team cost since the first of the month, and how many files they finished. */
export async function monthOf(tx: WorkTx, teams: readonly Team[]) {
  const rows = await tx.query<{ product: string; cost: number; files: number }>(
    `select p.id::text as product,
            (select coalesce(sum(s.cost_usd), 0)::float8 from case_step s join case_run r on r.id = s.run_id join customer_case c on c.id = r.case_id
              where s.customer_id = p.customer_id and c.product_id = p.id and s.at >= $2::date::timestamptz) as cost,
            (select count(*)::int from case_run r join customer_case c on c.id = r.case_id
              where c.product_id = p.id and ${wroteFile("r")} and r.ended_at >= $2::date::timestamptz) as files
       from customer_product p where p.id = any($1::uuid[])`,
    [teams.map((t) => t.productId), tx.company.monthStart],
  );
  return (team: Team) => {
    const m = rows.find((r) => r.product === team.productId);
    const { limits } = team.file.team;
    return {
      files: m?.files ?? 0,
      filesPlanned: limits.files_month ?? null,
      costUsd: Math.round((m?.cost ?? 0) * 100) / 100,
      limitUsd: limits.month_usd ?? team.monthUsd,
    };
  };
}
export const spent = (r: { cost: number; limit: number }) => `${usd(r.cost)} / ${usd(r.limit)}`;
