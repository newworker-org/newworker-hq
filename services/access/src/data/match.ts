// The Matcher's reads and writes (product/specs/engine.md, section 4). Every function names the
// Brain for its own statements (inBrain), so the seal decides row by row. SQL takes parameters
// only. The rules live in src/work/match.ts and are pure; this file reads, applies, and nothing else.
//
// A merge sets thing.merged_into and never rewrites claim.about_id, so each fact keeps its first
// thing and undo is exact. The level of the thing it was merged into is worked out by the
// database (migration 0007), never here.

import { type BrainLife, isClosedLife } from "@hq/contracts";
import type { MatchAction, MatchInput } from "../work/match.js";
import type { CountInput } from "../work/things-count.js";
import { writeHistory } from "./history.js";
import { ownLine } from "./rules.js";
import { inBrain, type Tx } from "./tx.js";

type ThingRow = {
  id: string;
  kind: string;
  name: string;
  aliases: string[];
  merged_into: string | null;
  created_ms: string;
  signs: number;
  anchored: boolean;
};

/**
 * What the rules need from one Brain: things with their signs, checked keys, a first claim per thing, old matches.
 * subgroupAt: the line of this Brain's slug (config/things.yaml); left out, every thing is a subgroup.
 */
export async function loadForMatch(
  tx: Tx,
  brainId: string,
  sharedLocalParts: ReadonlySet<string>,
  subgroupAt: (slug: string) => number = () => 0,
): Promise<MatchInput> {
  return inBrain(tx, brainId, async () => {
    // Signs as the Map counts them (data/brains.ts): live claims about it and live links to it, each once, with those
    // of every thing merged into it (any chain, any kind) counted once on the thing it went into; a merged thing
    // itself has none. Anchored: one of them made by a person, or a hard key on a live claim about one of them.
    const things = await tx.query<ThingRow>(
      `with recursive tree (id, root, made_by) as (
         select t.id, t.id, t.made_by from thing t where t.brain_id = $1 and t.merged_into is null
         union all
         select t.id, tr.root, t.made_by from thing t join tree tr on t.merged_into = tr.id where t.brain_id = $1
       ), signs as (
         select x.root as id, count(distinct x.cid)::int as n, bool_or(x.keyed) as keyed
           from (select tr.root, c.id as cid, c.key_kind is not null as keyed
                   from claim c join tree tr on tr.id = c.about_id
                  where c.brain_id = $1 and c.state = 'live'
                 union all
                 select tr.root, c.id, false from claim c join tree tr on tr.id = c.to_id
                  where c.brain_id = $1 and c.state = 'live' and c.kind = 'relation') x
          group by x.root
       ), made as (
         select root, bool_or(made_by is not null) as made from tree group by root
       )
       select t.id::text, t.kind, t.name, t.aliases, t.merged_into::text,
              (extract(epoch from t.created_at) * 1000)::bigint::text as created_ms,
              case when t.merged_into is null then coalesce(g.n, 0) else 0 end as signs,
              (t.merged_into is null and (coalesce(m.made, false) or coalesce(g.keyed, false))) as anchored
         from thing t left join signs g on g.id = t.id left join made m on m.root = t.id
        where t.brain_id = $1 and t.kind in ('role', 'org', 'company', 'project', 'build')`,
      [brainId],
    );
    const slug = await tx.query<{ slug: string }>("select slug from brain where id = $1", [
      brainId,
    ]);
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
        signs: t.signs,
        anchored: t.anchored,
      })),
      keys: keys.map((k) => ({
        claimId: k.id,
        aboutId: k.about_id,
        keyKind: k.key_kind,
        keyValue: k.key_value,
        namedInPassage: Number(k.named),
      })),
      firstClaim: Object.fromEntries(first.map((f) => [f.about_id, f.id])),
      // S6.1: the Brain's own line (Ayarlar, Alanlar) wins over the file's.
      subgroupAt: (await ownLine(tx, brainId)) ?? (slug[0] ? subgroupAt(slug[0].slug) : 0),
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
  role: "Bu iki kişi aynı kişi mi?",
  org: "Bu iki şirket aynı şirket mi?",
  company: "Bu iki şirket aynı şirket mi?",
  project: "Bu iki proje aynı proje mi?",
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
          QUEUE_TITLE[kindOf(action.a)] ?? "Bu ikisi aynı şey mi?",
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

/**
 * T8-5: what the count and the merge list need from one Brain (src/work/things-count.ts). Read only. Signs as the Map
 * counts them (data/brains.ts): live claims about a thing and live links to it, each once.
 */
export async function readForCount(tx: Tx, brainId: string): Promise<CountInput> {
  return inBrain(tx, brainId, async () => {
    const own = await tx.query<{ name: string }>("select name from brain where id = $1", [brainId]);
    const things = await tx.query<{
      id: string;
      name: string;
      kind: string;
      signs: number;
      anchored: boolean;
      created_ms: string;
      members: string[];
      names: string[];
    }>(
      `with recursive tree (id, root, made_by) as (
         select t.id, t.id, t.made_by from thing t where t.brain_id = $1 and t.merged_into is null
         union all
         select t.id, tr.root, t.made_by from thing t join tree tr on t.merged_into = tr.id where t.brain_id = $1
       ), signs as (
         -- as the Map counts them (data/brains.ts): a merged thing's facts and links count on the thing it went into
         select x.id, count(distinct x.cid)::int as n, bool_or(x.keyed) as keyed
           from (select tr.root as id, c.id as cid, c.key_kind is not null as keyed
                   from claim c join tree tr on tr.id = c.about_id
                  where c.brain_id = $1 and c.state = 'live'
                 union all
                 select tr.root, c.id, false from claim c join tree tr on tr.id = c.to_id
                  where c.brain_id = $1 and c.state = 'live' and c.kind = 'relation') x
          group by x.id
       )
       select t.id::text, t.name, t.kind, coalesce(g.n, 0) as signs,
              (exists (select 1 from tree m where m.root = t.id and m.made_by is not null)
               or coalesce(g.keyed, false)) as anchored,
              -- the order decideMatch keeps (created_at, id), as a rank: the older stays
              (row_number() over (order by t.created_at, t.id))::text as created_ms,
              (select array_agg(m.id::text order by m.id) from tree m where m.root = t.id) as members,
              (select array_agg(n order by n) from tree m join thing u on u.id = m.id,
                      unnest(array[u.name] || u.aliases) n where m.root = t.id) as names
         from thing t left join signs g on g.id = t.id
        where t.brain_id = $1 and t.merged_into is null
        order by t.created_at, t.id`,
      [brainId],
    );
    const titles = await tx.query<{ title: string }>(
      "select distinct title from record where brain_id = $1",
      [brainId],
    );
    const refused = await tx.query<{ a: string; b: string }>(
      "select a_id::text as a, b_id::text as b from thing_match where brain_id = $1 and state = 'refused'",
      [brainId],
    );
    return {
      own: own[0]?.name ?? "",
      things: things.map((t) => ({
        id: t.id,
        name: t.name,
        kind: t.kind,
        signs: t.signs,
        anchored: t.anchored,
        createdMs: Number(t.created_ms),
        members: t.members ?? [t.id],
        names: t.names ?? [t.name],
      })),
      titles: titles.map((r) => r.title),
      refused,
    };
  });
}

export type ListMerge = {
  keep: string;
  into: string;
  /** merged: done now. Else why not: already (merged before), refused (a person refused the pair), gone (a thing is
   * no longer there, or one already leads to the other). */
  outcome: "merged" | "already" | "refused" | "gone";
  matchId: string | null;
};

/**
 * T8-5: a person's yes to the merge list. Each pair is merged as a person merges a "Aynı mı?" card (decideMatch): a
 * match row in state merged with their name, and merged_into on the newer thing, so "Geri al" (undoMerge) is exact. A
 * pair that already has a row uses it; a refused pair is never merged. All pairs or none.
 */
export async function mergeByList(
  tx: Tx,
  brainId: string,
  pairs: { keep: string; into: string }[],
  personId: string,
): Promise<ListMerge[]> {
  return inBrain(tx, brainId, async () => {
    const out: ListMerge[] = [];
    for (const p of pairs) {
      const found = await tx.query<{ id: string; state: string }>(
        `select id::text, state from thing_match
          where brain_id = $1 and least(a_id, b_id) = least($2::uuid, $3::uuid)
            and greatest(a_id, b_id) = greatest($2::uuid, $3::uuid)`,
        [brainId, p.keep, p.into],
      );
      let row = found[0];
      if (row?.state === "merged") {
        out.push({ ...p, outcome: "already", matchId: row.id });
        continue;
      }
      if (row?.state === "refused") {
        out.push({ ...p, outcome: "refused", matchId: row.id });
        continue;
      }
      if (!row) {
        const made = await tx.query<{ id: string }>(
          `insert into thing_match (brain_id, a_id, b_id, basis, state, by_worker)
           select $1, a.id, b.id, 'suggested', 'suggested', 'engine:things'
             from thing a, thing b
            where a.brain_id = $1 and a.id = $2 and a.merged_into is null
              and b.brain_id = $1 and b.id = $3 and b.merged_into is null
           returning id::text`,
          [brainId, p.keep, p.into],
        );
        if (!made[0]) {
          out.push({ ...p, outcome: "gone", matchId: null });
          continue;
        }
        row = { id: made[0].id, state: "suggested" };
      }
      const merged = await decideMatch(tx, brainId, row.id, personId, true);
      // A "Aynı mı?" card that waited for this pair is done. A card a person already closed stays as they left it.
      if (merged) {
        await tx.query(
          `update queue_item set state = 'done', decision = 'merged from the merge list'
            where brain_id = $1 and kind = 'match' and state = 'open' and payload->>'match_id' = $2`,
          [brainId, row.id],
        );
      }
      out.push({ ...p, outcome: merged ? "merged" : "gone", matchId: row.id });
    }
    return out;
  });
}

export type ListCards = {
  /** Cards made now. */
  made: number;
  /** Pairs that have a match row already (a card, a merge or a refusal): never a second card. */
  there: number;
  /** Pairs whose thing is no longer there, or merged since the list was made. */
  gone: number;
  /** Merge-list cards still open before this run. */
  waiting: number;
  /** Pairs left for a later run, over the limit. */
  later: number;
};

/**
 * T8-5: the merge list as "Aynı mı?" cards. Each pair becomes the same suggestion the Matcher makes (a suggested
 * match row and a card in Bekleyen), by "engine:things". Nothing is merged: a person's yes on the card merges
 * (decideMatch); undoMerge undoes it exactly. At most `limit` merge-list cards are open at a time, counted with those
 * still open from before, and a pair that has any match row gets no card again. Pairs go in the order given.
 */
export async function suggestFromList(
  tx: Tx,
  brainId: string,
  pairs: { keep: string; into: string }[],
  limit: number,
): Promise<ListCards> {
  return inBrain(tx, brainId, async () => {
    const open = await tx.query<{ n: string }>(
      `select count(*)::text as n from queue_item
        where brain_id = $1 and kind = 'match' and state = 'open' and worker = 'engine:things'`,
      [brainId],
    );
    const waiting = Number(open[0]?.n ?? 0);
    const out: ListCards = { made: 0, there: 0, gone: 0, waiting, later: 0 };
    let room = Math.max(0, limit - waiting);
    for (const p of pairs) {
      const found = await tx.query<{ id: string }>(
        `select id::text from thing_match
          where brain_id = $1 and least(a_id, b_id) = least($2::uuid, $3::uuid)
            and greatest(a_id, b_id) = greatest($2::uuid, $3::uuid)`,
        [brainId, p.keep, p.into],
      );
      if (found[0]) {
        out.there += 1;
        continue;
      }
      if (room === 0) {
        out.later += 1;
        continue;
      }
      const kind = await tx.query<{ kind: string }>(
        "select kind from thing where brain_id = $1 and id = $2",
        [brainId, p.keep],
      );
      const made = await tx.query<{ id: string }>(
        `insert into thing_match (brain_id, a_id, b_id, basis, state, by_worker)
         select $1, a.id, b.id, 'suggested', 'suggested', 'engine:things'
           from thing a, thing b
          where a.brain_id = $1 and a.id = $2 and a.merged_into is null
            and b.brain_id = $1 and b.id = $3 and b.merged_into is null
         returning id::text`,
        [brainId, p.keep, p.into],
      );
      const row = made[0];
      if (!row) {
        out.gone += 1;
        continue;
      }
      await tx.query(
        `insert into queue_item (brain_id, kind, title, payload, worker)
         values ($1, 'match', $2, $3::jsonb, 'engine:things')`,
        [
          brainId,
          QUEUE_TITLE[kind[0]?.kind ?? ""] ?? "Bu ikisi aynı şey mi?",
          JSON.stringify({ match_id: row.id, a_id: p.keep, b_id: p.into }),
        ],
      );
      out.made += 1;
      room -= 1;
    }
    return out;
  });
}

export type MergeUndo =
  | { ok: { match_id: string } }
  | { refused: "not_found" | "brain_archived" | "not_undoable" };

/**
 * POST merges/:item_id/undo (contract list 1, line 42; T8-5c): Geri al on a merge a person made with "Aynı" on an
 * "Aynı mı?" card. The card names the match row; undoMerge takes the thing that went in back out and refuses the pair.
 * Only while the two are still merged as the row says (once the thing that went in has been merged on into another thing, or the merge was undone
 * already, it is "not_undoable"; the kept thing merged into a third one does not stop it). Geçmiş gets the "undo" line, with the card as its source, so the decision line shows it taken back.
 */
export async function undoMergeOfItem(
  tx: Tx,
  slug: string,
  itemId: string,
  personId: string,
): Promise<MergeUndo> {
  const brain = (
    await tx.query<{ id: string; life: BrainLife }>(
      "select id::text, life from brain where slug = $1",
      [slug],
    )
  )[0];
  if (!brain) return { refused: "not_found" };
  return inBrain(tx, brain.id, async () => {
    const card = (
      await tx.query<{
        match_id: string | null;
        title: string;
        state: string;
        decision: string | null;
      }>(
        `select payload->>'match_id' as match_id, title, state, decision from queue_item
          where brain_id = $1 and id = $2 and kind = 'match'`,
        [brain.id, itemId],
      )
    )[0];
    if (!card?.match_id || !/^[0-9a-f-]{36}$/.test(card.match_id)) return { refused: "not_found" };
    if (isClosedLife(brain.life)) return { refused: "brain_archived" };
    if (card.state !== "done" || card.decision !== "approve") return { refused: "not_undoable" };
    // Still merged as the row says: one of the two points straight at the other.
    const merged = await tx.query<{ id: string }>(
      `select m.id::text from thing_match m
         join thing a on a.brain_id = m.brain_id and a.id = m.a_id
         join thing b on b.brain_id = m.brain_id and b.id = m.b_id
        where m.brain_id = $1 and m.id = $2 and m.state = 'merged'
          and (a.merged_into = b.id or b.merged_into = a.id)
        for update of m`,
      [brain.id, card.match_id],
    );
    if (!merged[0]) return { refused: "not_undoable" };
    if (!(await undoMerge(tx, brain.id, card.match_id, personId)))
      return { refused: "not_undoable" };
    await writeHistory(tx, {
      brainId: brain.id,
      kind: "undo",
      act: "merge",
      personId,
      target: card.title,
      source: "queue_item",
      sourceId: itemId,
      detail: { match_id: card.match_id },
    });
    return { ok: { match_id: card.match_id } };
  });
}

export type MergeOfItem = {
  match_id: string;
  state: "suggested" | "merged" | "refused";
  a: { id: string; name: string; source: string | null };
  b: { id: string; name: string; source: string | null };
  undoable: boolean;
};

/**
 * GET merges/:item_id (T8-5c): the two things an "Aynı mı?" card named, as its Geçmiş line shows them, and whether
 * Geri al (undoMergeOfItem) would take the merge back now. Null: no such Brain, or no match card there.
 */
export async function mergeOfItem(
  tx: Tx,
  slug: string,
  itemId: string,
): Promise<MergeOfItem | null> {
  const brain = (
    await tx.query<{ id: string; life: BrainLife }>(
      "select id::text, life from brain where slug = $1",
      [slug],
    )
  )[0];
  if (!brain) return null;
  return inBrain(tx, brain.id, async () => {
    const rows = await tx.query<{
      match_id: string;
      state: MergeOfItem["state"];
      a_id: string;
      a_name: string;
      a_src: string | null;
      b_id: string;
      b_name: string;
      b_src: string | null;
      approved: boolean;
      together: boolean;
    }>(
      `select m.id::text as match_id, m.state, ta.id::text as a_id, ta.name as a_name, tb.id::text as b_id,
              tb.name as b_name,
              (select r.title from claim c join record r on r.id = c.record_id and r.brain_id = $1
                where c.brain_id = $1 and c.about_id = ta.id order by c.created_at, c.id limit 1) as a_src,
              (select r.title from claim c join record r on r.id = c.record_id and r.brain_id = $1
                where c.brain_id = $1 and c.about_id = tb.id order by c.created_at, c.id limit 1) as b_src,
              (q.state = 'done' and q.decision = 'approve') as approved,
              (ta.merged_into = tb.id or tb.merged_into = ta.id) as together
         from queue_item q
         join thing_match m on m.brain_id = q.brain_id and m.id::text = q.payload->>'match_id'
         join thing ta on ta.brain_id = m.brain_id and ta.id = m.a_id
         join thing tb on tb.brain_id = m.brain_id and tb.id = m.b_id
        where q.brain_id = $1 and q.id = $2 and q.kind = 'match'`,
      [brain.id, itemId],
    );
    const r = rows[0];
    if (!r) return null;
    return {
      match_id: r.match_id,
      state: r.state,
      a: { id: r.a_id, name: r.a_name, source: r.a_src },
      b: { id: r.b_id, name: r.b_name, source: r.b_src },
      undoable: r.approved && r.state === "merged" && r.together && !isClosedLife(brain.life),
    };
  });
}
