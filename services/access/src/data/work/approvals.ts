// Everything that waits for an answer of the workspace, from every team, in one shape.
//
// Nothing is stored twice: a case that waits for a decision or an answer, a run at its limit and a memory that was proposed
// are rows already, and a gate that asks has its row in work_gate. An id says which row it is and what was asked, so an answer
// never lands on a question nobody saw: "decision.<case>.<score or state>", "answer.<case>.<question>", "gate.<gate row>",
// "limit.<run>.<the limit it stood at>", "memory.<memory>".

import type { WorkApproval } from "@hq/contracts";
import type { TeamFile } from "../../customer/forms.js";
import { READING } from "../../customer/reading.js";
import { gatesOf } from "../../customer/work/gates.js";
import { decisionsOf } from "../../customer/work/line.js";
import { ROLE_NAMES, usd, WORDS } from "../../customer/work/words.js";
import { UNDONE } from "../customer/case.js";
import { FACE } from "./faces.js";
import { type Face, FOUND } from "./facts.js";
import { type NameOf, namesOf } from "./names.js";
import { ASKS_AT_LIMIT, type RunRow, restsOf, runsBy } from "./runs.js";
import { refOf, type Team } from "./teams.js";
import { mayDo, rowsOf, type WorkTx } from "./tx.js";

export type AskKind = WorkApproval["kind"];
/** So long whoever gave a decision may take it back. */
export const UNDO_MINUTES = 30;
/** What an id names. Null: it is none of ours. */
export function askOf(id: string): { kind: AskKind; row: string } | null {
  const [, kind, row] =
    /^(gate|memory)\.([0-9a-f-]{36})$/.exec(id) ??
    /^(decision|answer|limit)\.([0-9a-f-]{36})\.[a-z0-9_.-]{1,60}$/.exec(id) ??
    [];
  return kind && row ? { kind: kind as AskKind, row } : null;
}

/** Who may answer: a gate's own approver, and never less than somebody who decides. */
export const approverOf = (
  team: Pick<TeamFile, "limits" | "gates">,
  gate: string,
): "decider" | "manager" =>
  gatesOf(team).find((g) => g.key === gate)?.approver === "manager" ? "manager" : "decider";
const asked = (tx: WorkTx, needs: "decider" | "manager") => {
  const mine = mayDo(tx.me.role, needs);
  return { mine, who: mine ? null : ROLE_NAMES[needs] };
};

type CaseAsk = {
  id: string;
  product_id: string;
  about: Face;
  state: string;
  asks_for: "answer" | "decision";
  since: string;
  /** What is decided on: the newest score, or the state when it is newer. */
  on: string;
  /** The gates of the version the case was worked with last. */
  worked: Pick<TeamFile, "limits" | "gates"> | null;
  next_on: string | null;
  owner: string | null;
  proven: number | null;
  possible: number | null;
  line: number | null;
  outcome: keyof typeof WORDS.outcome | null;
  asks: string | null;
  why: string | null;
  said: Record<string, string>;
  held: number;
  checked: number;
  cost: number;
};

const option = (
  key: string,
  label: string,
  kind: "main" | "quiet" | "danger",
  leads: string,
  more: { needsReason?: boolean; gives?: "text" | "usd" } = {},
) => ({
  key,
  label,
  kind,
  leads,
  needsReason: more.needsReason ?? false,
  gives: more.gives ?? null,
});

export type Narrow = { team?: Team; caseId?: string; runId?: string };

/** What waits, the oldest first. Narrowed to a team, a case or a run where a page shows only its own. */
export async function waiting(tx: WorkTx, only: Narrow = {}): Promise<WorkApproval[]> {
  const teams = only.team ? [only.team] : tx.teams;
  if (teams.length === 0) return [];
  const names = await namesOf(tx);
  const team = (product: string) => teams.find((t) => t.productId === product);
  const found: WorkApproval[] = [];

  if (!only.runId)
    for (const c of await casesAsking(tx, teams, only.caseId ?? null)) {
      const t = team(c.product_id);
      if (!t) continue;
      const needs = approverOf(c.worked ?? t.file.team, "score");
      found.push(
        c.asks_for === "decision"
          ? { ...decision(t, c, names), ...asked(tx, needs) }
          : { ...question(t, c, names), ...asked(tx, "decider") },
      );
    }

  type GateAsk = {
    id: string;
    run_id: string;
    gate: string;
    ask: string;
    facts: unknown;
    at: string;
    held: boolean | null;
    because: string | null;
    due: string | null;
    worked: Pick<TeamFile, "limits" | "gates">;
  };
  const gates = await rowsOf<GateAsk>(
    tx,
    `select g.id, g.run_id, g.gate, g.ask, g.facts, g.at, g.held, g.because, ${WORKED} as worked,
            (select (min(s.at) + make_interval(days => $3))::date from case_step s where s.run_id = g.run_id and s.message is not null) as due
       from work_gate g join case_run r on r.id = g.run_id join team_version v on v.id = r.version_id
      where g.state = 'open' and ($1::uuid is null or g.case_id = $1) and ($2::uuid is null or g.run_id = $2)`,
    [only.caseId ?? null, only.runId ?? null, tx.wordsDays],
  );
  const limits = await rowsOf<{ id: string }>(
    tx,
    `select r.id from case_run r
      where r.state = 'stopped' and r.reason = 'money' and ${ASKS_AT_LIMIT} and ($1::uuid is null or r.case_id = $1) and ($2::uuid is null or r.id = $2)
        and not exists (select from case_run x where x.case_id = r.case_id and x.at > r.at)
        and exists (select from case_state t where t.case_id = r.case_id and t.until is null and t.kind <> 'closed')`,
    [only.caseId ?? null, only.runId ?? null],
  );
  const ids = [...gates.map((g) => g.run_id), ...limits.map((l) => l.id)];
  const runs = new Map(
    (ids.length > 0 ? await runsBy(tx, { ids }, { limit: 500, offset: 0 }) : []).map((r) => [
      r.id,
      r,
    ]),
  );
  for (const g of gates) {
    const r = runs.get(g.run_id);
    const t = r && team(r.product_id);
    if (r && t)
      found.push({ ...atGate(t, r, g), ...asked(tx, approverOf(g.worked, g.gate)), due: g.due });
  }
  const rests = await restsOf(
    tx,
    limits.flatMap(({ id }) => runs.get(id) ?? []),
  );
  for (const { id } of limits) {
    const r = runs.get(id);
    const t = r && team(r.product_id);
    if (r && t) found.push({ ...atLimit(t, r, rests.get(r.id) ?? null), ...asked(tx, "manager") });
  }

  if (!only.caseId && !only.runId && tx.teams.length > 0)
    found.push(...(await proposed(tx, teams, names)));
  return found.toSorted((a, b) => a.since.localeCompare(b.since) || a.id.localeCompare(b.id));
}

/** What a gate needs of the version a run was worked with. */
const WORKED = `json_strip_nulls(json_build_object('limits', v.file #> '{team,limits}', 'gates', v.file #> '{team,gates}'))`;

const casesAsking = (tx: WorkTx, teams: readonly Team[], caseId: string | null) =>
  rowsOf<CaseAsk>(
    tx,
    `select c.id, c.product_id, ${FACE} as about, s.state, s.asks_for, s.at as since, s.next_on, s.owner,
            case when z.at > s.at then z.id else s.id end as "on",
            (select ${WORKED} from case_run r join team_version v on v.id = r.version_id where r.case_id = c.id order by r.at desc limit 1) as worked,
            z.proven, z.possible, z.line, z.outcome, z.asks,
            (select a.why from case_score_answer a where a.score_id = z.id and a.key = z.asks limit 1) as why,
            (select coalesce(json_object_agg(k.question, k.text order by k.no), '{}') from case_claim k
              where k.case_id = c.id and k.erased_at is null and starts_with(k.question, $3)) as said,
            n.held, n.checked,
            (select coalesce(sum(y.cost_usd), 0)::float8 from case_run x join case_step y on y.run_id = x.id where x.case_id = c.id) as cost
       from customer_case c
       join case_state s on s.case_id = c.id and s.until is null and s.kind = 'waiting' and s.waits_for = 'customer'
       left join lateral (select * from case_score where case_id = c.id order by n desc limit 1) z on true
       left join lateral (${FOUND}) n on true
      where c.product_id = any($1::uuid[]) and ($2::uuid is null or c.id = $2)`,
    [teams.map((t) => t.productId), caseId, READING],
  );

const scoreFacts = (c: CaseAsk) => [
  ...(c.proven !== null && c.line !== null
    ? [{ label: "Puan", value: `${c.proven} / 100, sınır ${c.line}` }]
    : []),
  ...(c.possible !== null && c.proven !== null && c.possible > c.proven
    ? [{ label: "Yanıtı bilinse", value: `En çok ${c.possible} puan` }]
    : []),
  ...(c.checked > 0 ? [{ label: "Doğrulanan bulgu", value: `${c.held} / ${c.checked}` }] : []),
  ...(c.cost > 0 ? [{ label: "Maliyet", value: usd(c.cost) }] : []),
];

/** An approval before it is known who may answer it. */
type Ask = Omit<WorkApproval, "mine" | "who">;

function decision(t: Team, c: CaseAsk, names: NameOf): Ask {
  const { front } = t.file.team;
  const line = (key: string | undefined) => (key ? (c.said[READING + key] ?? null) : null);
  const service = line(front?.brief?.service);
  const outcome = c.outcome ?? "under_line";
  return {
    ...{
      id: `decision.${c.id}.${c.on}`,
      kind: "decision",
      team: refOf(t),
      about: c.about,
      run: null,
    },
    ask: `${c.about.name} ile ne yapalım?`,
    why: line(front?.reason?.line) ?? `${WORDS.outcome[outcome]}. Bundan sonrası sizin kararınız.`,
    advice: WORDS.advice[outcome],
    ...{ since: c.since, due: c.next_on, owner: c.owner ? names(c.owner).name : null },
    options: decisionsOf(t.file.team, c.state).map((d) =>
      option(d.key, d.label, d.kind, d.leads, { needsReason: d.needsReason }),
    ),
    facts: [...scoreFacts(c), ...(service ? [{ label: "Hizmet", value: service }] : [])].slice(
      0,
      6,
    ),
  };
}

/** The one question a score hangs on: a signal's, or a rule that only a person can answer. */
function question(t: Team, c: CaseAsk, names: NameOf): Ask {
  const { score, stop_rules } = t.file.team;
  const signal = score.flatMap((p) => p.signals).find((s) => s.key === c.asks);
  const rule = stop_rules.find((r) => r.key === c.asks);
  const missing = signal ? signal.full.points : 0;
  const base = {
    ...{
      id: `answer.${c.id}.${c.asks ?? "yanit"}`,
      kind: "answer" as const,
      team: refOf(t),
      about: c.about,
      run: null,
    },
    ...{ since: c.since, due: c.next_on, owner: c.owner ? names(c.owner).name : null },
    facts: [...scoreFacts(c), ...(c.why ? [{ label: "Ekibin bulduğu", value: c.why }] : [])].slice(
      0,
      6,
    ),
  };
  const unknown = option("unknown", "Bilmiyorum", "quiet", "Puan değişmez, dosya beklemeye geçer.");
  if (signal)
    return {
      ...base,
      ask: signal.customer_question ?? signal.ask,
      why: `Bunu dışarıdan kimse göremiyor ve yanıtınız ${missing} puana kadar değiştirir.`,
      advice: WORDS.advice.one_answer,
      options: [
        option("full", "Evet", "main", `${signal.full.when} (${signal.full.points} puan)`),
        ...(signal.half && !signal.half.agent_only
          ? [option("half", "Kısmen", "quiet", `${signal.half.when} (${signal.half.points} puan)`)]
          : []),
        option("none", "Hayır", "quiet", `${signal.none.when} (0 puan)`),
        unknown,
      ],
    };
  if (rule?.view === "against")
    return {
      ...base,
      ask: c.why ? `Önce şunu bilmek gerekiyor: ${c.why}` : `${rule.stops_when}. Doğru mu?`,
      why: "Karşı görüş, aramak için bulunan nedenden ağır basıyor. Puan değişmedi, ama son söz sizin.",
      advice: null,
      options: [
        option("no", "Neden geçerli, sürsün", "main", "Puan yeniden hesaplanır ve dosya sürer."),
        option("yes", "Karşı görüş haklı", "danger", "Dosya kapanır."),
        unknown,
      ],
    };
  return {
    ...base,
    ask: rule ? `${rule.stops_when}. Doğru mu?` : `${c.about.name} için bir yanıtınız gerekiyor.`,
    why: "Bu kural bir dosyayı kapatabilir, bu yüzden son söz sizin.",
    advice: null,
    options: [
      option(
        "no",
        "Hayır, sürsün",
        "main",
        "Kural bu şirket için geçerli sayılmaz, puan yeniden hesaplanır.",
      ),
      option("yes", "Evet, doğru", "danger", "Dosya bu kuralla kapanır.", { needsReason: true }),
      unknown,
    ],
  };
}

function atGate(
  t: Team,
  r: RunRow,
  g: {
    id: string;
    gate: string;
    ask: string;
    facts: unknown;
    at: string;
    held: boolean | null;
    because: string | null;
    worked: Pick<TeamFile, "limits" | "gates">;
  },
): Ask {
  const gate = gatesOf(g.worked).find((x) => x.key === g.gate);
  const facts = (Array.isArray(g.facts) ? g.facts : []) as { label: string; value: string }[];
  return {
    ...{ id: `gate.${g.id}`, kind: "gate", team: refOf(t), about: r.about },
    ...{ run: { id: r.id, no: r.no }, ask: g.ask, since: g.at, due: null, owner: null },
    why: gate ? `${whyAsks(gate, g)} ${gate.why}` : g.ask,
    advice: null,
    options: [
      option(
        "go_on",
        "Devam et",
        "main",
        g.held === false
          ? "Çalışma sürer. Kapı geçilmiş sayılmaz, sizin onayınızla geçtiği yazılır."
          : "Çalışma kaldığı yerden sürer.",
      ),
      option("stop", "Durdur", "danger", "Çalışma biter, bulunanlar dosyada kalır.", {
        needsReason: true,
      }),
    ],
    facts: facts.slice(0, 6).map((f) => ({ label: String(f.label), value: String(f.value) })),
  };
}

/** Why this gate asks, as it was: set to ask, not enough after a second try, or nothing there to measure. */
function whyAsks(
  gate: { name: string; on_pass: string; on_fail: string },
  g: { held: boolean | null; because: string | null },
): string {
  const name = `“${gate.name}” kapısı`;
  if (g.because === "unmeasured") return `${name} ölçülemedi, çünkü ortada ölçülecek bir şey yok.`;
  if (g.because === "repaired")
    return `${name} geçilemedi. Ekip eksik olanı bir kez daha yaptı, yine yetmedi.`;
  if (g.held === false) return `${name} geçilemedi ve ayarınız bu durumda size sormak.`;
  return `${name} geçildi. Ayarınız, geçilse de size sormak.`;
}

function atLimit(t: Team, r: RunRow, rest: number | null): Ask {
  return {
    ...{ id: `limit.${r.id}.${r.limit}`, kind: "limit", team: refOf(t), about: r.about },
    ...{ run: { id: r.id, no: r.no }, since: r.ended ?? r.at, due: null, owner: null },
    ask:
      r.cost < r.limit
        ? `${r.about.name} çalışmasının sıradaki adımı ${usd(r.limit)} sınırını aşabilirdi, bu yüzden durdu. Sürsün mü?`
        : `${r.about.name} çalışması ${usd(r.limit)} sınırına geldi. Sürsün mü?`,
    why: `Şimdiye kadar ${usd(r.cost)} harcandı. Bir çalışma kendi sınırını kendisi yükseltemez.`,
    advice: null,
    options: [
      option("raise", "Sınırı yükselt", "main", "Yeni sınırla kaldığı yerden sürer.", {
        gives: "usd",
      }),
      option("end", "Burada bitir", "quiet", "Çalışma durur, bulunanlar dosyada kalır."),
    ],
    facts: [
      { label: "Harcanan", value: usd(r.cost) },
      { label: "Sınır", value: usd(r.limit) },
      {
        label: "Kalan iş için tahmin",
        value: rest === null ? "Bilinmiyor, biten çalışma az" : `Yaklaşık ${usd(rest)}`,
      },
      { label: "İş", value: WORDS.goal[r.goal] },
    ],
  };
}

async function proposed(
  tx: WorkTx,
  teams: readonly Team[],
  names: NameOf,
): Promise<WorkApproval[]> {
  const rows = await rowsOf<{
    id: string;
    text: string;
    why: string | null;
    who: string;
    at: string;
    product_id: string | null;
    about: Face | null;
    run: { id: string; no: number } | null;
  }>(
    tx,
    `select m.id, m.text, m.why, m.who, m.at, coalesce(m.product_id, c.product_id, rc.product_id) as product_id,
            case when c.id is not null then ${FACE} end as about,
            case when r.id is not null then json_build_object('id', r.id, 'no', r.no) end as run
       from work_memory m left join customer_case c on c.id = m.case_id
       left join case_run r on r.id = m.run_id left join customer_case rc on rc.id = r.case_id
      where m.state = 'proposed' and m.text is not null`,
  );
  return rows.flatMap((m): WorkApproval[] => {
    // One that no team of this workspace learned stands under the first: a shape needs a team.
    const t = teams.find((x) => x.productId === m.product_id) ?? (m.product_id ? null : teams[0]);
    if (!t) return [];
    return [
      {
        ...{ id: `memory.${m.id}`, kind: "memory", team: refOf(t), about: m.about, run: m.run },
        ...{ ask: `Şunu aklımızda tutalım mı: “${m.text}”`, since: m.at, due: null, owner: null },
        why: m.why ?? "Kabul ederseniz bundan sonraki her çalışma bunu bilerek başlar.",
        advice: `${names(m.who).name} bunu tutmayı öneriyor.`,
        options: [
          option("accept", "Kabul et", "main", "Bundan sonraki çalışmalara verilir."),
          option("edit", "Düzelt", "quiet", "Yazdığınız biçimiyle yürürlüğe girer.", {
            gives: "text",
          }),
          option("refuse", "Reddet", "quiet", "Kullanılmaz, kaydı kalır."),
        ],
        facts: [],
        ...asked(tx, "manager"),
      },
    ];
  });
}

/** The answers given last, over every kind, the newest first. */
export async function answered(tx: WorkTx) {
  const names = await namesOf(tx);
  const rows = await rowsOf<{
    id: string;
    kind: AskKind;
    product_id: string | null;
    about: Face | null;
    word: string;
    state: string | null;
    result: string | null;
    reason: string | null;
    by: string;
    at: string;
    /** The state a decision led to still stands, or it was taken back. */
    stands: boolean | null;
    undone: boolean | null;
    until: string | null;
    score: { value: number; line: number } | null;
    now: {
      kind: string;
      asks: string | null;
      next: string | null;
      on: string | null;
      owner: string | null;
    } | null;
  }>(
    tx,
    `select x.*, case when x.kind in ('decision', 'answer') then
              (select json_build_object('kind', t.kind, 'asks', t.asks_for, 'next', t.next_step, 'on', t.next_on, 'owner', t.owner)
                 from case_state t where t.case_id = x.case_id and t.until is null) end as now,
            case when x.kind = 'answer' then (select json_build_object('value', z.proven, 'line', z.line) from case_score z where z.case_id = x.case_id and z.at >= x.at order by z.n limit 1) end as score
       from (
       (select 'decision.' || s.id as id, 'decision' as kind, c.product_id, ${FACE} as about, b.state as word, s.state, s.result, s.reason, s.who as by, s.at, s.case_id,
               s.until is null as stands, exists (select from case_state u where u.case_id = s.case_id and u.at = s.until and u.reason = $1) as undone,
               case when s.until is null and s.who = $2 and s.at > now() - make_interval(mins => $3)
                     and not exists (select from case_run r where r.case_id = s.case_id and r.at >= s.at)
                     and not exists (select from case_score z where z.case_id = s.case_id and z.at >= s.at) then s.at + make_interval(mins => $3) end as until
          from case_state s join customer_case c on c.id = s.case_id join case_state b on b.case_id = s.case_id and b.until = s.at and b.asks_for = 'decision'
         where s.because = 'person' order by s.at desc limit 20)
       union all
       (select 'answer.' || k.id, 'answer', c.product_id, ${FACE}, k.question, k.value, null, k.text, k.who, k.at, k.case_id, null, null, null::timestamptz
          from case_claim k join customer_case c on c.id = k.case_id
         where (k.who like 'theirs:%' or k.who like 'ours:%') and k.erased_at is null order by k.at desc limit 20)
       union all
       (select 'gate.' || g.id, 'gate', c.product_id, ${FACE}, g.ask, g.state, null, g.reason, g.answered_by, g.answered_at, g.case_id, null, null, null
          from work_gate g join customer_case c on c.id = g.case_id where g.state in ('passed', 'refused') order by g.answered_at desc limit 20)
       union all
       (select 'memory.' || h.id, 'memory', m.product_id, null, h.text, h.state, null, h.why, h.who, h.at, null, null, null, null
          from work_memory_change h join work_memory m on m.id = h.memory_id
         where h.state <> 'proposed' and h.text is not null and exists (select from work_memory_change x where x.memory_id = m.id and x.state = 'proposed')
         order by h.at desc limit 20)) x
      order by at desc, id limit 20`,
    [UNDONE, `theirs:${tx.me.person}`, UNDO_MINUTES],
  );
  return rows.map((r) => {
    const t = tx.teams.find((x) => x.productId === r.product_id)?.file.team;
    const state = t?.states.find((s) => s.key === r.state)?.name ?? r.state ?? "";
    const result = t?.results.find((x) => x.key === r.result)?.name;
    const signal = t?.score.flatMap((p) => p.signals).find((s) => s.key === r.word);
    const rule = t?.stop_rules.find((x) => x.key === r.word);
    const said: Record<string, string> = {
      ...{ full: "Evet", yes: "Evet", half: "Kısmen", none: "Hayır", no: "Hayır" },
      ...{ unknown: "Bilmiyorum", passed: "Devam et", refused: "Durdur" },
      ...{ active: "Kabul edildi", retired: "Reddedildi" },
    };
    return {
      ...{ id: r.id, kind: r.kind, about: r.about, by: names(r.by).name, at: r.at },
      ask:
        r.kind === "decision"
          ? `${r.about?.name ?? ""} ile ne yapalım?`
          : r.kind === "answer"
            ? (signal?.customer_question ?? signal?.ask ?? rule?.stops_when ?? r.word)
            : r.word,
      answer:
        r.kind === "decision" ? (result ? `${state}: ${result}` : state) : (said[state] ?? state),
      reason: r.reason,
      effect: effectOf(r.kind, state, result, r),
      next: r.kind === "decision" && !r.stands ? null : nextOf(r.now, names),
      undoUntil: r.kind === "decision" ? r.until : null,
    };
  });
}

/** What an answer did, in one sentence. */
function effectOf(
  kind: AskKind,
  state: string,
  result: string | undefined,
  r: {
    undone: boolean | null;
    state: string | null;
    score: { value: number; line: number } | null;
  },
): string | null {
  switch (kind) {
    case "decision":
      if (r.undone) return "Karar geri alındı, dosya yeniden kararınızı bekledi.";
      return result
        ? `Dosya “${state}” durumuna geçti, sonucu: ${result}.`
        : `Dosya “${state}” durumuna geçti.`;
    case "answer":
      return r.score ? `Puan ${r.score.value} oldu, sınır ${r.score.line}.` : null;
    case "gate":
      return r.state === "passed"
        ? "Çalışma kaldığı yerden sürdü."
        : "Çalışma durdu, bulunanlar dosyada kaldı.";
    case "memory":
      return r.state === "active"
        ? "Bundan sonraki çalışmalara veriliyor."
        : "Çalışmalara verilmiyor, kaydı duruyor.";
    default:
      return null;
  }
}
const DAY = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" });
/** What comes next in the case, who does it and by when, as its state says it now. */
function nextOf(
  now: {
    kind: string;
    asks: string | null;
    next: string | null;
    on: string | null;
    owner: string | null;
  } | null,
  names: NameOf,
): string | null {
  if (!now?.next || now.kind === "closed") return null;
  const who = now.owner ? names(now.owner).name : "";
  const day = now.on ? DAY.format(new Date(`${now.on}T00:00:00Z`)) : "";
  const by = [who, day].filter(Boolean).join(", ");
  return `${now.next.replace(/\.$/, "")}${by ? ` (${by})` : ""}.`;
}
