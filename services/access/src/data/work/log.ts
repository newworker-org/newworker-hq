// The log a customer reads: who did what and when, from customer_log. The database writes a line for every change of a row;
// here stand the ones a person asks about. Each is one whole sentence of the words file, with the company's name in it.

import type { WorkEvent } from "@hq/contracts";

import { gatesOf } from "../../customer/work/gates.js";
import { PATHS } from "../../customer/work/paths.js";
import { LOG, ROLE_NAMES, SETUP_STEPS, WORDS, whyRun } from "../../customer/work/words.js";
import {
  CAPITALS,
  fold,
  foldSql,
  LATIN_FROM,
  LATIN_TO,
  latin,
  latinSql,
  SMALLS,
} from "../../work/fold.js";
import { FACE } from "./faces.js";
import type { Face } from "./facts.js";
import { namesOf, type Who } from "./names.js";
import { wroteFile } from "./runs.js";
import type { Team } from "./teams.js";
import { rowsOf, type WorkTx } from "./tx.js";

export const LOG_KINDS = {
  ...{ run: "Çalışma", gate: "Kapı", decision: "Karar", output: "Çıktı" },
  ...{ config: "Ayar", memory: "Hafıza", access: "Erişim" },
} as const satisfies Record<WorkEvent["kind"], string>;
export const LOG_PAGE = 50;
const RUNNER = "rule:runner";

export type LogAsked = {
  who?: string | undefined;
  kind?: string | undefined;
  team?: string | undefined;
  q?: string | undefined;
  page: number;
  size?: number;
  /** The newest lines and nothing counted: a page that shows a few must not read the whole log for them. */
  linesOnly?: boolean;
  caseId?: string;
};

type Line = {
  id: string;
  at: string;
  who: string;
  kind: WorkEvent["kind"];
  object: string;
  act: string;
  object_id: string | null;
  result: string | null;
  product: string | null;
  about: Face | null;
  run: { id: string; goal: keyof typeof WORDS.goal; limit: number; wrote: boolean } | null;
  /** The number of the finding a person called wrong. */
  claim: number | null;
  version: { n: number; note: string | null } | null;
  person: string | null;
};

/**
 * The lines of the workspace. The list of objects is the one of the index customer_log_work (0115). What is left out is
 * what another line already says: a run that was only taken up, the state a case is opened with, a version made for one
 * start, a run that stopped because its gate asks, an access that came from an invitation.
 */
const LINES = `select l.id, l.seq, l.at, l.who, l.object, l.act, l.object_id, l.result, l.case_id, l.run_id, l.version_id,
       coalesce(c.product_id, v.product_id, m.product_id, case when l.object = 'team_draft' then l.object_id end) as product_id, l.source as claim_id,
       case l.object when 'gate' then 'gate' when 'state' then 'decision' when 'check' then 'decision' when 'memory' then 'memory'
            when 'access' then 'access' when 'invitation' then 'access'
            when 'case' then 'run' when 'run' then case when split_part(l.result, '/', 1) = 'done' and ${wroteFile("r")} then 'output' else 'run' end
            else 'config' end as kind
  from customer_log l
  left join customer_case c on c.id = l.case_id
  left join case_run r on r.id = l.run_id and l.object = 'run'
  left join team_version v on v.id = l.version_id and l.object = 'version'
  left join work_memory m on m.id = l.object_id and l.object = 'memory'
  left join case_state s on s.id = l.object_id and l.object = 'state'
 where (l.object in ('run', 'gate', 'state', 'case', 'version', 'team_draft', 'memory', 'access', 'invitation', 'setup') or (l.object = 'check' and starts_with(l.who, 'theirs:')))
   and ($1::uuid is null or l.case_id = $1)
   and ($2::text is null or ${latinSql(foldSql("c.name", 8, 9), 10, 11)} like '%' || $2 || '%')
   and case l.object
         when 'case' then l.act = 'added'
         when 'run' then l.act = 'added' or split_part(l.result, '/', 1) in ('done', 'failed') or (l.result like 'stopped/%' and l.result not like 'stopped/gate%')
         when 'state' then l.act = 'added' and s.because <> 'opened' and (s.kind in ('waiting', 'closed') or starts_with(l.who, 'theirs:') or starts_with(l.who, 'ours:'))
         when 'version' then l.act = 'added' and not v.for_run
         -- What was published left the draft. That is one act, and the version tells it.
         when 'team_draft' then l.result = 'dropped' and not exists (select from customer_log b join team_version d on d.id = b.version_id where b.object = 'version' and b.act = 'added'
                                                                      and b.seq between l.seq - 10 and l.seq and b.who = l.who and d.product_id = l.object_id and not d.for_run
                                                                      and not exists (select from customer_log x where x.object = 'team_draft' and x.object_id = l.object_id and x.seq > b.seq and x.seq < l.seq))
         when 'memory' then l.act <> 'erased'
         when 'access' then l.result = 'ended' or (l.result like '%work_%' and not exists (select from hub_invitation i where i.access_id = l.object_id and l.act = 'added'))
         else true end`;

export async function logOf(tx: WorkTx, asked: LogAsked) {
  const names = await namesOf(tx);
  const product = asked.team
    ? (tx.teams.find((t) => t.key === asked.team)?.productId ?? null)
    : null;
  const size = asked.size ?? LOG_PAGE;
  // Without "materialized" the database may stop at the last line it needs.
  const page = (from: string) =>
    `page as (select * from ${from} where by_who and by_kind and by_team order by at desc, seq desc limit $6 offset $7)`;
  const fits = (from: string) =>
    `select *, ($3::text is null or who = $3) as by_who, ($4::text is null or kind = $4) as by_kind, ($5::uuid is null or product_id = $5) as by_team from ${from}`;
  const read = asked.linesOnly
    ? page(`(${fits(`(${LINES}) line`)}) fits`)
    : `line as materialized (${LINES}), fits as (${fits("line")}), ${page("fits")}`;
  // A facet counts what the other filters leave, so that a person sees what a press on it would show.
  const counted = `(select count(*) from fits where by_who and by_kind and by_team)::int as total,
            (select coalesce(json_agg(x), '[]') from (select who as key, count(*)::int as n from fits where by_kind and by_team group by 1 order by 2 desc, 1) x) as who,
            (select coalesce(json_agg(x), '[]') from (select kind as key, count(*)::int as n from fits where by_who and by_team group by 1 order by 2 desc, 1) x) as kind,
            (select coalesce(json_agg(x), '[]') from (select product_id as key, count(*)::int as n from fits where by_who and by_kind and product_id is not null group by 1 order by 2 desc, 1) x) as team,`;
  const [found] = await rowsOf<{
    total: number;
    who: { key: string; n: number }[];
    kind: { key: WorkEvent["kind"]; n: number }[];
    team: { key: string; n: number }[];
    rows: Line[];
  }>(
    tx,
    `with ${read}
     select ${asked.linesOnly ? "" : counted}
            (select coalesce(json_agg(x order by x.at desc, x.seq desc), '[]') from (
               select p.id, p.seq, p.at, p.who, p.kind, p.object, p.act, p.object_id, p.result, p.product_id as product,
                      (select ${FACE} from customer_case c where c.id = p.case_id) as about,
                      (select k.no from case_claim k where k.id = p.claim_id) as claim,
                      (select json_build_object('id', r.id, 'goal', r.goal, 'limit', r.limit_usd::float8, 'wrote', ${wroteFile("r")}) from case_run r
                        where r.id = coalesce(p.run_id, (select g.run_id from work_gate g where g.id = p.object_id))) as run,
                      (select json_build_object('n', v.n, 'note', v.note) from team_version v where v.id = p.version_id) as version,
                      coalesce((select h.name from customer_access a join customer_person h on h.id = a.their_person where a.id = p.object_id),
                               (select h.name from hub_invitation i join customer_person h on h.id = i.their_person where i.id = p.object_id)) as person
                 from page p) x) as rows`,
    [
      ...[
        asked.caseId ?? null,
        asked.q ? like(latin(fold(asked.q.trim()))) : null,
        asked.who ?? null,
      ],
      ...[asked.kind ?? null, product, size, (asked.page - 1) * size],
      ...[CAPITALS, SMALLS, LATIN_FROM, LATIN_TO],
    ],
  );
  /** What the program that carries a run writes is the team's own doing, for whoever reads the log. */
  const byOf = (who: string, t: Team | undefined): Who =>
    who === RUNNER ? { name: t?.file.team.words.team ?? WORDS.teams, kind: "agent" } : names(who);
  const team = (id: string | null) => tx.teams.find((t) => t.productId === id);
  return {
    rows: (found?.rows ?? []).map((l): WorkEvent => {
      const by = byOf(l.who, team(l.product));
      return {
        ...{ id: l.id, at: l.at, who: by.name, whoKind: by.kind, kind: l.kind, about: l.about },
        team: team(l.product)?.key ?? null,
        ...saidOf(l, team(l.product)),
      };
    }),
    ...{ total: found?.total ?? 0, page: asked.page, pageSize: size },
    facets: {
      who: (found?.who ?? []).map((w) => ({
        ...w,
        name: byOf(w.key, tx.teams.length === 1 ? tx.teams[0] : undefined).name,
      })),
      kind: (found?.kind ?? []).map((k) => ({ ...k, name: LOG_KINDS[k.key] })),
      team: (found?.team ?? []).flatMap(({ key, n }) => {
        const t = team(key);
        return t ? [{ key: t.key, name: t.file.team.words.team, n }] : [];
      }),
    },
  };
}

/** A person's word inside a search: its signs stand for themselves. */
export const like = (q: string) => q.replace(/[\\%_]/g, "\\$&");

/** The sentence of a line and where it leads. */
function saidOf(l: Line, team: Team | undefined): { line: string; to: string | null } {
  const file = team?.file.team;
  const [first = "", second = "", third = ""] = (l.result ?? "").split("/");
  const name = l.about?.name ?? "";
  const page = team && l.about ? PATHS.case(team.key, l.about.no) : null;
  const run = team && l.run ? PATHS.run(team.key, l.run.id) : page;
  const settings = team ? PATHS.settings(team.key) : null;
  const gateName = (key: string) => (file && gatesOf(file).find((g) => g.key === key)?.name) ?? key;
  switch (l.object) {
    case "case":
      return { line: LOG.opened(name), to: page };
    case "run": {
      const goal = WORDS.goal[l.run?.goal ?? "file"];
      if (l.act === "added") return { line: LOG.started(name, goal), to: run };
      if (first === "done" && l.run?.goal === "file" && !l.run.wrote)
        return { line: LOG.noFile(name), to: run };
      if (first === "done")
        return l.run?.goal === "file"
          ? {
              line: LOG.finishedFile(name),
              to: team && l.about ? PATHS.report(team.key, l.about.no) : null,
            }
          : { line: LOG.finished(name, goal), to: run };
      const why = whyRun({
        ...{ state: first, reason: second || null, detail: third || null },
        ...{ limitUsd: l.run?.limit ?? 0, gate: null },
        rule: file?.stop_rules.find((r) => r.key === third)?.name ?? null,
      });
      return {
        line: first === "failed" ? LOG.failedRun(name, why) : LOG.stoppedRun(name, why),
        to: run,
      };
    }
    case "gate": {
      const say = { open: LOG.gateAsks, passed: LOG.gatePassed, refused: LOG.gateRefused };
      const line = say[first as keyof typeof say] ?? LOG.gateWithdrawn;
      return { line: line(name, gateName(second)), to: run };
    }
    case "state": {
      const state = file?.states.find((s) => s.key === first)?.name ?? first;
      const result = file?.results.find((r) => r.key === second)?.name;
      return {
        line: result ? LOG.closed(name, state, result) : LOG.moved(name, state),
        to: page,
      };
    }
    case "version":
      return {
        line: LOG.version(l.version?.n ?? 1, l.version?.note ?? null),
        to: settings,
      };
    case "check":
      return { line: LOG.refuted(name, l.claim ?? 0), to: page };
    case "team_draft":
      return { line: LOG.dropped, to: settings };
    case "memory":
      return {
        line: LOG.memory[first as keyof typeof LOG.memory] ?? LOG.memory.proposed,
        to: PATHS.memory,
      };
    case "invitation": {
      const say = first === "used" ? LOG.joined : first === "revoked" ? LOG.uninvited : LOG.invited;
      return { line: say(l.person ?? WORDS.gone), to: PATHS.people };
    }
    case "access": {
      const role = /work_(manager|decider|viewer)$/.exec(first)?.[1] as keyof typeof ROLE_NAMES;
      const person = l.person ?? WORDS.gone;
      return {
        line: role ? LOG.access(person, ROLE_NAMES[role]) : LOG.accessEnded(person),
        to: PATHS.people,
      };
    }
    default:
      return {
        line: LOG.setup(SETUP_STEPS.find((s) => s.key === first)?.name ?? first),
        to: PATHS.setup,
      };
  }
}
