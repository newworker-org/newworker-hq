// The frame around every page, the first page, and a team's first page: what waits, what runs, what the month cost.

import { WORK_PRODUCTS } from "@hq/contracts";
import { SETUP_STEPS } from "../../customer/work/words.js";
import { waiting } from "./approvals.js";
import { placedCases, stagesNow } from "./cases.js";
import { ownLogo } from "./faces.js";
import { logOf } from "./log.js";
import { namesOf } from "./names.js";
import { productStates } from "./office.js";
import { monthOf, runRow, runsBy } from "./runs.js";
import { refOf, type Team } from "./teams.js";
import { mayDo, rowsOf, type WorkTx } from "./tx.js";

/** How many lines the first page shows. */
const HOME_LINES = 6;

/** How many runs of each team work now. */
async function runningNow(tx: WorkTx) {
  const rows = await tx.query<{ product: string; n: number }>(
    `select c.product_id::text as product, count(*)::int as n from case_run r join customer_case c on c.id = r.case_id
      where r.state = 'running' group by 1`,
  );
  return (t: Team) => rows.find((r) => r.product === t.productId)?.n ?? 0;
}

/** The frame, without what only the sign-in knows: the address, and which other sides are open to it. */
export async function frameOf(tx: WorkTx) {
  const [row] = await rowsOf<{
    person: { id: string; name: string; title: string | null };
    steps: string[];
  }>(
    tx,
    `select (select json_build_object('id', id, 'name', name, 'title', job_title) from customer_person where id::text = $1) as person,
            (select coalesce(json_agg(distinct step), '[]') from work_setup) as steps`,
    [tx.me.person],
  );
  if (!row) throw new Error("the workspace has no person");
  // What this person may answer. The page of the approvals shows the rest, and who may.
  const waits = (await waiting(tx)).filter((w) => w.mine);
  const running = await runningNow(tx);
  const { role } = tx.me;
  const states = await productStates(tx);
  const steps = SETUP_STEPS.filter((s) => row.steps.includes(s.key)).length;
  return {
    workspace: { name: tx.company.name, logo: await ownLogo(tx), timeZone: tx.company.timeZone },
    person: { ...row.person, role },
    can: {
      ...{ start: mayDo(role, "decider"), decide: mayDo(role, "decider") },
      ...{ configure: mayDo(role, "manager"), manage: mayDo(role, "manager") },
    },
    teams: tx.teams.map((t) => ({
      ...refOf(t),
      ...{ running: running(t), waits: waits.filter((w) => w.team?.key === t.key).length },
    })),
    products: WORK_PRODUCTS.map((key) => ({
      ...{ key, active: states[key] === "active", state: states[key] },
    })),
    waits: waits.length,
    setup: { done: steps === SETUP_STEPS.length, step: steps, of: SETUP_STEPS.length },
  };
}

const aboutOf = (t: Team) => t.file.team.about ?? t.file.team.words.team;

export async function homeOf(tx: WorkTx) {
  // What this person may answer. The page of the approvals shows the rest, and who may.
  const waits = (await waiting(tx)).filter((w) => w.mine);
  const running = await runningNow(tx);
  const month = await monthOf(tx, tx.teams);
  const { rows: events } = await logOf(tx, { page: 1, size: HOME_LINES, linesOnly: true });
  const teams = [];
  for (const t of tx.teams) {
    const { rows } = await logOf(tx, {
      ...{ team: t.key, kind: "output", page: 1, size: 1, linesOnly: true },
    });
    const [last] = rows;
    teams.push({
      ...{ ...refOf(t), about: aboutOf(t), running: running(t), month: month(t) },
      waits: waits.filter((w) => w.team?.key === t.key).length,
      last: last ? { line: `${last.who} ${last.line}`, at: last.at, to: last.to } : null,
    });
  }
  return { waits, teams, events };
}

export async function teamPage(tx: WorkTx, team: Team) {
  const names = await namesOf(tx);
  const { words } = team.file.team;
  const month = await monthOf(tx, [team]);
  return {
    team: {
      ...{ ...refOf(team), about: aboutOf(team) },
      words: { case: words.case, cases: words.cases },
      version: {
        ...{ n: team.version.n, publishedAt: team.version.at, by: names(team.version.who).name },
      },
    },
    stages: await stagesNow(tx, team, await placedCases(tx, team)),
    waits: await waiting(tx, { team }),
    runs: (await runsBy(tx, { team, state: "running" })).map((r) => runRow(team, r, names)),
    month: month(team),
  };
}
