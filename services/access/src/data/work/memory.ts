// What the teams of a workspace know and follow (work_memory). A line counts only while it is "active", and a run is given
// those at its start (../customer/runs.ts), so "used" is counted from the runs themselves.

import type {
  WORK_MEMORY_KINDS,
  WORK_MEMORY_STATES,
  WorkMemoryChange,
  WorkMemoryIn,
} from "@hq/contracts";
import { FACE } from "./faces.js";
import type { Face } from "./facts.js";
import { like } from "./log.js";
import { namesOf } from "./names.js";
import { refOf } from "./teams.js";
import { rowsOf, teamOf, WorkRefused, type WorkTx } from "./tx.js";

type Kind = (typeof WORK_MEMORY_KINDS)[number];
type State = (typeof WORK_MEMORY_STATES)[number];
export const KINDS = {
  ...{ rule: "Kural", assumption: "Varsayım" },
  ...{ preference: "Tercih", learned: "Öğrenilen" },
} satisfies Record<Kind, string>;
const STATES = { proposed: "Önerildi", active: "Yürürlükte", retired: "Kaldırıldı" };
/** Every team reads it: the filter's word for lines without a team. */
export const EVERY_TEAM = "all";

type Row = {
  id: string;
  kind: Kind;
  text: string;
  state: State;
  product_id: string | null;
  about: Face | null;
  run_no: number | null;
  why: string | null;
  who: string;
  at: string;
  used: number;
  used_at: string | null;
  /** A line of a team's settings: where it stands there, and where it came from. */
  settings?: { team: string; key: string };
  source?: string;
  history: { at: string; who: string; state: State; text: string | null; why: string | null }[];
};

export async function memoryOf(
  tx: WorkTx,
  asked: { kind?: Kind; state?: State; team?: string; q?: string },
) {
  if (asked.team && asked.team !== EVERY_TEAM) teamOf(tx, asked.team);
  const names = await namesOf(tx);
  const all = await rowsOf<Row>(
    tx,
    `select m.id, m.kind, m.text, m.state, m.product_id, case when c.id is not null then ${FACE} end as about, r.no as run_no, m.why, m.who, m.at,
            u.used, u.used_at,
            (select coalesce(json_agg(json_build_object('at', h.at, 'who', h.who, 'state', h.state, 'text', h.text, 'why', h.why) order by h.at desc), '[]')
               from work_memory_change h where h.memory_id = m.id) as history
       from work_memory m left join customer_case c on c.id = m.case_id left join case_run r on r.id = m.run_id,
            -- Handed to a run that began while the line was in force. One from before has not seen it, whatever its order says.
            lateral (select count(*)::int as used, max(x.started_at) as used_at from case_run x where x.setup -> 'memory' @> to_jsonb(m.id::text) and x.started_at is not null
                        and x.at >= (select min(h.at) from work_memory_change h where h.memory_id = m.id and h.state = 'active')) u
      where m.text is not null and ($1::text is null or m.text ilike '%' || $1 || '%')
      order by m.state = 'proposed' desc, m.at desc, m.id limit 1000`,
    [asked.q ? like(asked.q) : null],
  );
  all.push(...(await believed(tx, all, asked.q)));
  const teamKey = (r: Row) =>
    tx.teams.find((t) => t.productId === r.product_id)?.key ?? (r.product_id ? "" : EVERY_TEAM);
  const is = {
    kind: (r: Row) => !asked.kind || r.kind === asked.kind,
    state: (r: Row) => !asked.state || r.state === asked.state,
    team: (r: Row) => !asked.team || teamKey(r) === asked.team,
  };
  const facet = (key: keyof typeof is, of: (r: Row) => string, all_: Record<string, string>) => {
    const others = (Object.keys(is) as (keyof typeof is)[]).filter((k) => k !== key);
    const left = all.filter((r) => others.every((k) => is[k](r)));
    return Object.entries(all_).flatMap(([k, name]) => {
      const n = left.filter((r) => of(r) === k).length;
      return n > 0 ? [{ key: k, name, n }] : [];
    });
  };
  const teams = Object.fromEntries([
    [EVERY_TEAM, "Bütün ekipler"],
    ...tx.teams.map((t) => [t.key, t.file.team.words.team]),
  ]);
  return {
    rows: all
      .filter((r) => is.kind(r) && is.state(r) && is.team(r))
      .map((r) => {
        const team = tx.teams.find((t) => t.productId === r.product_id);
        const by = r.settings ? r.who : names(r.who).name;
        return {
          ...{ id: r.id, kind: r.kind, text: r.text, state: r.state, about: r.about, why: r.why },
          team: team ? refOf(team) : null,
          from: r.source ?? (r.run_no === null ? by : `Çalışma ${r.run_no}`),
          settings: r.settings ?? null,
          ...{ by, at: r.at, used: r.used, usedAt: r.used_at },
          history: r.history.map((h, i) => ({
            ...{ at: h.at, by: r.settings ? h.who : names(h.who).name },
            line: `${lineOf(h, r.history[i + 1])}${h.why && h.why !== r.history[i + 1]?.why ? `. Neden: ${h.why}` : ""}`,
          })),
        };
      }),
    facets: {
      kind: facet("kind", (r) => r.kind, KINDS),
      state: facet("state", (r) => r.state, STATES),
      team: facet("team", teamKey, teams),
    },
  };
}
/**
 * What the teams believe of the company by their published settings: the same lines the agents read. One that also stands in
 * the memory is shown once, there. It is corrected in the settings.
 */
async function believed(tx: WorkTx, all: readonly Row[], q: string | undefined): Promise<Row[]> {
  const low = (t: string) =>
    t
      .trim()
      .replace(/[.\s]+$/, "")
      .toLocaleLowerCase("tr");
  const have = new Set(all.map((r) => low(r.text)));
  const word = low(q ?? "");
  const runs = await tx.query<{ product: string; n: number; at: string | null }>(
    `select v.product_id::text as product, count(*)::int as n, to_json(max(r.started_at)) #>> '{}' as at from case_run r
       join team_version v on v.id = r.version_id
       join lateral (select max(x.at) as since from team_version x where x.product_id = v.product_id and not x.for_run) l on true
      where r.started_at is not null and r.at >= l.since group by 1`,
  );
  return tx.teams.flatMap((t) =>
    t.file.profile.lines
      .filter((l) => !have.has(low(l.says)) && (!word || low(l.says).includes(word)))
      .map((l): Row => {
        const isSure = l.status === "confirmed";
        const who = isSure ? (l.confirmed_by ?? "newworker") : "newworker";
        const at = `${(isSure ? l.confirmed_on : null) ?? l.read_on}T09:00:00Z`;
        const used = runs.find((r) => r.product === t.productId);
        return {
          ...{ id: `settings.${t.key}.${l.key}`, kind: "assumption", text: l.says },
          ...{ state: isSure ? "active" : "proposed", product_id: t.productId, about: null },
          ...{ run_no: null, why: null, who, at, used: used?.n ?? 0, used_at: used?.at ?? null },
          ...{ settings: { team: t.key, key: l.key }, source: l.from },
          history: [
            {
              ...{ at, who, state: isSure ? "active" : "proposed", why: null },
              text: l.says,
            },
          ],
        };
      }),
  );
}
function lineOf(h: Row["history"][number], before: Row["history"][number] | undefined): string {
  const text = h.text ?? "Silindi";
  if (!before) return `${h.state === "proposed" ? "Önerdi" : "Yazdı"}: “${text}”`;
  if (before.text !== h.text) return `Düzeltti: “${text}”`;
  if (before.state === h.state) return "Nedenini değiştirdi";
  if (h.state === "active") return "Yürürlüğe aldı";
  return before.state === "proposed" ? "Reddetti" : "Yürürlükten kaldırdı";
}

export async function addMemory(tx: WorkTx, m: WorkMemoryIn): Promise<void> {
  const team = m.team === null ? null : teamOf(tx, m.team);
  // Who may set the teams up writes a line that counts at once. A line of anybody else waits for one of them.
  await tx.query(
    "insert into work_memory (customer_id, kind, state, text, why, product_id) values ($1, $2, $3, $4, $5, $6)",
    [
      ...[tx.customerId, m.kind, tx.me.role === "manager" ? "active" : "proposed", m.text],
      ...[m.why || null, team?.productId ?? null],
    ],
  );
}

export async function changeMemory(tx: WorkTx, id: string, m: WorkMemoryChange): Promise<void> {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new WorkRefused("not_found");
  const [now] = await tx.query<{ state: State; who: string }>(
    "select state, who from work_memory where id = $1 and erased_at is null for update",
    [id],
  );
  if (!now) throw new WorkRefused("not_found");
  // What the teams believe is a manager's to say. Whoever proposed a line may still mend it.
  const isTheirOwn = now.state === "proposed" && now.who === `theirs:${tx.me.person}`;
  if (tx.me.role !== "manager" && (!isTheirOwn || m.state === "active"))
    throw new WorkRefused("not_yours", "Bir bilgiyi yürürlüğe yönetici alır.");
  if (m.state === "proposed" && now.state !== "proposed")
    throw new WorkRefused(
      "not_possible",
      "Yürürlüğe girmiş ya da kaldırılmış bir bilgi yeniden önerilemez.",
    );
  if (m.text === undefined && (m.state === undefined || m.state === now.state) && !m.why)
    throw new WorkRefused("not_possible", "Değişen bir şey yok.");
  await tx.query(
    "update work_memory set text = coalesce($2, text), state = coalesce($3, state), why = coalesce($4, why) where id = $1",
    [id, m.text ?? null, m.state ?? null, m.why || null],
  );
}
