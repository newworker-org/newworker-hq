// What the Reader needs from the Brain, beyond passages and claims (task E2). Each function names
// the Brain for its own statements only (inBrain). SQL takes parameters only.

import { trackFile } from "./file-totals.js";
import { noteRoundEvents } from "./round-events.js";
import { inBrain, type Tx } from "./tx.js";
import { hintKeyOf } from "./types.js";

export type RecordInfo = {
  title: string;
  doc_date: string | null;
  doc_date_basis: string | null;
  /** The record service's guess: "tr", "en", or null when it had none. */
  lang: string | null;
  /**
   * CA4: how many files the record's drop has: batch.files, the screen's count when the drop was made, or else the
   * drop's kept count of files so far (tally "files": a drop kept from the command line has no batch row). Null when
   * the record came in no drop. The Reader's lane is chosen by it.
   */
  drop_files?: number | null;
  /** CA4: the slug of the record's Brain. The batch door is on only for a Brain on the list (batch_brains). */
  brain_slug?: string | null;
  /** T8-3: the name of the record's Brain: the Reader is told it always means the Brain itself. */
  brain_name?: string | null;
  /** E5: the kind of the record's Brain (own, company, sector). The link step is on by kind for research Brains. */
  brain_kind?: string | null;
};

/** A record of this Brain: its title and its own date. Null when the Brain has no such record. */
export async function recordInfo(
  tx: Tx,
  brainId: string,
  recordId: string,
): Promise<RecordInfo | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<RecordInfo>(
      `select r.title, r.doc_date::text, r.doc_date_basis, r.lang,
              coalesce((select b.files from batch b where b.brain_id = r.brain_id and b.id = r.batch_id),
                       (select t.n::int from tally_sum t
                         where t.brain_id = r.brain_id and t.batch_id = r.batch_id and t.key = 'files')) as drop_files,
              (select x.slug from brain x where x.id = r.brain_id) as brain_slug,
              (select x.name from brain x where x.id = r.brain_id) as brain_name,
              (select x.kind from brain x where x.id = r.brain_id) as brain_kind
         from record r where r.brain_id = $1 and r.id = $2`,
      [brainId, recordId],
    );
    return rows[0] ?? null;
  });
}

/**
 * The area codes of this Brain's kind of Brain, with their names and what belongs in each: the Brain's own name and
 * definition where it wrote one (brain_section, migration 0039), else the kind's. S3-04 (T8-3): the Reader reads them.
 */
export async function sectionsOfBrain(
  tx: Tx,
  brainId: string,
): Promise<{ code: string; name: string; definition: string | null }[]> {
  return inBrain(tx, brainId, () =>
    tx.query<{ code: string; name: string; definition: string | null }>(
      `select s.code, coalesce(o.name, s.name) as name, coalesce(o.definition, s.definition) as definition
         from section s join brain b on b.kind = s.brain_kind
         left join brain_section o on o.brain_id = b.id and o.code = s.code
        where b.id = $1 order by s.pos`,
      [brainId],
    ),
  );
}

/**
 * The questions a Brain of this Brain's kind tries to answer (the question table, loaded from
 * config/questions.yaml), in the screen's order. The Reader is told them, so it keeps a fact that answers one.
 */
export async function questionsOfBrain(
  tx: Tx,
  brainId: string,
): Promise<{ code: string; body: string }[]> {
  return inBrain(tx, brainId, () =>
    tx.query<{ code: string; body: string }>(
      `select q.code, q.body
         from question q join brain b on b.kind = q.brain_kind
        where b.id = $1 order by q.pos, q.code`,
      [brainId],
    ),
  );
}

export type KeptClaim = {
  kind: string;
  /** T8-3: its area: the link step gives a link the area the Reader's facts of its passage took. */
  section_code: string;
  passage_id: string | null;
  about_id: string | null;
  quote: string | null;
  body: string;
};

/**
 * Task R2: the Reader's end for one record (intake.md, step 4): "read" when every batch was read, "failed" when it
 * failed for a reason that cannot pass, so the record leaves "parsed" and its drop settles, with the file counted
 * as a problem. A record still on its way ("parsed" or "sorted") and not removed moves. Review R2, finding 1: a
 * "failed" record that has passages (the Reader failed it, not the parser) moves to "read" when a later run read it
 * all, so a failure can be repaired. True: it moved.
 */
export async function endReading(
  tx: Tx,
  brainId: string,
  recordId: string,
  state: "read" | "failed",
): Promise<boolean> {
  return inBrain(tx, brainId, async () => {
    const rows = await trackFile(tx, brainId, recordId, () =>
      tx.query(
        `update record r set state = $3
          where r.brain_id = $1 and r.id = $2 and r.removed_at is null
            and (r.state in ('parsed', 'sorted')
                 or (r.state = 'failed' and $3 = 'read'
                     and exists (select 1 from passage p where p.brain_id = $1 and p.record_id = r.id)))
          returning r.id`,
        [brainId, recordId, state],
      ),
    );
    return rows.length === 1;
  });
}

/**
 * Review R2, finding 5 (pnpm engine:settle-read, a one-off): records left "parsed" by a Reader that ended "done"
 * before task R2, whose reading is in fact finished, move to "read", so their drops settle. Finished: a Reader task
 * of the record (not a dry run) is done, and either the record has no text or that task's steps hold an ok "read"
 * for every batch it counted (record:<id> batch i/N, for each i of N). The rest stay "parsed", for pnpm engine:read.
 * Safe to run twice: a record already moved is not "parsed". Returns the ids moved.
 */
export async function settleReadRecords(tx: Tx, brainId: string): Promise<string[]> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string }>(
      `update record r set state = 'read'
        where r.brain_id = $1 and r.state = 'parsed' and r.removed_at is null
          and exists (
            select 1 from task t
             where t.brain_id = $1 and t.worker = 'reader' and t.state = 'done' and not t.dry_run
               and t.input->>'record_id' = r.id::text
               and (not exists (select 1 from passage p where p.brain_id = $1 and p.record_id = r.id)
                    or exists (
                      select 1 from run_step s
                       where s.task_id = t.id and s.verb = 'read' and s.state = 'ok'
                         and s.target ~ ('^record:' || r.id::text || ' batch [0-9]+/[0-9]+$')
                       group by substring(s.target from '/([0-9]+)$')
                      having count(distinct substring(s.target from ' batch ([0-9]+)/'))
                             = min(substring(s.target from '/([0-9]+)$')::int))))
        returning r.id::text`,
      [brainId],
    );
    return rows.map((r) => r.id);
  });
}

/** The claims the Reader already wrote for one record, so a second run writes no doubles. */
export async function keptOfRecord(
  tx: Tx,
  brainId: string,
  recordId: string,
): Promise<KeptClaim[]> {
  return inBrain(tx, brainId, () =>
    tx.query<KeptClaim>(
      `select kind, section_code, passage_id::text, about_id::text, quote, body from claim
        where brain_id = $1 and record_id = $2 and origin = 'worker' and worker = 'reader'
          and state in ('proposed', 'live')`,
      [brainId, recordId],
    ),
  );
}

// T8-3: one name, however it is written. Spaces trimmed and made single, A to Z and the Turkish capitals made small,
// and the four i's (i, ı, I, İ) one letter, so "newworker", "NewWorker" and "Newworker " are one thing. Code and the
// database fold the same way, letter for letter (no locale: a server's lower() would differ from Node's).
const FOLD_FROM = "ABCDEFGHIJKLMNOPQRSTUVWXYZİıŞĞÜÖÇ";
const FOLD_TO = "abcdefghijklmnopqrstuvwxyziişğüöç";
const SPACE = /[ \t\n\r\f\v]+/g;

/** A name in its folded form (T8-3). */
export function foldName(name: string): string {
  let out = "";
  // Only spaces are trimmed, as btrim(…, ' ') does in SQL: String.trim would also take a no-break space.
  for (const ch of name.replace(SPACE, " ").replace(/^ +| +$/g, "")) {
    const at = FOLD_FROM.indexOf(ch);
    out += at < 0 ? ch : (FOLD_TO[at] as string);
  }
  return out;
}

/** The same fold in SQL, for a column (a fixed text: no value is joined in). */
const foldSql = (column: string) =>
  `translate(btrim(regexp_replace(${column}, '[ \t\n\r\f\v]+', ' ', 'g'), ' '), '${FOLD_FROM}', '${FOLD_TO}')`;

/**
 * A thing of this Brain by its name, folded (foldName), and kind. Never a merged one. Null when none. T8-3: the
 * Reader asks across kinds (every kind but a person's for a thing that is not a person), so one name is one thing.
 */
export async function findThing(
  tx: Tx,
  brainId: string,
  name: string,
  kind: string | string[],
): Promise<string | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string }>(
      `select id::text from thing
        where brain_id = $1 and ${foldSql("name")} = $2 and kind = any($3::text[]) and merged_into is null
        order by created_at, id limit 1`,
      [brainId, foldName(name), Array.isArray(kind) ? kind : [kind]],
    );
    return rows[0]?.id ?? null;
  });
}

/**
 * Thread M: every thing of this Brain whose name folds as one of these names does (T8-3) and is not merged, in
 * findThing's order (created_at, id), with its kind, listed under each asked name it matches. findThing(name, kinds)
 * is the first of a name's list whose kind is one of kinds.
 */
export async function thingsNamed(
  tx: Tx,
  brainId: string,
  names: string[],
): Promise<Map<string, { id: string; kind: string }[]>> {
  const out = new Map<string, { id: string; kind: string }[]>(names.map((n) => [n, []]));
  if (names.length === 0) return out;
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{ id: string; folded: string; kind: string }>(
      `select id::text, ${foldSql("name")} as folded, kind from thing
        where brain_id = $1 and ${foldSql("name")} = any($2::text[]) and merged_into is null
        order by created_at, id`,
      [brainId, [...new Set(names.map(foldName))]],
    ),
  );
  for (const r of rows) {
    for (const n of out.keys())
      if (foldName(n) === r.folded) out.get(n)?.push({ id: r.id, kind: r.kind });
  }
  return out;
}

/** The name as the lock of findOrMakeThing keys it: folded (foldName), so every spelling of a name shares it. */
function thingLockName(name: string): string {
  return foldName(name);
}

/** The key of a name's lock in findOrMakeThing: the Brain and the name's normal form. */
export const thingLockKey = (brainId: string, name: string) =>
  `thing:${brainId}:${thingLockName(name)}`;

/**
 * Thread L: the locks of findOrMakeThing for all these names at once, in one fixed order (sorted keys), for a piece of
 * work that finds or makes several things. Two such pieces of work wait for each other and never deadlock, as each
 * takes its locks in the same order. findOrMakeThing's own lock on a name locked here is taken again at once.
 */
export async function lockThingNames(tx: Tx, brainId: string, names: string[]): Promise<void> {
  const keys = [...new Set(names.map((n) => thingLockKey(brainId, n)))].sort();
  if (keys.length === 0) return;
  // Thread M: one statement for all of them. The keys are taken one row after another in the order given (sorted
  // above, "with ordinality" keeps it), so the fixed order holds. A deadlock is still run again by workAgain.
  await tx.query(
    `select count(pg_advisory_xact_lock(hashtextextended(k.key, 0)))
       from (select key from unnest($1::text[]) with ordinality as u(key, n) order by n) k`,
    [keys],
  );
}

/**
 * The thing by its name (folded, T8-3), or a new one. The Reader never merges. With a type (task B5, a key the
 * Brain may use) the thing is looked for under its own kind and under the type's kind, a thing found with
 * no type gets it, and a new one is written with it: the database then sets its area and kind from the type
 * (migration 0016). A thing that already has a type keeps it.
 */
export async function findOrMakeThing(
  tx: Tx,
  brainId: string,
  input: {
    name: string;
    kind: string;
    section: string;
    typeKey?: string | null;
    typeKind?: string;
    /** Other kinds the thing may stand under already (a type sets the kind). */
    alsoKinds?: string[];
    /** Thread M: the caller took this name's lock already (lockThingNames), in this transaction. */
    locked?: boolean;
    /**
     * Thread M: what findThing answers for this name and these kinds now, when the caller already knows it in this
     * transaction (the name locked). Undefined: look.
     */
    found?: string | null;
    /** R2.1: the task that makes it. Under a research round a new thing is the round's "topic" event (0068). */
    madeBy?: string;
  },
): Promise<string> {
  const kinds = [...new Set([...(input.alsoKinds ?? []), input.kind])];
  // A person stays a person: a type of another base is never given to a thing called a person (task B5).
  const typeKey =
    input.typeKey && input.kind === "role" && input.typeKind !== "role" ? null : input.typeKey;
  // Review L1, finding 1: two Readers of one Brain may ask for the same new name at once. The look and the insert
  // are one step per name: a lock for this transaction only, on the Brain and the name's normal form (the key is a
  // parameter, never text in the query). A name in another case or with other spaces shares the lock, which only
  // makes the wait a little wider.
  if (!input.locked) {
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
      thingLockKey(brainId, input.name),
    ]);
  }
  const found =
    input.found !== undefined ? input.found : await findThing(tx, brainId, input.name, kinds);
  if (found) {
    if (typeKey) {
      // The type sets the kind, so a thing that is a person (role) takes only a type whose base is "role".
      await inBrain(tx, brainId, () =>
        tx.query(
          `update thing set type_key = $3
            where brain_id = $1 and id = $2 and type_key is null
              and (kind <> 'role' or $4::text = 'role')`,
          [brainId, found, typeKey, input.typeKind ?? null],
        ),
      );
    }
    return found;
  }
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ id: string }>(
      // Thread L: the time of this statement, not of the transaction: things the Reader makes for one batch share a
      // transaction (thingsInOne) and keep the order they were made in, as when each had its own.
      `insert into thing (brain_id, kind, name, section_code, type_key, created_at)
       values ($1, $2, $3, $4, $5, clock_timestamp())
       returning id::text`,
      [
        brainId,
        typeKey && input.typeKind ? input.typeKind : input.kind,
        input.name,
        input.section,
        typeKey ?? null,
      ],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error("the thing was not written");
    await noteRoundEvents(tx, brainId, input.madeBy, [{ kind: "topic", thingId: id }]);
    return id;
  });
}

/**
 * The group a thing could not be typed into, in its sealed place (migration 0020): one hint per thing, a later
 * one replaces it. `label_key` is the folded label with single dashes (what the table's check holds); a label
 * that folds to nothing writes nothing. Answers whether a row was written.
 */
export async function writeGroupHint(
  tx: Tx,
  brainId: string,
  taskId: string,
  hint: { thingId: string; label: string; plural: string | null },
): Promise<boolean> {
  const label = hint.label.trim().slice(0, 60);
  const labelKey = hintKeyOf(label);
  if (label === "" || labelKey === "") return false;
  const plural = hint.plural?.trim().slice(0, 60) || null;
  return inBrain(tx, brainId, async () => {
    await tx.query(
      `insert into group_hint (brain_id, thing_id, label, label_key, plural, task_id)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (brain_id, thing_id) do update
         set label = excluded.label, label_key = excluded.label_key, plural = excluded.plural,
             task_id = excluded.task_id, created_at = now()`,
      [brainId, hint.thingId, label, labelKey, plural, taskId],
    );
    return true;
  });
}

/** A Reader task for one record, queued by hand (pnpm engine:read). Answers its id. */
export async function queueReadTask(
  tx: Tx,
  input: { brainId: string; recordId: string; budgetUsd: string; dryRun: boolean },
): Promise<string> {
  const rows = await tx.query<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, input, budget_usd, dry_run, state)
     values ($1, 'reader', 'research', 'hand', jsonb_build_object('record_id', $2::text), $3::numeric,
             $4, 'queued') returning id::text`,
    [input.brainId, input.recordId, input.budgetUsd, input.dryRun],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error("the task was not written");
  return id;
}
