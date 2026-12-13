// Making and extending a share link (api.md C11; task S4B). Signed-in work, as hq_app. The guest's side is
// data/guest.ts. The token and the code are made by the route and arrive here only as hashes: nothing in this file
// can write them down, log them or audit them.

import { type BrainLife, isClosedLife } from "@hq/contracts";
import type { DbPool } from "../platform/types.js";
import { writeAudit } from "./audit.js";
import { inBrain, type Tx, work } from "./tx.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type LinkRow = {
  id: string;
  report_id: string | null;
  sections: string[];
  expires_at: string;
  revoked_at: string | null;
  locked: boolean;
  tries: number;
  /**
   * Contract line F3.2: the page opens of this link (rows of `share_open` with no part, contract line F5.6), and the
   * newest one's moment.
   */
  opens: number;
  last_opened_at: string | null;
  /** Contract line F5.5: who the link was made for ("Kimin için"); null on links made before 0080. Brain data. */
  made_for: string | null;
};

export type MakeLink = {
  reportId: string;
  /** Given by the person; null: every section of the Brain's kind that is not ours only. */
  sections: string[] | null;
  days: number;
  personId: string;
  tokenHash: string;
  codeHash: string;
  /** Contract line F5.5: "Kimin için", already trimmed and checked by the route; null when the screen sent none. */
  madeFor: string | null;
};

export type Made = { link: LinkRow } | { refused: "not_found" | "brain_archived" | "bad_request" };

type Inserted = Omit<LinkRow, "expires_at" | "revoked_at" | "locked"> & {
  expires_at: Date;
  revoked_at: Date | null;
  locked_at: Date | null;
};

const iso = (d: Date | null) => (d === null ? null : d.toISOString());

/** A report of this Brain that is a frozen room edition, as a link may carry. At most 6 statements in all. */
export async function makeLink(pool: DbPool, slug: string, input: MakeLink): Promise<Made> {
  try {
    return await work(pool, async (tx) => {
      const brains = await tx.query<{ id: string; kind: string; life: BrainLife }>(
        "select id::text, kind, life from brain where slug = $1",
        [slug],
      );
      const brain = brains[0];
      if (!brain) return { refused: "not_found" as const };
      if (isClosedLife(brain.life)) return { refused: "brain_archived" as const };
      if (!UUID.test(input.reportId)) return { refused: "not_found" as const };
      return inBrain(tx, brain.id, async () => {
        // The report and the sections of the Brain's kind in one read (scalar subquery: still one statement).
        const found = await tx.query<{ room: boolean; frozen: boolean; codes: string[] }>(
          `select r.room, r.frozen,
                  (select coalesce(array_agg(s.code order by s.pos), '{}') from section s
                    where s.brain_kind = $3 and not s.us_only) as codes
             from report r where r.brain_id = $1 and r.id = $2`,
          [brain.id, input.reportId, brain.kind],
        );
        const report = found[0];
        if (!report) return { refused: "not_found" as const };
        if (!report.room || !report.frozen) return { refused: "bad_request" as const };
        let sections = report.codes;
        if (input.sections !== null) {
          const asked = [...new Set(input.sections)];
          if (asked.some((code) => !report.codes.includes(code))) {
            return { refused: "bad_request" as const };
          }
          sections = asked;
        }
        const rows = await tx.query<Inserted>(
          `insert into share_link (brain_id, token_sha256, code_sha256, sections, allow_flags, allow_answers,
                                   expires_at, created_by, report_id, made_for)
           values ($1, $2, $3, $4, false, false, clock_timestamp() + make_interval(days => $5), $6, $7, $8)
           returning id::text, report_id::text, sections, expires_at, revoked_at, locked_at, tries, made_for`,
          [
            brain.id,
            input.tokenHash,
            input.codeHash,
            sections,
            input.days,
            input.personId,
            input.reportId,
            input.madeFor,
          ],
        );
        const row = rows[0] as Inserted;
        // Ids and numbers only: never the token, the code or a hash (rule 14), and never the "for whom" (a
        // prospect's name, Brain data; contract line F5.5).
        await writeAudit(tx, input.personId, "share_link.make", `share_link:${row.id}`, {
          report_id: input.reportId,
          days: input.days,
          sections: sections.length,
        });
        return {
          link: {
            id: row.id,
            report_id: row.report_id,
            sections: row.sections,
            expires_at: row.expires_at.toISOString(),
            revoked_at: iso(row.revoked_at),
            locked: row.locked_at !== null,
            tries: row.tries,
            opens: 0,
            last_opened_at: null,
            made_for: row.made_for,
          },
        };
      });
    });
  } catch (cause) {
    // The trigger share_link_report_is_room refused the report.
    if ((cause as { code?: string } | null)?.code === "23514") return { refused: "bad_request" };
    throw cause;
  }
}

/**
 * Contract line F3.2, GET links: the Brain's links, newest first, at most 20, with their opens in the same one
 * statement (no hash is read). Null: no such Brain.
 */
export async function listLinks(pool: DbPool, slug: string): Promise<LinkRow[] | null> {
  return work(pool, async (tx) => {
    const brains = await tx.query<{ id: string }>("select id::text from brain where slug = $1", [
      slug,
    ]);
    const brain = brains[0];
    if (!brain) return null;
    return inBrain(tx, brain.id, async () => {
      const rows = await tx.query<
        Omit<LinkRow, "expires_at" | "revoked_at" | "last_opened_at"> & {
          expires_at: Date;
          revoked_at: Date | null;
          last_opened_at: Date | null;
          locked_at: Date | null;
        }
      >(
        `select l.id::text, l.report_id::text, l.sections, l.expires_at, l.revoked_at, l.locked_at, l.tries, l.made_for,
                coalesce(o.opens, 0)::int as opens, o.last_opened_at
           from share_link l
           left join lateral (select count(*) as opens, max(at) as last_opened_at
                                from share_open where link_id = l.id and part is null) o on true
          where l.brain_id = $1
          order by l.created_at desc, l.id desc
          limit 20`,
        [brain.id],
      );
      return rows.map((r) => ({
        id: r.id,
        report_id: r.report_id,
        sections: r.sections,
        expires_at: r.expires_at.toISOString(),
        revoked_at: iso(r.revoked_at),
        locked: r.locked_at !== null,
        tries: r.tries,
        opens: r.opens,
        last_opened_at: iso(r.last_opened_at),
        made_for: r.made_for,
      }));
    });
  });
}

export type SeenRow = {
  at: string;
  link_id: string;
  made_for: string | null;
  kind: "open" | "part";
  part: string | null;
  seconds: number | null;
};

/** Paylaşım's "Kim ne gördü" holds this many lines. */
export const SEEN_LINES = 5;

/**
 * Contract line F5.6, GET links/seen: the Brain's last five `share_open` rows across its links, newest first, page opens
 * and parts alike, each with who its link was made for. Null: no such Brain.
 */
export async function listSeen(pool: DbPool, slug: string): Promise<SeenRow[] | null> {
  return work(pool, async (tx) => {
    const brains = await tx.query<{ id: string }>("select id::text from brain where slug = $1", [
      slug,
    ]);
    const brain = brains[0];
    if (!brain) return null;
    return inBrain(tx, brain.id, async () => {
      const rows = await tx.query<{
        at: Date;
        link_id: string;
        made_for: string | null;
        part: string | null;
        seconds: number | null;
      }>(
        `select o.at, l.id::text as link_id, l.made_for, o.part, o.seconds
           from share_link l
           join share_open o on o.link_id = l.id
          where l.brain_id = $1
          order by o.at desc, o.part nulls first, l.id
          limit $2`,
        [brain.id, SEEN_LINES],
      );
      return rows.map((r) => ({
        at: r.at.toISOString(),
        link_id: r.link_id,
        made_for: r.made_for,
        kind: r.part === null ? ("open" as const) : ("part" as const),
        part: r.part,
        // A page open has no length (a guest could write seconds on one before 0081; the service never did).
        seconds: r.part === null ? null : r.seconds,
      }));
    });
  });
}

/** Five days further, through share_extend (its audit line is the database's). */
export async function extendLink(
  pool: DbPool,
  id: string,
  personId: string,
): Promise<{ expires_at: string } | "not_found" | "already_decided"> {
  if (!UUID.test(id)) return "not_found";
  try {
    return await work(pool, async (tx) => {
      const rows = await tx.query<{ expires_at: Date }>(
        "select public.share_extend($1, $2) as expires_at",
        [id, personId],
      );
      return { expires_at: (rows[0] as { expires_at: Date }).expires_at.toISOString() };
    });
  } catch (cause) {
    // "no open share link": the function raised, so the work rolled back. One read says which it was.
    if ((cause as { code?: string } | null)?.code !== "23514") throw cause;
  }
  const rows = await work(pool, (tx: Tx) =>
    tx.query<{ revoked_at: Date | null }>("select revoked_at from share_link where id = $1", [id]),
  );
  return rows[0] === undefined ? "not_found" : "already_decided";
}
