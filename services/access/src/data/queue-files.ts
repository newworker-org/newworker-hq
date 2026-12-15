// Contract line E4 (esad, 14 Dec 2026): what the Sorter still asks, as one card a file. The per-fact rows stay in
// queue_item (no migration); this module groups them for GET /api/queue, reads the questions of one file for the
// decision window, and decides all of a file's open items in one piece of work ("Hepsini onayla").
//
// queue_item is not sealed and is read across Brains; the files and facts are sealed, so each Brain is named in turn
// (`inBrain`). SQL takes parameters only.

import type { queueLine } from "@hq/contracts";
import type { z } from "zod";
import { decideItem, QueueRefusal } from "./queue.js";
import { inBrain, type Tx } from "./tx.js";

type QueueLine = z.infer<typeof queueLine>;

/**
 * An open Sorter item: a waiting fact or a clash that carries `payload.reasons`, or a spot check, on a fact of a
 * file. As SQL over the alias `q`. Every other kind of item is not one.
 */
export const IS_SORTER = `(q.record_id is not null and q.claim_id is not null and q.brain_id is not null
  and ((q.kind in ('clash', 'approve') and q.payload ? 'reasons') or (q.kind = 'score' and q.payload ? 'batch_id')))`;

/** The reason a waiting fact is shown under: the first of clash, touches_confirmed, low_confidence, not_compared. */
const BUCKET = `(case when q.kind = 'score' then 'spot'
        when q.payload->'reasons' ? 'clash' then 'clash'
        when q.payload->'reasons' ? 'touches_confirmed' then 'touches_confirmed'
        when q.payload->'reasons' ? 'not_compared' and not (q.payload->'reasons' ? 'low_confidence') then 'not_compared'
        else 'low_confidence' end)`;
const ISO = `to_char(min(q.created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const UUID = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";

/** How many open Sorter items there are (the kept counts include them, a file line stands for many). */
export async function sorterOpen(tx: Tx, brainId: string | null): Promise<number> {
  const r = await tx.query<{ n: string }>(
    `select count(*)::text as n from queue_item q
      where q.state = 'open' and ($1::uuid is null or q.brain_id = $1::uuid) and ${IS_SORTER}`,
    [brainId],
  );
  return Number(r[0]?.n ?? 0);
}

type Group = {
  brain_id: string;
  brain_slug: string;
  brain_name: string;
  record_id: string;
  first_at: string;
  questions: number;
  spots: number;
  clash: number;
  touches_confirmed: number;
  low_confidence: number;
  not_compared: number;
  item_ids: string[];
};

type Ask = NonNullable<QueueLine["file"]>;

/**
 * The file lines (and the upload lines that group them) of the open Sorter items, of one Brain or of every Brain.
 * A file with no open Sorter item gives none. An upload with questions in more than one file is one `upload` line.
 */
export async function fileLines(tx: Tx, brainId: string | null): Promise<QueueLine[]> {
  const groups = await tx.query<Group>(
    `select q.brain_id::text as brain_id, b.slug as brain_slug, b.name as brain_name, q.record_id::text as record_id,
            ${ISO} as first_at, count(*)::int as questions,
            count(*) filter (where ${BUCKET} = 'spot')::int as spots,
            count(*) filter (where ${BUCKET} = 'clash')::int as clash,
            count(*) filter (where ${BUCKET} = 'touches_confirmed')::int as touches_confirmed,
            count(*) filter (where ${BUCKET} = 'low_confidence')::int as low_confidence,
            count(*) filter (where ${BUCKET} = 'not_compared')::int as not_compared,
            array_agg(q.id::text order by q.created_at, q.id) as item_ids
       from queue_item q join brain b on b.id = q.brain_id
      where q.state = 'open' and ($1::uuid is null or q.brain_id = $1::uuid) and ${IS_SORTER}
      group by q.brain_id, b.slug, b.name, q.record_id
      order by min(q.created_at), q.record_id`,
    [brainId],
  );
  if (groups.length === 0) return [];
  const byBrain = new Map<string, Group[]>();
  for (const g of groups) byBrain.set(g.brain_id, [...(byBrain.get(g.brain_id) ?? []), g]);

  type Row = { g: Group; title: string; folder: string | null; batch: string | null; ask: Ask };
  const rows: Row[] = [];
  const uploads = new Map<string, { at: string; files: number; live: number }>();
  for (const [brain, list] of byBrain) {
    const ids = list.map((g) => g.record_id);
    const read = await inBrain(tx, brain, async () => {
      const files = await tx.query<{
        id: string;
        title: string;
        path: string | null;
        batch_id: string | null;
        live: number;
        goes_live: number;
        retire: number;
      }>(
        `select r.id::text as id, r.title, r.path, r.batch_id::text as batch_id,
                (select count(*)::int from claim c where c.brain_id = $1::uuid and c.record_id = r.id and c.state = 'live') as live,
                (select count(*)::int from queue_item q join claim c on c.id = q.claim_id and c.brain_id = $1::uuid
                  where q.state = 'open' and q.record_id = r.id and q.kind in ('clash', 'approve')
                    and ${IS_SORTER} and c.state = 'proposed') as goes_live,
                (select count(distinct o.id)::int
                   from queue_item q
                   cross join lateral jsonb_array_elements_text(
                     case when jsonb_typeof(q.payload->'other_claim_ids') = 'array' then q.payload->'other_claim_ids' else '[]'::jsonb end) x(v)
                   join claim o on o.brain_id = $1::uuid and o.state = 'live'
                                and o.id = (case when x.v ~* '${UUID}' then x.v::uuid end)
                  where q.state = 'open' and q.record_id = r.id and q.kind = 'clash' and ${IS_SORTER}) as retire
           from record r where r.brain_id = $1::uuid and r.id = any($2::uuid[])`,
        [brain, ids],
      );
      const batches = [...new Set(files.flatMap((f) => (f.batch_id ? [f.batch_id] : [])))];
      const ups =
        batches.length === 0
          ? []
          : await tx.query<{ id: string; at: string; files: number; live: number }>(
              `select b.id::text as id, to_char(b.made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at,
                      (select count(*)::int from record r where r.brain_id = $1::uuid and r.batch_id = b.id
                          and r.state not in ('failed', 'skipped')) as files,
                      (select count(*)::int from claim c join record r on r.id = c.record_id and r.brain_id = c.brain_id
                        where c.brain_id = $1::uuid and r.batch_id = b.id and c.state = 'live') as live
                 from batch b where b.brain_id = $1::uuid and b.id = any($2::uuid[])`,
              [brain, batches],
            );
      return { files, ups };
    });
    for (const u of read.ups) uploads.set(u.id, { at: u.at, files: u.files, live: u.live });
    for (const g of list) {
      const f = read.files.find((x) => x.id === g.record_id);
      // A file that is gone (not in this Brain) leaves its items as they are: no card is better than a wrong one.
      if (!f) continue;
      rows.push({
        g,
        title: f.title,
        folder: f.path,
        batch: f.batch_id,
        ask: {
          record_id: g.record_id,
          folder: f.path,
          live_facts: f.live,
          questions: g.questions,
          by_reason: {
            clash: g.clash,
            touches_confirmed: g.touches_confirmed,
            low_confidence: g.low_confidence,
            not_compared: g.not_compared,
          },
          spot_checks: g.spots,
          item_ids: g.item_ids,
          would: { live: f.goes_live, retire: f.retire },
        },
      });
    }
  }
  const out: QueueLine[] = [];
  const grouped = new Map<string, Row[]>();
  for (const r of rows) {
    if (r.batch && uploads.has(r.batch)) {
      const key = `${r.g.brain_id}:${r.batch}`;
      grouped.set(key, [...(grouped.get(key) ?? []), r]);
    }
  }
  const made = new Set<string>();
  for (const r of rows) {
    const key = r.batch ? `${r.g.brain_id}:${r.batch}` : null;
    const members = key ? grouped.get(key) : undefined;
    const brain = { slug: r.g.brain_slug, name: r.g.brain_name };
    if (key && r.batch && members && members.length > 1) {
      if (made.has(key)) continue;
      made.add(key);
      const up = uploads.get(r.batch);
      if (!up) continue;
      out.push({
        id: r.batch,
        kind: "upload",
        title: "",
        state: "open",
        created_at: members.reduce((a, m) => (m.g.first_at < a ? m.g.first_at : a), r.g.first_at),
        brain,
        points_at: null,
        upload: {
          id: r.batch,
          at: up.at,
          files: up.files,
          live_facts: up.live,
          rows: members.map((m) => ({ ...m.ask, title: m.title })),
        },
      });
      continue;
    }
    out.push({
      id: r.g.record_id,
      kind: "file",
      title: r.title,
      state: "open",
      created_at: r.g.first_at,
      brain,
      points_at: { type: "record", id: r.g.record_id },
      file: r.ask,
    });
  }
  return out;
}

/** The fixed one-line note of the Checker's doubt, from the verdict the fact carries. Nothing a person typed. */
function noteOf(kind: string, reason: string, verdict: string | null): string | null {
  if (kind === "score") return "Kaynağıyla uyuşuyor mu?";
  if (reason !== "low_confidence") return null;
  return verdict === "not_sure"
    ? "Denetçi bu bilgiden emin değil."
    : "Bu bilgi eski bilgilerle karşılaştırılamadı.";
}

export type FileAsk = {
  record_id: string;
  title: string;
  brain: { slug: string; name: string };
  items: {
    id: string;
    kind: "approve" | "clash" | "score";
    reason: "clash" | "touches_confirmed" | "low_confidence" | "spot_check";
    new: string;
    old: { sentence: string; file: string | null; page: number | null } | null;
    pick: "old" | "new" | null;
    note: string | null;
  }[];
};

/** GET queue/file/:record_id: the open questions of one file. Null: the file has none. */
export async function fileItems(tx: Tx, recordId: string): Promise<FileAsk | null> {
  const open = await tx.query<{
    id: string;
    kind: "approve" | "clash" | "score";
    brain_id: string;
    brain_slug: string;
    brain_name: string;
    claim_id: string;
    bucket: string;
    other: string | null;
  }>(
    `select q.id::text as id, q.kind, q.brain_id::text as brain_id, b.slug as brain_slug, b.name as brain_name,
            q.claim_id::text as claim_id, ${BUCKET} as bucket,
            case when q.kind = 'clash' and jsonb_typeof(q.payload->'other_claim_ids') = 'array'
                 then q.payload->'other_claim_ids'->>0 end as other
       from queue_item q join brain b on b.id = q.brain_id
      where q.state = 'open' and q.record_id = $1::uuid and ${IS_SORTER}
      order by q.created_at, q.id`,
    [recordId],
  );
  const first = open[0];
  if (!first) return null;
  const brain = first.brain_id;
  const wanted = [
    ...new Set(
      open.flatMap((o) => [
        o.claim_id,
        ...(o.other && new RegExp(UUID, "i").test(o.other) ? [o.other] : []),
      ]),
    ),
  ];
  const { facts, title } = await inBrain(tx, brain, async () => {
    const f = await tx.query<{
      id: string;
      body: string;
      verdict: string | null;
      file: string | null;
      page: number | null;
    }>(
      `select c.id::text as id, c.body, c.check_verdict as verdict, r.title as file, p.page
         from claim c left join record r on r.id = c.record_id and r.brain_id = c.brain_id
                      left join passage p on p.id = c.passage_id
        where c.brain_id = $1::uuid and c.id = any($2::uuid[])`,
      [brain, wanted],
    );
    const t = await tx.query<{ title: string }>(
      "select title from record where brain_id = $1::uuid and id = $2::uuid",
      [brain, recordId],
    );
    return { facts: new Map(f.map((x) => [x.id, x])), title: t[0]?.title ?? "" };
  });
  return {
    record_id: recordId,
    title,
    brain: { slug: first.brain_slug, name: first.brain_name },
    items: open.flatMap((o) => {
      const own = facts.get(o.claim_id);
      if (!own) return [];
      const old = o.other ? facts.get(o.other) : undefined;
      const reason =
        o.bucket === "spot"
          ? "spot_check"
          : o.bucket === "not_compared"
            ? "low_confidence"
            : (o.bucket as "clash" | "touches_confirmed" | "low_confidence");
      return [
        {
          id: o.id,
          kind: o.kind,
          reason,
          new: own.body,
          old: old ? { sentence: old.body, file: old.file, page: old.page } : null,
          pick: reason === "clash" || reason === "touches_confirmed" ? ("new" as const) : null,
          note: noteOf(o.kind, reason, own.verdict),
        },
      ];
    }),
  };
}

/**
 * POST queue/file/:record_id/decide ("Hepsini onayla"): every open Sorter item of the file is decided the way its own
 * "approve" or "take new" does (`decideItem`), in this one piece of work: one refusal rolls back all. An item that an
 * earlier decision closed (its twin) is skipped. Answers what changed.
 */
export async function decideFile(
  tx: Tx,
  recordId: string,
  personId: string,
): Promise<{ decided: number; went_live: number; retired: number }> {
  const open = await tx.query<{ id: string; kind: string; brain_id: string; claim_id: string }>(
    `select q.id::text as id, q.kind, q.brain_id::text as brain_id, q.claim_id::text as claim_id
       from queue_item q
      where q.state = 'open' and q.record_id = $1::uuid and ${IS_SORTER}
      order by q.created_at, q.id`,
    [recordId],
  );
  const first = open[0];
  if (!first) throw new QueueRefusal("not_found");
  const brain = first.brain_id;
  const live = (ids: string[]) =>
    inBrain(tx, brain, async () => {
      const r = await tx.query<{ n: string }>(
        "select count(*)::text as n from claim where brain_id = $1::uuid and id = any($2::uuid[]) and state = 'live'",
        [brain, ids],
      );
      return Number(r[0]?.n ?? 0);
    });
  const older = await tx.query<{ id: string }>(
    `select distinct x.v as id
       from queue_item q
       cross join lateral jsonb_array_elements_text(
         case when jsonb_typeof(q.payload->'other_claim_ids') = 'array' then q.payload->'other_claim_ids' else '[]'::jsonb end) x(v)
      where q.id = any($1::uuid[]) and q.kind = 'clash' and x.v ~* '${UUID}'`,
    [open.map((o) => o.id)],
  );
  const own = [...new Set(open.map((o) => o.claim_id))];
  const olderIds = older.map((o) => o.id);
  const liveBefore = await live(own);
  const oldBefore = olderIds.length === 0 ? 0 : await live(olderIds);
  let decided = 0;
  for (const o of open) {
    const still = await tx.query<{ state: string }>(
      "select state from queue_item where id = $1::uuid",
      [o.id],
    );
    if (still[0]?.state !== "open") continue;
    const decision = o.kind === "clash" ? "take_new" : o.kind === "score" ? "right" : "approve";
    await decideItem(tx, o.id, personId, { decision });
    decided += 1;
  }
  const liveAfter = await live(own);
  const oldAfter = olderIds.length === 0 ? 0 : await live(olderIds);
  return {
    decided,
    went_live: Math.max(0, liveAfter - liveBefore),
    retired: Math.max(0, oldBefore - oldAfter),
  };
}
