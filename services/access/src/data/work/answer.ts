// What a person's answer does (POST /approvals/:id), and the two buttons of a run. Each answer has one effect, and it goes
// through the same doors the engine and our own desk use (../customer/), so the rules of a case are one. The database writes
// who and when into the log. A second answer finds nothing that waits any more and is told so.

import type { WorkAnswer, WorkApproval } from "@hq/contracts";
import { decisionsOf } from "../../customer/work/line.js";
import { ROLE_NAMES, usd } from "../../customer/work/words.js";
import { answer as answerCase, backToWork, move, refuteClaim, takeBack } from "../customer/case.js";
import { goOnRun, stopRuns } from "../customer/runs.js";
import { Refused } from "../customer/tx.js";
import { approverOf, askOf, UNDO_MINUTES, waiting } from "./approvals.js";
import { monthOf, runOf, wholeRun } from "./runs.js";
import type { Team } from "./teams.js";
import { mayDo, WorkRefused, type WorkTx } from "./tx.js";

export const GONE = "Bu soru artık beklemiyor. Başka biri yanıtlamış ya da iş ilerlemiş olabilir.";

const SAID: [RegExp, string][] = [
  [/has a run already/, "Bu şirket için açık bir çalışma var."],
  [/is closed|not closed/, "Bu dosya kapalı. Önce yeniden açılması gerekir."],
  [/no run starts for it|no limit for a month/, "Bu ekip şu anda yeni çalışma almıyor."],
  [/not checked yet/, "Puanın dayandığı bulguların denetimi bitmedi. Önce onun bitmesi gerekir."],
  [/waits for a person/, "Bu dosya bir kararınızı bekliyor. Önce onu yanıtlayın."],
  [/\blist\b/, "Bu şirket çalışılmayacaklar ya da müşteriler listenizde."],
];
/** The rules of a case say no in words for our own desk. A person of the customer gets a sentence of theirs. */
export async function inTheirWords<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (cause) {
    if (!(cause instanceof Refused)) throw cause;
    const why = cause.lines.join(" ");
    const said = SAID.find(([is]) => is.test(why))?.[1];
    throw new WorkRefused(
      "not_possible",
      said ?? "Bu adım şu anda yapılamıyor. Sayfayı yenileyin.",
    );
  }
}

const mine = (tx: WorkTx) => `theirs:${tx.me.person}`;
const no = (line: string) => new WorkRefused("not_possible", line);

/** Holds the row an answer is about, so that two at the same moment are one after the other. */
async function hold(tx: WorkTx, kind: WorkApproval["kind"], row: string): Promise<void> {
  const held = await tx.query(
    {
      decision: "select 1 from customer_case where id = $1 for no key update",
      answer: "select 1 from customer_case where id = $1 for no key update",
      gate: "select 1 from customer_case where id = (select case_id from work_gate where id = $1) for no key update",
      limit:
        "select 1 from customer_case where id = (select case_id from case_run where id = $1) for no key update",
      memory: "select 1 from work_memory where id = $1 for update",
    }[kind],
    [row],
  );
  if (held.length === 0) throw new WorkRefused("not_found");
}

export async function answerAsk(tx: WorkTx, id: string, a: WorkAnswer): Promise<void> {
  const named = askOf(id);
  if (!named) throw new WorkRefused("not_found");
  const { kind, row } = named;
  await hold(tx, kind, row);
  const ask = (await waiting(tx)).find((w) => w.id === id);
  if (!ask) throw new WorkRefused("already_answered", GONE);
  if (!ask.mine)
    throw new WorkRefused("not_yours", `Bunu yalnız şu rol yanıtlayabilir: ${ask.who}.`);
  const option = ask.options.find((o) => o.key === a.option);
  if (!option) throw new WorkRefused("bad_request", "Bu soru için böyle bir yanıt yok.");
  const reason = a.reason || undefined;
  if (option.needsReason && !reason) throw no("Bu yanıt için nedeninizi yazın.");
  if (option.gives === "text" && !a.text) throw no("Doğrusunu yazın.");
  if (option.gives === "usd" && a.usd === undefined) throw no("Yeni sınırı yazın.");
  const team = tx.teams.find((t) => t.key === ask.team.key);
  if (!team) throw new WorkRefused("not_found");
  await inTheirWords(async () => {
    if (kind === "decision") return decide(tx, team, row, a.option, reason);
    if (kind === "answer") return tell(tx, team, row, a.option, a.text || reason);
    if (kind === "gate") return pass(tx, row, a.option === "go_on", reason);
    if (kind === "limit") return raise(tx, team, row, a.option === "raise" ? (a.usd ?? 0) : null);
    return remember(tx, row, a.option, a.text, reason);
  });
}

async function decide(tx: WorkTx, team: Team, caseId: string, key: string, reason?: string) {
  const [now] = await tx.query<{ state: string }>(
    "select state from case_state where case_id = $1 and until is null",
    [caseId],
  );
  const to = decisionsOf(team.file.team, now?.state ?? "").find((d) => d.key === key);
  if (!to) throw new WorkRefused("already_answered", GONE);
  const result = to.result ?? undefined;
  await move(tx, { caseId, to: to.to, result, reason, who: mine(tx) }, tx.company.today);
}

/** Takes a decision back: "id" is the one it has among the answers. */
export async function undo(tx: WorkTx, id: string): Promise<void> {
  const [, stateId] = /^decision\.([0-9a-f-]{36})$/.exec(id) ?? [];
  if (!stateId) throw new WorkRefused("not_found");
  const [s] = await tx.query<{ who: string }>(
    `select s.who from case_state s join customer_case c on c.id = s.case_id where s.id = $1 and s.because = 'person' for no key update of c`,
    [stateId],
  );
  if (!s) throw new WorkRefused("not_found");
  if (s.who !== mine(tx)) throw new WorkRefused("not_yours", "Bir kararı yalnız veren geri alır.");
  const back = await inTheirWords(() =>
    takeBack(tx, { stateId, who: mine(tx), minutes: UNDO_MINUTES }, tx.company.today),
  );
  if (!back)
    throw new WorkRefused(
      "not_possible",
      "Bu karar artık geri alınamaz: süresi doldu ya da üstüne iş yapıldı. Yeni bir kararla değiştirebilirsiniz.",
    );
}

/** A person says that a finding of a case is wrong, and why. */
export async function refute(tx: WorkTx, caseId: string, claim: string, why: string) {
  const no = /^[1-9]\d{0,8}$/.test(claim) ? Number(claim) : 0;
  await tx.query("select 1 from customer_case where id = $1 for no key update", [caseId]);
  const done = await inTheirWords(() =>
    refuteClaim(tx, { caseId, no, why, who: mine(tx) }, tx.company.today),
  );
  if (done === "not_there") throw new WorkRefused("not_found");
  if (done === "fell_already")
    throw new WorkRefused("already_answered", "Bu bulgu zaten sayılmıyor.");
  if (done === "a_persons")
    throw new WorkRefused(
      "not_possible",
      "Bunu şirketinizden biri söyledi. Doğrusunu yeni bir yanıtla yazın.",
    );
}

type Said = Parameters<typeof answerCase>[1]["answer"];
async function tell(tx: WorkTx, team: Team, caseId: string, said: string, text?: string) {
  const [asked] = await tx.query<{ key: string | null }>(
    "select asks as key from case_score where case_id = $1 order by n desc limit 1",
    [caseId],
  );
  if (!asked?.key) throw new WorkRefused("already_answered", GONE);
  const words = text ?? (said === "unknown" ? "Bilmiyorum" : said === "no" ? "Hayır" : undefined);
  const given = { caseId, key: asked.key, answer: said as Said, text: words, who: mine(tx) };
  const after = await answerCase(tx, given, tx.company.today);
  // Nobody knows it, so nobody can be asked again: the case rests until something new is found.
  const rests = team.file.team.states.find((s) => s.kind === "resting");
  if (said !== "unknown" || after.kind !== "waiting" || !rests) return;
  await tx.as(mine(tx));
  await move(tx, { caseId, to: rests.key, reason: words, who: mine(tx) }, tx.company.today);
}

async function pass(tx: WorkTx, gate: string, goesOn: boolean, reason?: string) {
  const [g] = await tx.query<{ run: string; case: string }>(
    `update work_gate set state = $2, answer = $3, reason = $4 where id = $1 and state = 'open'
      returning run_id::text as run, case_id::text as case`,
    [gate, goesOn ? "passed" : "refused", goesOn ? "go_on" : "stop", reason ?? null],
  );
  if (!g) throw new WorkRefused("already_answered", GONE);
  if (goesOn) await onward(tx, g.run, g.case);
}
/** The run goes on where it stood. A case that was laid aside meanwhile is taken back to work first. */
const noRunner = () =>
  new WorkRefused("not_possible", "Şu anda çalışma sürdürülemiyor. Bize yazın, bakalım.");

async function onward(tx: WorkTx, runId: string, caseId: string, limitUsd?: string) {
  if (tx.mostUsd === null) throw noRunner();
  const [now] = await tx.query<{ kind: string }>(
    "select kind from case_state where case_id = $1 and until is null",
    [caseId],
  );
  if (now?.kind === "resting") await backToWork(tx, caseId, mine(tx), tx.company.today);
  await goOnRun(tx, runId, limitUsd);
}

async function raise(tx: WorkTx, team: Team, runId: string, to: number | null) {
  if (to === null) {
    // It was over already. What ends is the question: a person said that it stays so.
    await tx.query(
      "update case_run set reason = 'person' where id = $1 and state = 'stopped' and reason = 'money'",
      [runId],
    );
    return;
  }
  const r = await runOf(tx, team, runId);
  if (to <= r.limit) throw no(`Yeni sınır şimdikinden yüksek olmalı: ${usd(r.limit)}.`);
  if (tx.mostUsd === null) throw noRunner();
  if (to > tx.mostUsd)
    throw new WorkRefused(
      "over_limit",
      `Bir çalışmanın sınırı en çok ${usd(tx.mostUsd)} olabilir.`,
    );
  const month = (await monthOf(tx, tx.teams))(team);
  const left = month.limitUsd === null ? null : month.limitUsd - month.costUsd;
  if (left !== null && to - r.cost > left)
    throw new WorkRefused(
      "over_limit",
      `Bu ay için kalan ${usd(Math.max(left, 0))}. Daha düşük bir sınır yazın ya da aylık sınırı yükseltin.`,
    );
  await goOnRun(tx, runId, to.toFixed(4));
}

async function remember(
  tx: WorkTx,
  id: string,
  option: string,
  text: string | undefined,
  why: string | undefined,
) {
  await tx.query(
    `update work_memory set state = $2, text = coalesce($3, text), why = coalesce($4, why) where id = $1 and state = 'proposed'`,
    [id, option === "refuse" ? "retired" : "active", option === "edit" ? text : null, why ?? null],
  );
}

// ---------- the two buttons of a run ----------
export async function stopRun(tx: WorkTx, team: Team, id: string): Promise<void> {
  const r = await runOf(tx, team, id);
  const n = await stopRuns(tx, { runId: r.id }, { reason: "person" });
  if (n === 0) throw new WorkRefused("already_answered", "Bu çalışma zaten durmuş.");
}

export async function carryOn(tx: WorkTx, team: Team, id: string): Promise<void> {
  const r = await runOf(tx, team, id);
  const { can } = await wholeRun(tx, team, r);
  if (!can.goOn)
    throw r.gate !== null || r.asks_money
      ? no("Bu çalışma bir yanıt bekliyor. Onaylardan yanıtlayın.")
      : no("Bu çalışma sürdürülemez. Yeni bir çalışma başlatın.");
  // A gate that held it back is passed by the person who presses, and the log says so.
  const gate = r.reason === "gate" ? r.detail : r.reason === "below_line" ? "quick" : null;
  if (gate) {
    // Whoever may answer at the gate may let the run through it, by the file the run was worked with.
    const [v] = await tx.query<{ team: Team["file"]["team"] }>(
      "select v.file -> 'team' as team from case_run r join team_version v on v.id = r.version_id where r.id = $1",
      [r.id],
    );
    const needs = approverOf(v?.team ?? team.file.team, gate);
    if (!mayDo(tx.me.role, needs))
      throw new WorkRefused("not_yours", `Bunu yalnız şu rol yapabilir: ${ROLE_NAMES[needs]}.`);
    await tx.query(
      `insert into work_gate (customer_id, case_id, run_id, gate, ask, state, answer, answered_by, answered_at, held)
       values ($1, $2, $3, $4, $5, 'passed', 'go_on', $6, clock_timestamp(), false)`,
      [tx.customerId, r.case_id, r.id, gate, `${r.about.name} sürsün mü?`, mine(tx)],
    );
  }
  await inTheirWords(() => onward(tx, r.id, r.case_id));
}
