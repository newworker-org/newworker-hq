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
};

export type MakeLink = {
  reportId: string;
  /** Given by the person; null: every section of the Brain's kind that is not ours only. */
  sections: string[] | null;
  days: number;
  personId: string;
  tokenHash: string;
  codeHash: string;
};

/** draft (0076): the Brain is still a draft; a person approves it (Onayla) before any link is made. */
export type Made =
  | { link: LinkRow }
  | { refused: "not_found" | "brain_archived" | "bad_request" | "draft" };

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
      const brains = await tx.query<{
        id: string;
        kind: string;
        life: BrainLife;
        approved: boolean;
      }>(
        "select id::text, kind, life, approved_at is not null as approved from brain where slug = $1",
        [slug],
      );
      const brain = brains[0];
      if (!brain) return { refused: "not_found" as const };
      if (isClosedLife(brain.life)) return { refused: "brain_archived" as const };
      if (!brain.approved) return { refused: "draft" as const };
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
                                   expires_at, created_by, report_id)
           values ($1, $2, $3, $4, false, false, clock_timestamp() + make_interval(days => $5), $6, $7)
           returning id::text, report_id::text, sections, expires_at, revoked_at, locked_at, tries`,
          [
            brain.id,
            input.tokenHash,
            input.codeHash,
            sections,
            input.days,
            input.personId,
            input.reportId,
          ],
        );
        const row = rows[0] as Inserted;
        // Ids and numbers only: never the token, the code or a hash (rule 14).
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
          },
        };
      });
    });
  } catch (cause) {
    // The trigger share_link_report_is_room refused the report.
    if ((cause as { code?: string } | null)?.code === "23514") return { refused: "bad_request" };
    // 0076: the database's own refusal of a draft (approval taken back between the read and the insert).
    if ((cause as { code?: string } | null)?.code === "HQ004") return { refused: "draft" };
    throw cause;
  }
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
