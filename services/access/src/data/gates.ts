// A3.2: a person's answer to a team's gate (an `approve` item with `team_gate` in its payload; the team runner writes it,
// src/work/team-step.ts). Four answers: Onayla, Düzelt, Geri gönder, Reddet. The answer is kept on the item, in the same
// piece of work as the decision; the runner reads it when it takes the step again and moves the job.
//
//   fix        the edited draft is a job note, so it reaches the next steps on top of their input; the item keeps only
//              that it was edited (team_gate.fixed).
//   send_back  the step it goes back to (one the gate names) is kept on the item; the person's note is a job note, so it
//              is on top of that step's input as A1.2's notes are.
//
// Words a person types are kept only in sealed tables (job_note, team_case), never on the item: queue_item is not
// sealed (api.md, "A note on one item is accepted and not kept").
//   reject     the draft and the reason become one case of the team in the Brain (team_case, 0062), which the team's
//              test run reads.
//
// A3.3: what the job's steps wrote as proposed (the Debriefer's meeting lines) waits for this answer. Onayla and Düzelt
// turn it live, confirmed by the person; Reddet turns it away with the reason; Geri gönder puts aside what the steps it
// goes back to wrote, so the step's new run does not stand next to its old one.
//
// The decision itself is its Geçmiş line (0057's queue trigger); nothing here writes a second one.

import { type decideBody, type GateView, gateView } from "@hq/contracts";
import type { z } from "zod";
import { addJobNote } from "./jobs.js";
import { inBrain, type Tx } from "./tx.js";

type DecideBody = z.infer<typeof decideBody>;

/** What the team runner keeps on its gate's item (payload.team_gate). */
export type GateKept = {
  team: string;
  step: string;
  worker: string;
  card_n: number;
  floor: string[];
  onward: { to: string | null; branch: string | null; looped: boolean };
  view: GateView;
  /** Düzelt: the draft was edited (its words are a job note). */
  fixed?: boolean;
  /** Geri gönder: the step (the note is a job note). */
  back?: { to: string };
};

/** The gate an item holds, or null when it is no team's gate. */
export function gateOfItem(payload: Record<string, unknown>): GateKept | null {
  const g = payload.team_gate;
  if (g === null || typeof g !== "object") return null;
  const kept = g as Partial<GateKept>;
  const view = gateView.safeParse(kept.view);
  if (!view.success || typeof kept.team !== "string" || typeof kept.step !== "string") return null;
  return { ...(kept as GateKept), view: view.data };
}

/**
 * A3.3: the claims a job's steps wrote as proposed: live and confirmed by the person who approved, or rejected with
 * a reason (only those of the named workers, when given). Answers how many moved.
 */
export async function settleProposed(
  tx: Tx,
  brainId: string,
  job: string,
  how: { to: "live"; personId: string } | { to: "rejected"; reason: string; workers?: string[] },
): Promise<number> {
  return inBrain(tx, brainId, async () => {
    const rows =
      how.to === "live"
        ? await tx.query(
            `update claim c set state = 'live', trust = 'confirmed',
                    confirmed_by = coalesce(c.confirmed_by, $3::uuid), confirmed_at = coalesce(c.confirmed_at, now())
              where c.brain_id = $1 and c.state = 'proposed'
                and c.task_id in (select t.id from task t where t.root_id = $2::uuid and t.brain_id = $1)
              returning c.id`,
            [brainId, job, how.personId],
          )
        : await tx.query(
            `update claim c set state = 'rejected', retired_reason = $3
              where c.brain_id = $1 and c.state = 'proposed'
                and c.task_id in (select t.id from task t where t.root_id = $2::uuid and t.brain_id = $1
                                    and ($4::text[] is null or t.worker = any($4::text[])))
              returning c.id`,
            [brainId, job, how.reason, how.workers ?? null],
          );
    return rows.length;
  });
}

/** Why a gate's answer is refused, in a few words; the caller answers 400. */
export class GateRefusal extends Error {}

/**
 * A person answers a team's gate: what the answer needs is checked and kept, before the item closes. `body` has passed
 * decideBodyFor for a gate.
 */
export async function decideGate(
  tx: Tx,
  item: { id: string; brain_id: string; task_id: string | null; payload: Record<string, unknown> },
  gate: GateKept,
  personId: string,
  body: DecideBody,
): Promise<void> {
  if (item.task_id === null) throw new GateRefusal("the gate names no step");
  const roots = await tx.query<{ root_id: string }>(
    "select root_id::text from task where id = $1 and brain_id = $2",
    [item.task_id, item.brain_id],
  );
  const job = roots[0]?.root_id;
  if (!job) throw new GateRefusal("the gate's step is gone");
  const note = async (text: string) => {
    const done = await addJobNote(tx, job, personId, text);
    if (typeof done === "string") throw new GateRefusal(`the note could not be added (${done})`);
  };
  const keep = (more: Partial<GateKept>) =>
    tx.query(
      "update queue_item set payload = jsonb_set(payload, '{team_gate}', (payload -> 'team_gate') || $2::jsonb) where id = $1",
      [item.id, JSON.stringify(more)],
    );

  if (body.decision === "approve" || body.decision === "fix") {
    await settleProposed(tx, item.brain_id, job, { to: "live", personId });
  }
  if (body.decision === "fix") {
    // A gate with no step after it has no one to read the edit: Düzelt would change nothing.
    if (gate.view.fix === false || gate.onward.to === null) {
      throw new GateRefusal(
        "no step after this gate reads an edit; send it back with a note instead",
      );
    }
    await keep({ fixed: true });
    await note(body.draft ?? "");
  } else if (body.decision === "send_back") {
    const to = body.back_to ?? "";
    const at = gate.view.back_to.findIndex((s) => s.id === to);
    if (at < 0) {
      throw new GateRefusal(`"${to}" is not a step this gate may send back to`);
    }
    await keep({ back: { to } });
    await note(body.note ?? "");
    const workers = gate.view.back_to.slice(at).map((s) => s.label);
    await settleProposed(tx, item.brain_id, job, { to: "rejected", reason: "sent_back", workers });
  } else if (body.decision === "reject") {
    const brainId = item.brain_id;
    await settleProposed(tx, brainId, job, { to: "rejected", reason: body.reason ?? "reject" });
    await inBrain(tx, brainId, () =>
      tx.query(
        `insert into team_case (brain_id, team, step, worker, card_n, queue_item_id, job_id, reason, draft, note, made_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          brainId,
          gate.team,
          gate.step,
          gate.worker,
          gate.card_n,
          item.id,
          job,
          body.reason,
          gate.view.after,
          body.note && body.note !== "" ? body.note : null,
          personId,
        ],
      ),
    );
  }
}

export type TeamCase = {
  id: string;
  step: string;
  worker: string;
  card_n: number;
  reason: string;
  draft: string;
  note: string | null;
  made_at: string;
};

/** A team's open cases in a Brain, newest first, at most `limit`: what the team's test run reads. */
export async function casesOfTeam(
  tx: Tx,
  brainId: string,
  team: string,
  limit = 100,
): Promise<TeamCase[]> {
  return inBrain(tx, brainId, () =>
    tx.query<TeamCase>(
      `select id::text, step, worker, card_n, reason, draft, note, to_json(made_at)#>>'{}' as made_at
         from team_case
        where brain_id = $1 and team = $2 and state = 'active'
        order by made_at desc, id desc
        limit $3`,
      [brainId, team, limit],
    ),
  );
}

/** A3.3: the words of a proposed claim's kind on the gate's card. */
const KIND_WORDS: Record<string, string> = {
  need: "İhtiyaç",
  ask: "İstek",
  promise: "Söz",
  objection: "İtiraz",
  decision: "Karar",
  fact: "Bilgi",
};

/**
 * A3.3: what a job made, for its gate's card when the gated step made no draft of its own (the grader grades the
 * Debriefer's lines): its proposed lines, one a line with its kind; the titles of their files; the job's newest grade
 * (0 to 1); its proposed gaps as what it was unsure of. Null: the job proposed nothing.
 */
export async function draftOfJob(
  tx: Tx,
  brainId: string,
  job: string,
): Promise<{ after: string; sources: string[]; score?: number; unsure: string[] } | null> {
  return inBrain(tx, brainId, async () => {
    const claims = await tx.query<{ kind: string; body: string; title: string | null }>(
      `select c.kind, c.body, r.title
         from claim c left join record r on r.brain_id = c.brain_id and r.id = c.record_id
        where c.brain_id = $1 and c.state = 'proposed'
          and c.task_id in (select t.id from task t where t.root_id = $2::uuid and t.brain_id = $1)
        order by c.created_at, c.id limit 200`,
      [brainId, job],
    );
    if (claims.length === 0) return null;
    const grades = await tx.query<{ total: string }>(
      `select g.total::text from grade g
        where g.brain_id = $1
          and g.task_id in (select t.id from task t where t.root_id = $2::uuid and t.brain_id = $1)
        order by g.created_at desc, g.id limit 1`,
      [brainId, job],
    );
    const lines = claims.filter((c) => c.kind !== "gap");
    const total = grades[0] ? Number(grades[0].total) : undefined;
    return {
      after: lines.map((c) => `${KIND_WORDS[c.kind] ?? c.kind}: ${c.body}`).join("\n"),
      sources: [...new Set(claims.flatMap((c) => (c.title ? [c.title] : [])))],
      ...(total !== undefined && Number.isFinite(total) ? { score: total } : {}),
      unsure: claims.filter((c) => c.kind === "gap").map((c) => c.body),
    };
  });
}
