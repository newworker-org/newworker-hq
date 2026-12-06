// The Matcher's reads and writes (product/specs/engine.md, section 4). Every function names the
// Brain for its own statements (inBrain), so the seal decides row by row. SQL takes parameters
// only. The rules live in src/work/match.ts and are pure; this file reads, applies, and nothing else.
//
// A merge sets thing.merged_into and never rewrites claim.about_id, so each fact keeps its first
// thing and undo is exact. The level of the thing it was merged into is worked out by the
// database (migration 0007), never here.

import type { MatchAction, MatchInput } from "../work/match.js";
import { inBrain, type Tx } from "./tx.js";

type ThingRow = {
  id: string;
  kind: string;
  name: string;
  aliases: string[];
  merged_into: string | null;
  created_ms: string;
};

/** What the rules need from one Brain: things, checked keys, a first claim per thing, old matches. */
export async function loadForMatch(
  tx: Tx,
  brainId: string,
  sharedLocalParts: ReadonlySet<string>,
): Promise<MatchInput> {
  return inBrain(tx, brainId, async () => {
    const things = await tx.query<ThingRow>(
      `select id::text, kind, name, aliases, merged_into::text,
              (extract(epoch from created_at) * 1000)::bigint::text as created_ms
         from thing
        where brain_id = $1 and kind in ('role', 'org', 'company', 'project', 'build')`,
      [brainId],
    );
    // A key counts only on a live fact that is Checked or Confirmed. Its passage must name one
    // thing of its own kind (person, company or project): every thing a live or proposed fact of
    // that passage is about or points to is counted. Names with no fact are not seen here.
    const keys = await tx.query<{
      id: string;
      about_id: string;
      key_kind: string;
      key_value: string;
      named: string;
    }>(
      `select c.id::text, c.about_id::text, c.key_kind, c.key_value,
              case when c.passage_id is null then 0 else
                (select count(distinct n.thing_id) from (
                   select unnest(array[x.about_id, x.to_id]) as thing_id
                     from claim x
                    where x.brain_id = $1 and x.passage_id = c.passage_id
                      and x.state in ('live', 'proposed')) n
                  join thing t on t.id = n.thing_id
                  where (t.kind = 'role') = (me.kind = 'role')
                    and (t.kind = 'project') = (me.kind = 'project'))
              end::text as named
         from claim c join thing me on me.id = c.about_id
        where c.brain_id = $1 and c.key_kind is not null and c.about_id is not null
          and c.state = 'live' and c.trust in ('checked', 'confirmed')`,
      [brainId],
    );
    const first = await tx.query<{ about_id: string; id: string }>(
      `select distinct on (about_id) about_id::text, id::text
         from claim
        where brain_id = $1 and about_id is not null and state = 'live'
          and trust in ('checked', 'confirmed')
        order by about_id, created_at, id`,
      [brainId],
    );
    const existing = await tx.query<{
      id: string;
      a_id: string;
      b_id: string;
      basis: "hard_key" | "suggested";
      state: "suggested" | "merged" | "refused";
    }>(
      "select id::text, a_id::text, b_id::text, basis, state from thing_match where brain_id = $1",
      [brainId],
    );
    return {
      things: things.map((t) => ({
        id: t.id,
        kind: t.kind,
        name: t.name,
        aliases: t.aliases,
        mergedInto: t.merged_into,
        createdMs: Number(t.created_ms),
      })),
      keys: keys.map((k) => ({
        claimId: k.id,
        aboutId: k.about_id,
        keyKind: k.key_kind,
        keyValue: k.key_value,
        namedInPassage: Number(k.named),
      })),
      firstClaim: Object.fromEntries(first.map((f) => [f.about_id, f.id])),
      existing: existing.map((e) => ({
        id: e.id,
        aId: e.a_id,
        bId: e.b_id,
        basis: e.basis,
        state: e.state,
      })),
      sharedLocalParts,
    };
  });
}

export type AppliedMatch = {
  action: MatchAction;
  /** The match row that was written or changed (not for "apart"). */
  matchId: string | null;
};

const QUEUE_TITLE: Record<string, string> = {
  role: "Are these two people the same person?",
  org: "Are these two companies the same company?",
  company: "Are these two companies the same company?",
  project: "Are these two projects the same project?",
};

/**
 * Writes what the rules decided, in this Brain, all or none. A merge: a "hard_key" match row in
 * state merged, and merged_into on the newer thing. A suggestion: a match row and a Queue item of
 * kind "match" that holds ids only. Ids of another Brain are refused by the keys of the tables.
 */
export async function applyMatches(
  tx: Tx,
  brainId: string,
  by: { taskId: string; worker: string },
  actions: MatchAction[],
  kindOf: (thingId: string) => string,
): Promise<AppliedMatch[]> {
  return inBrain(tx, brainId, async () => {
    const done: AppliedMatch[] = [];
    for (const action of actions) {
      if (action.kind === "apart") {
        done.push({ action, matchId: null });
        continue;
      }
      if (action.kind === "merge") {
        let matchId = action.upgrades;
        if (matchId) {
          // The row now says which thing stays (a_id) and which went in (b_id), so undo is exact.
          // A person may have refused it since the plan was read: then nothing is merged.
          const up = await tx.query<{ id: string }>(
            `update thing_match set basis = 'hard_key', state = 'merged', evidence = $3::uuid[],
                                    by_worker = $4, a_id = $5, b_id = $6
              where brain_id = $1 and id = $2 and state = 'suggested' returning id::text`,
            [brainId, matchId, action.evidence, by.worker, action.survivor, action.merged],
          );
          if (up.length !== 1) {
            throw new Error(
              "a person decided this match while the Matcher ran: nothing was merged",
            );
          }
          // Its Queue card is done. A card a person already closed stays as they left it.
          await tx.query(
            `update queue_item set state = 'done', decision = 'merged on an exact key'
              where brain_id = $1 and kind = 'match' and state = 'open'
                and payload->>'match_id' = $2`,
            [brainId, matchId],
          );
        } else {
          const rows = await tx.query<{ id: string }>(
            `insert into thing_match (brain_id, a_id, b_id, basis, evidence, state, by_worker)
             values ($1, $2, $3, 'hard_key', $4::uuid[], 'merged', $5) returning id::text`,
            [brainId, action.survivor, action.merged, action.evidence, by.worker],
          );
          matchId = rows[0]?.id ?? null;
        }
        const moved = await tx.query<{ id: string }>(
          `update thing set merged_into = $2 where brain_id = $1 and id = $3 and merged_into is null
           returning id::text`,
          [brainId, action.survivor, action.merged],
        );
        if (moved.length !== 1) throw new Error("the merge did not find its thing in this Brain");
        done.push({ action, matchId });
        continue;
      }
      const rows = await tx.query<{ id: string }>(
        `insert into thing_match (brain_id, a_id, b_id, basis, evidence, state, by_worker)
         values ($1, $2, $3, 'suggested', $4::uuid[], 'suggested', $5) returning id::text`,
        [brainId, action.a, action.b, action.evidence, by.worker],
      );
      const matchId = rows[0]?.id ?? "";
      await tx.query(
        `insert into queue_item (brain_id, kind, title, payload, task_id, worker)
         values ($1, 'match', $2, $3::jsonb, $4, $5)`,
        [
          brainId,
          QUEUE_TITLE[kindOf(action.a)] ?? "Are these two things the same?",
          JSON.stringify({ match_id: matchId, a_id: action.a, b_id: action.b }),
          by.taskId,
          by.worker,
        ],
      );
      done.push({ action, matchId });
    }
    return done;
  });
}

/**
 * A person undoes a merge: the merged thing comes out again, as it was, and the pair is marked
 * refused with the person's name, so it is never merged or suggested again. Answers false when
 * this Brain holds no such merge.
 */
export async function undoMerge(
  tx: Tx,
  brainId: string,
  matchId: string,
  personId: string,
): Promise<boolean> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ a_id: string; b_id: string }>(
      `update thing_match set state = 'refused', decided_by = $3, decided_at = now()
        where brain_id = $1 and id = $2 and state = 'merged' returning a_id::text, b_id::text`,
      [brainId, matchId, personId],
    );
    const m = rows[0];
    if (!m) return false;
    // Whichever of the two points at the other comes out. None: the merge is not what the row says.
    const out = await tx.query<{ id: string }>(
      `update thing set merged_into = null
        where brain_id = $1 and ((id = $2 and merged_into = $3) or (id = $3 and merged_into = $2))
        returning id::text`,
      [brainId, m.a_id, m.b_id],
    );
    if (out.length !== 1)
      throw new Error("the merge could not be undone: the two things are not merged");
    return true;
  });
}

/**
 * A person decides a suggested match (Bekleyen). Approve merges the pair as the Matcher merges one: the older thing
 * stays, the newer goes into it, and the row says so (a_id stays, b_id went in). Dismiss marks the pair refused, so it
 * is never merged or suggested again. Answers false when the row is no longer a suggestion: the caller closes the item only.
 */
export async function decideMatch(
  tx: Tx,
  brainId: string,
  matchId: string,
  personId: string,
  approve: boolean,
): Promise<boolean> {
  return inBrain(tx, brainId, async () => {
    if (!approve) {
      const out = await tx.query(
        `update thing_match set state = 'refused', decided_by = $3, decided_at = now()
          where brain_id = $1 and id = $2 and state = 'suggested' returning id`,
        [brainId, matchId, personId],
      );
      return out.length === 1;
    }
    // The suggestion, locked; the older thing of the pair stays and the newer goes into it.
    const found = await tx.query<{ older: string; newer: string }>(
      `select case when (a.created_at, a.id) <= (b.created_at, b.id) then a.id else b.id end::text as older,
              case when (a.created_at, a.id) <= (b.created_at, b.id) then b.id else a.id end::text as newer
         from thing_match m
         join thing a on a.brain_id = m.brain_id and a.id = m.a_id
         join thing b on b.brain_id = m.brain_id and b.id = m.b_id
        where m.brain_id = $1 and m.id = $2 and m.state = 'suggested'
          for update of m`,
      [brainId, matchId],
    );
    const pair = found[0];
    if (!pair) return false;
    // The newer thing may have been merged since (by the Matcher on a hard key, or by a person), or the older may
    // already lead to it: then there is nothing to merge, and the caller closes the item only.
    const moved = await tx.query(
      `with recursive up (id, n) as (
         select $2::uuid, 0
         union all
         select t.merged_into, up.n + 1 from up join thing t on t.brain_id = $1 and t.id = up.id
          where t.merged_into is not null and up.n < 1000)
       update thing set merged_into = $2::uuid
        where brain_id = $1 and id = $3::uuid and merged_into is null
          and not exists (select 1 from up where up.id = $3::uuid)
       returning id`,
      [brainId, pair.older, pair.newer],
    );
    if (moved.length !== 1) return false;
    await tx.query(
      `update thing_match set state = 'merged', decided_by = $3, decided_at = now(), a_id = $4::uuid, b_id = $5::uuid
        where brain_id = $1 and id = $2 and state = 'suggested'`,
      [brainId, matchId, personId, pair.older, pair.newer],
    );
    return true;
  });
}

/** A task for the Matcher that waits to be taken: no money, a hand-started run (pnpm engine:match). */
export async function queueMatchTask(tx: Tx, brainId: string): Promise<string> {
  const rows = await tx.query<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, budget_usd, state)
     values ($1, 'matcher', 'match', 'hand', 0, 'queued') returning id::text`,
    [brainId],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error("the task was not written");
  return id;
}
