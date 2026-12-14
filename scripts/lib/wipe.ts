// The wipe to day 0 (board W1; esad's card tap of 14 Dec 2026, 2:26 PM, and his word after it: "no need backup just
// delete them"). It deletes every Brain and everything under it, in the database and in the store of kept files, and
// keeps the people and their sign-ins, the worker cards and the settings (sections, questions, thing types, the shared
// link words, model routes, prices, budgets, the house's money already spent). It is run by hand only, through the
// workflow "wipe" (.github/workflows/wipe.yml, docs/deploy.md "Wipe to day 0"), and then the seed makes our own Brain
// again, empty.
//
// Which rows go is read from the database itself, so a table added by a later migration is not forgotten:
//   - every row of every table that has a column brain_id, whether it names a Brain or not (a house job, a house card
//     and a house line of Geçmiş go too: day 0 is day 0), except the shared link words (relation_kind with no Brain),
//     which the seed would only write again;
//   - in a table without brain_id, the rows that point at a deleted row through a key that does not cascade
//     (share_open, model_batch). Keys that cascade (worker_beat, a customer's sign_in_code) take theirs with them.
// Order: a table is emptied after every table that points at it, the counts (tally, tally_delta) last, as data.md
// "Erasing a Brain" says, and the Brain rows at the very end. Everything is one transaction: it all goes, or nothing.
//
// It runs as the owner of the tables (DATABASE_URL) with hq.all_brains on. A frozen report's links are guarded
// (0017); the guard lets the owner through for the Brain named in hq.danger_clear (0067), so their deletion runs one
// Brain at a time with that setting. It prints counts and table names only: the repository's run logs are public.
// SQL takes parameters only; table and column names come from the catalogue and go through the driver's quoting.

import pg from "pg";

const { escapeIdentifier } = pg;

type Query = Pick<pg.ClientBase, "query">;

/** Tables kept whole although they have a brain_id: only their rows with a Brain go. */
const KEEP_UNBRAINED = new Set(["relation_kind"]);
/** Emptied after every other table, in this order (data.md, "Erasing a Brain"). */
const LAST = ["tally_delta", "tally"];

export type WipeTable = {
  table: string;
  /** "all": every row; "brained": the rows that name a Brain; "points": the rows whose column `column` is set. */
  how: "all" | "brained" | "points";
  /** For "points": the columns whose rows go (each a key that does not cascade into a deleted table). */
  columns?: string[];
};

type Key = { from: string; to: string; column: string; cascades: boolean };

async function keys(db: Query): Promise<Key[]> {
  const rows = await db.query<{ from: string; to: string; column: string; cascades: boolean }>(
    `select f.relname as "from", t.relname as "to", a.attname as "column",
            (c.confdeltype in ('c', 'n', 'd')) as cascades
       from pg_constraint c
       join pg_class f on f.oid = c.conrelid
       join pg_class t on t.oid = c.confrelid
       join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f' and f.relnamespace = 'public'::regnamespace
      order by 1, 2, 3`,
  );
  return rows.rows;
}

/**
 * The tables the wipe empties, in the order it empties them: each one after every table that points at it.
 * Read from the catalogue.
 */
export async function wipePlan(db: Query): Promise<WipeTable[]> {
  const brained = (
    await db.query<{ table: string }>(
      `select c.relname as "table"
         from pg_class c join pg_attribute a on a.attrelid = c.oid
        where c.relkind in ('r', 'p') and c.relnamespace = 'public'::regnamespace
          and a.attname = 'brain_id' and not a.attisdropped
        order by 1`,
    )
  ).rows.map((r) => r.table);
  const all = await keys(db);
  const gone = new Set([...brained, "brain"]);
  const plan = new Map<string, WipeTable>();
  for (const t of brained)
    plan.set(t, { table: t, how: KEEP_UNBRAINED.has(t) ? "brained" : "all" });
  // Rows elsewhere that point at a row that goes, through a key that does not cascade. Repeated until nothing new.
  for (let changed = true; changed; ) {
    changed = false;
    for (const k of all) {
      if (gone.has(k.from) || !gone.has(k.to) || k.cascades) continue;
      const entry = plan.get(k.from) ?? { table: k.from, how: "points" as const, columns: [] };
      if (entry.how === "points" && !entry.columns?.includes(k.column)) {
        entry.columns = [...(entry.columns ?? []), k.column];
        plan.set(k.from, entry);
        changed = true;
      }
    }
  }
  // The order: a table before every table it points at (children first). The counts last, then brain.
  const names = [...plan.keys()].filter((t) => !LAST.includes(t));
  const pointsAt = new Map<string, Set<string>>();
  for (const k of all) {
    if (k.from === k.to) continue;
    if (!pointsAt.has(k.from)) pointsAt.set(k.from, new Set());
    pointsAt.get(k.from)?.add(k.to);
  }
  const ordered: string[] = [];
  const left = new Set(names);
  while (left.size > 0) {
    // Ready: no table still left points at it.
    const ready = [...left]
      .filter((t) => ![...left].some((o) => o !== t && pointsAt.get(o)?.has(t)))
      .sort();
    // A loop of keys between tables: take the rest in name order; the passes of wipe() settle it.
    const take = ready.length > 0 ? ready : [...left].sort();
    for (const t of take) {
      ordered.push(t);
      left.delete(t);
    }
  }
  const out = ordered.map((t) => plan.get(t) as WipeTable);
  for (const t of LAST) {
    const entry = plan.get(t);
    if (entry) out.push(entry);
  }
  out.push({ table: "brain", how: "all" });
  return out;
}

function whereOf(entry: WipeTable): string {
  if (entry.how === "brained") return " where brain_id is not null";
  if (entry.how === "points")
    return ` where ${(entry.columns ?? []).map((c) => `${escapeIdentifier(c)} is not null`).join(" or ")}`;
  return "";
}

/** How many rows of each planned table the wipe would delete (or, after it, are left). */
export async function wipeCounts(db: Query, plan: WipeTable[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const entry of plan) {
    const rows = await db.query<{ n: string }>(
      `select count(*)::text as n from public.${escapeIdentifier(entry.table)}${whereOf(entry)}`,
    );
    out.set(entry.table, Number(rows.rows[0]?.n ?? 0));
  }
  return out;
}

/** What stays, counted, so the log shows the people and settings are still there. */
export const KEPT_TABLES = [
  "person",
  "session",
  "worker_card",
  "worker_switch",
  "section",
  "question",
  "thing_type",
  "model_route",
  "model_price",
  "budget",
  "spend_kept",
] as const;

export async function keptCounts(db: Query): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const t of KEPT_TABLES) {
    const rows = await db.query<{ n: string }>(
      `select count(*)::text as n from public.${escapeIdentifier(t)}`,
    );
    out.set(t, Number(rows.rows[0]?.n ?? 0));
  }
  const shared = await db.query<{ n: string }>(
    "select count(*)::text as n from public.relation_kind where brain_id is null",
  );
  out.set("relation_kind (shared)", Number(shared.rows[0]?.n ?? 0));
  return out;
}

export class WipeError extends Error {
  override name = "WipeError";
}

/**
 * Deletes every Brain and everything under it, in one transaction, on a client signed in as the owner of the
 * tables. Answers how many rows went from each table. Before it commits it counts again: anything left in a planned
 * table rolls the whole transaction back.
 */
export async function wipe(
  client: pg.ClientBase,
  say: (line: string) => void,
): Promise<Map<string, number>> {
  await client.query("begin");
  try {
    await client.query("select set_config('hq.all_brains', 'on', true)");
    // A writer still holding a Brain's rows makes the wipe wait, never forever.
    await client.query("select set_config('lock_timeout', '20s', true)");
    const plan = await wipePlan(client);
    const before = await wipeCounts(client, plan);

    // A frozen report's links: the guard lets the owner through one Brain at a time (0067).
    const reportBrains = await client.query<{ id: string }>(
      "select distinct brain_id::text as id from public.report_claim",
    );
    for (const { id } of reportBrains.rows) {
      await client.query("select set_config('hq.danger_clear', $1, true)", [id]);
      await client.query("delete from public.report_claim where brain_id = $1::uuid", [id]);
    }
    await client.query("select set_config('hq.danger_clear', '', true)");

    // Passes: in the planned order each table goes in one statement. A table some row still points at (a loop of
    // keys, a count a trigger wrote after its table went) waits for the next pass, under a savepoint.
    let left = plan.filter((e) => e.table !== "brain");
    for (let pass = 1; pass <= 3 && left.length > 0; pass++) {
      const next: WipeTable[] = [];
      for (const entry of left) {
        await client.query("savepoint wipe_step");
        try {
          await client.query(
            `delete from public.${escapeIdentifier(entry.table)}${whereOf(entry)}`,
          );
          await client.query("release savepoint wipe_step");
        } catch (e) {
          await client.query("rollback to savepoint wipe_step");
          if ((e as { code?: string }).code !== "23503") throw e;
          next.push(entry);
        }
      }
      // The counts again: deleting facts, files, things and cards writes deltas until the end.
      for (const t of LAST) {
        if (plan.some((e) => e.table === t))
          await client.query(`delete from public.${escapeIdentifier(t)}`);
      }
      left = next;
    }
    // A loop of keys (a task waits on a card, the card names its task): what is left goes in one statement, where
    // the keys are checked only at its end (they are not "restrict"; they are "no action").
    if (left.length > 0) {
      const parts = left.map(
        (e, i) =>
          `w${i} as (delete from public.${escapeIdentifier(e.table)}${whereOf(e)} returning 1)`,
      );
      await client.query(`with ${parts.join(", ")} select 1`);
      for (const t of LAST) {
        if (plan.some((e) => e.table === t))
          await client.query(`delete from public.${escapeIdentifier(t)}`);
      }
      left = [];
    }

    // The Brains last. A copy (copy_of) points at the Brain it came from: copies first, round by round.
    for (let round = 1; round <= 20; round++) {
      const gone = await client.query(
        `delete from public.brain b
          where not exists (select 1 from public.brain c where c.copy_of = b.id and c.id <> b.id)`,
      );
      if ((gone.rowCount ?? 0) === 0) break;
    }

    const after = await wipeCounts(client, plan);
    const still = [...after].filter(([, n]) => n > 0);
    if (still.length > 0) {
      throw new WipeError(
        `Rows were left: ${still.map(([t, n]) => `${t} ${n}`).join(", ")}. Nothing was deleted.`,
      );
    }
    await client.query("commit");
    for (const [t, n] of before) if (n > 0) say(`wipe: ${t} ${n} deleted`);
    return before;
  } catch (e) {
    await client.query("rollback").catch(() => undefined);
    throw e;
  }
}
