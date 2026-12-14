// The guest door's data module: the only SQL a request through a share link runs.
//
//   - It signs in as hq_guest (GUEST_DATABASE_URL), a pool of its own, never as hq_access.
//   - A piece of work is one transaction that steps into hq_share for this transaction only and
//     names the link with two set_config(…, true): the SHA-256 of the token and of the code.
//     Never hq.brain: the row rules of hq_share decide what is read (data.md, "What a share link reads").
//   - Every request first runs share_unlock() in a transaction of its own, which commits also
//     when the answer is "wrong": that is what counts a try. Only "ok" goes on to read.
//   - It does not import tx.ts' work() or data/index.ts: a guest never touches the other pool.
//   - SQL takes parameters only. The hashes are parameters, the token and the code never reach SQL.

import {
  type MapReply,
  prospectPage,
  type SharePart,
  shareAskState,
  THING_KINDS_PERSON,
} from "@hq/contracts";
import type { Crypto, DbPool } from "../platform/types.js";
import { scrubPage } from "../share/scrub.js";

/**
 * "closed" (task F11.3, gap 4 of the F10 card, 0087): share_unlock() found no open link, and share_closed() says the
 * token and the right code name a link that has closed. Only with the right code, so a guess learns nothing.
 */
export type UnlockAnswer = "ok" | "wrong" | "locked" | "none" | "closed";
const ANSWERS: readonly string[] = ["ok", "wrong", "locked", "none"];

/** A query inside one piece of guest work. */
export interface GuestTx {
  query<R = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<R[]>;
}

/**
 * One piece of work as hq_share: begin at "read committed" (never higher: a revoked link would keep
 * reading), step into the role for this transaction only, name the link, run, commit. A throw rolls
 * back; a connection that cannot even roll back is closed, not reused. The shape of work() in tx.ts.
 */
export async function guestWork<T>(
  pool: DbPool,
  tokenHash: string,
  codeHash: string,
  run: (tx: GuestTx) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("begin isolation level read committed");
    await client.query("set local role hq_share");
    await client.query(
      // JIT is off for this transaction: compiling a query that runs for milliseconds costs seconds.
      // Every later statement of this transaction is cut after 3 s, and a wait for a row lock (the
      // unlock's "for update" of the link) after 2 s: anyone with a link can call it again and again,
      // and the database's time is shared with the signed-in HQ. A cut statement throws, so the
      // route answers the bare 500.
      `select set_config('hq.share_token_sha256', $1, true), set_config('hq.share_code_sha256', $2, true),
              set_config('jit', 'off', true), set_config('statement_timeout', '3s', true),
              set_config('lock_timeout', '2s', true)`,
      [tokenHash, codeHash],
    );
    const tx: GuestTx = {
      query: async <R>(sql: string, values?: unknown[]) =>
        (await client.query<R>(sql, values)).rows,
    };
    const result = await run(tx);
    const done = await client.query("commit");
    if (done.command !== "COMMIT") {
      throw new Error(`The transaction was not committed: the database answered ${done.command}.`);
    }
    return result;
  } catch (cause) {
    try {
      await client.query("rollback");
    } catch {
      broken = true;
    }
    throw cause;
  } finally {
    client.release(broken);
  }
}

/** What the guest typed, as it is hashed: spaces and dashes taken out, nothing else. */
export function typedCode(raw: string): string {
  return raw.replace(/[\s‐-―-]/gu, "");
}

type MapParts = {
  brain: { slug: string; name: string } | null;
  sections: MapReply["sections"];
  things: MapReply["things"];
  ties: MapReply["ties"];
  rest_ties: NonNullable<MapReply["rest_ties"]>;
  holes: MapReply["holes"];
  total: MapReply["total"];
};

/**
 * Things read from the thing table beyond the cap of an area, so that the cut among equal claims is made by
 * name where the Brain is small (see MAP_SQL). Every thing row read costs a scan of the Brain's claims.
 */
const CANDIDATE_SLACK = 10;

/** The most holes and ties one page carries. The totals count them all. */
const HOLES_LIMIT = 500;
const TIES_LIMIT = 2000;

/**
 * The guest Map, in ONE statement, as a JSON object: the same reply as brainMap() in brains.ts (things
 * with the most claims first, then name, then id; the per_area cap; ties between listed things and the
 * rest summed; holes), read as hq_share. Differences from brainMap, each on purpose:
 *   - The Brain is given by id (from share_brain()) and never named with hq.brain: the row rules of
 *     hq_share keep every table to the link's own Brain and its shown rows. So "claims" and "things"
 *     count what the guest may see, not the Brain's whole. A thing the guest sees has a shown fact
 *     about it or to it; one with none is not there.
 *   - Merged things are not left out: hq_share has no grant on thing.merged_into (contract need 3).
 *   - latest_at comes from claim.created_at, the only date hq_share reads on a claim.
 *   - brain.phase is null (not granted).
 *   - A hole is a question with no live claim the guest can see.
 *   - People (THING_KINDS_PERSON) are never listed. The row rules already keep them out (a person's
 *     facts are level 3); this read leaves them out too, so the Map holds no person even if that changes.
 *   - THE THING TABLE IS READ FOR A FEW THINGS ONLY. The row rule thing_share asks, for every thing row it
 *     reads, "is there a claim about or to it" with an OR that no index serves, so it scans the claims of
 *     the Brain once for each row (measured: 2.7 ms a row at 120,000 claims; 5,000 things took 2 to 3 s). So
 *     the ranking is made from the guest's claims alone (they are cheap), and only the best per_area + 10
 *     things of each area (the candidates) are read from thing, for their name, kind and own area. The cut at
 *     per_area is then made among the candidates by claims, name, id as in brainMap; among things with equal
 *     claims past the candidates the cut is by id. A Brain with at most per_area + 10 things in each area is
 *     exact. An area's totals count things by the area of most of their facts (their own area, where the
 *     facts stand in the thing's area, which is the normal case). An index on claim (to_id) would let the
 *     rule run fast and this read take every thing: a contract need, written in the PR.
 *
 * One statement, because the claim lists are used several times and a CTE used more than once is computed once.
 * $1 the Brain's id, $2 its kind, $3 the cap per area, $4 the candidates per area, $5 the kinds that are people.
 */
export const MAP_SQL = `
with sec as (
  select s.code, coalesce(bs.name, s.name) as name, coalesce(bs.color, s.color) as color, s.pos, s.us_only,
         coalesce(cc.n, 0) as claims
    from section s
    left join brain_section bs on bs.brain_id = $1 and bs.code = s.code  -- the Brain's own name and colour (0039)
    left join (select c.section_code, count(*)::int as n from claim c
                where c.brain_id = $1 and c.state = 'live' group by c.section_code) cc
      on cc.section_code = s.code
   where s.brain_kind = $2
),
hole as (
  select q.section_code, q.code as question_code, q.label, s.pos as spos, q.pos as qpos
    from question q join sec s on s.code = q.section_code
   where q.brain_kind = $2
     and not exists (select 1 from claim c
                      where c.brain_id = $1 and c.state = 'live' and c.question_code = q.code)
),
edge as (
  select c.about_id as id, c.section_code, count(*)::int as n, max(c.created_at) as latest
    from claim c
   where c.brain_id = $1 and c.state = 'live' and c.about_id is not null
   group by c.about_id, c.section_code
  union all
  select c.to_id, c.section_code, 0, null
    from claim c
   where c.brain_id = $1 and c.state = 'live' and c.kind = 'relation' and c.to_id is not null
   group by c.to_id, c.section_code
),
idx as (
  select id, sum(n)::int as claims, max(latest) as latest,
         (array_agg(section_code order by n desc, section_code))[1] as ps
    from edge group by id
),
pick as (
  select id, claims, latest from (select i.id, i.claims, i.latest,
                                         row_number() over (partition by i.ps order by i.claims desc, i.id) as pr
                                    from idx i) x
   where pr <= $4
),
ranked as (
  select t.id, t.name, t.section_code, t.kind, i.claims, i.latest,
         row_number() over (partition by t.section_code order by i.claims desc, t.name, t.id) as rk
    from thing t join pick i on i.id = t.id
   where t.brain_id = $1 and t.id = any(array(select id from pick))
     and t.section_code in (select code from sec)
     and t.kind <> all($5::text[])
),
ptot as (
  select ps as section_code, count(*)::int as things, sum(claims)::int as claims from idx group by ps
),
ltot as (
  select section_code, count(*)::int as things, sum(claims)::int as claims
    from ranked where rk <= $3 group by section_code
),
tot as (
  select s.code as section_code,
         greatest(coalesce(p.things, 0), coalesce(l.things, 0)) as things,
         greatest(coalesce(p.things, 0) - coalesce(l.things, 0), 0) as rest_things,
         greatest(coalesce(p.claims, 0) - coalesce(l.claims, 0), 0) as rest_claims
    from sec s left join ptot p on p.section_code = s.code left join ltot l on l.section_code = s.code
),
pairs as (
  select (lx.id is not null) as lx, (ly.id is not null) as ly,
         x.id as xi, y.id as yi,
         coalesce(lx.section_code, x.ps) as xs, coalesce(ly.section_code, y.ps) as ys
    from claim c
    join idx x on x.id = c.about_id
    join idx y on y.id = c.to_id
    left join ranked lx on lx.id = x.id and lx.rk <= $3
    left join ranked ly on ly.id = y.id and ly.rk <= $3
   where c.brain_id = $1 and c.state = 'live' and c.kind = 'relation' and c.about_id <> c.to_id
),
shaped as (
  select case when lx and ly then least(xi, yi)::text
              when lx then xi::text
              when ly then yi::text
              else 'rest:' || least(xs, ys) end as a,
         case when lx and ly then greatest(xi, yi)::text end as b,
         case when lx and ly then null
              when lx then ys
              when ly then xs
              else greatest(xs, ys) end as section_code
    from pairs
),
tied as (
  select a, b, section_code, count(*)::int as n from shaped group by a, b, section_code
)
select
  (select jsonb_build_object('slug', b.slug, 'name', b.name) from brain b where b.id = $1) as brain,
  (select coalesce(jsonb_agg(jsonb_build_object(
            'code', s.code, 'name', s.name, 'color', s.color, 'pos', s.pos, 'us_only', s.us_only,
            'claims', s.claims,
            'holes', (select count(*)::int from hole h where h.section_code = s.code),
            'things', t.things,
            'rest', jsonb_build_object('things', t.rest_things, 'claims', t.rest_claims))
          order by s.pos, s.code), '[]'::jsonb)
     from sec s join tot t on t.section_code = s.code) as sections,
  (select coalesce(jsonb_agg(jsonb_build_object(
            'id', r.id::text, 'name', r.name, 'section_code', r.section_code, 'kind', r.kind,
            'claims', r.claims,
            'latest_at', to_char(r.latest at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
          order by r.claims desc, r.name, r.id), '[]'::jsonb)
     from ranked r where r.rk <= $3) as things,
  (select coalesce(jsonb_agg(jsonb_build_object('a', x.a, 'b', x.b, 'n', x.n)
                             order by x.a, x.b), '[]'::jsonb)
     from (select * from tied where b is not null order by a, b limit ${TIES_LIMIT}) x) as ties,
  (select coalesce(jsonb_agg(jsonb_build_object('a', x.a, 'section_code', x.section_code, 'n', x.n)
                             order by x.a, x.section_code), '[]'::jsonb)
     from (select * from tied where b is null order by a, section_code limit ${TIES_LIMIT}) x) as rest_ties,
  (select coalesce(jsonb_agg(jsonb_build_object(
            'section_code', h.section_code, 'question_code', h.question_code, 'label', h.label)
          order by h.spos, h.section_code, h.qpos, h.question_code), '[]'::jsonb)
     from (select * from hole order by spos, section_code, qpos, question_code limit ${HOLES_LIMIT}) h) as holes,
  (select coalesce(sum(claims), 0)::int from sec) as total_claims,
  (select coalesce(sum(n), 0)::int from tied) as total_ties,
  (select count(*)::int from hole) as total_holes
`;

type MapRow = {
  brain: { slug: string; name: string } | null;
  sections: MapReply["sections"];
  things: MapReply["things"];
  ties: MapReply["ties"];
  rest_ties: NonNullable<MapReply["rest_ties"]>;
  holes: MapReply["holes"];
  total_claims: number;
  total_ties: number;
  total_holes: number;
};

async function guestMap(
  tx: GuestTx,
  brainId: string,
  kind: string,
  perArea: number,
): Promise<MapParts> {
  const rows = await tx.query<MapRow>(MAP_SQL, [
    brainId,
    kind,
    perArea,
    perArea + CANDIDATE_SLACK,
    [...THING_KINDS_PERSON],
  ]);
  const r = rows[0];
  if (!r) throw new Error("the guest Map read answered no row");
  return {
    brain: r.brain,
    sections: r.sections,
    things: r.things,
    ties: r.ties,
    rest_ties: r.rest_ties,
    holes: r.holes,
    total: { claims: r.total_claims, ties: r.total_ties, holes: r.total_holes },
  };
}

export type PageAnswer =
  | { answer: "ok"; page: ReturnType<typeof prospectPage.parse>; masked: number }
  | { answer: "wrong" | "locked" | "none" | "closed" };

/** "absent": the link does not show that part (no report on the link, no card on its Brain): 400. */
export type SeenAnswer = "ok" | "absent" | "wrong" | "locked" | "none" | "closed";

/**
 * Task F5.7: what the access service weighs before a question is written, after the unlock: the budget of the
 * Answerer's run and the Brain's month (askRefusal in routes/api.ts, on our own pool, never in this module), or why
 * no question can be asked now.
 */
export type AskRoom =
  | { budgetUsd: string; month: { from: Date; to: Date; today: string } }
  | { refused: "model_down" | "brain_cap" };

export type AskAnswer =
  | { answer: "ok"; id: string; task: string; left: number | null }
  | {
      answer:
        | "wrong"
        | "locked"
        | "none"
        | "closed"
        | "limited"
        | "answers_off"
        | "link_cap"
        | "brain_cap"
        | "model_down";
    };

/** Task F5.7: an answer as the guest reads it (share_answer, 0083). */
export type GuestAnswerRead = {
  id: string;
  state: "pending" | "done" | "failed";
  found: boolean | null;
  known: { n: number; sentence: string; facts: string[] }[];
  sources: string[];
};

export type GuestAnswer =
  | { answer: "ok"; read: GuestAnswerRead }
  | { answer: "wrong" | "locked" | "none" | "closed" };

/** Gap 2 of the F10 card (task F11.2): one fact a guest opens, as `sharedClaimReply`. */
export type GuestClaimRead = {
  short: string;
  body: string;
  record: { title: string | null; url: string | null; doc_date: string | null } | null;
};

export type GuestClaim =
  | { answer: "ok"; read: GuestClaimRead }
  | { answer: "wrong" | "locked" | "none" | "closed" };

export interface GuestData {
  /** Counts one try of this code on this token and says what it came to. Committed also on "wrong". */
  unlock(token: string, code: string): Promise<UnlockAnswer>;
  /**
   * Unlock first, in its own piece of work. On "ok", a second piece of work reads the page.
   * `allowOpen(tokenHash)` says whether this request may write its share_open line.
   */
  page(
    token: string,
    code: string,
    perArea: number,
    allowOpen?: (tokenHash: string) => boolean,
  ): Promise<PageAnswer>;
  /**
   * Contract line F5.6: one part of the page stood in view. Unlock first, in its own piece of work; on "ok", a second
   * piece of work tests that the link shows the part and notes it through share_seen() (0084, F7.6): one share_open
   * row a minute for the link and the part, holding the newest note of that minute (its moment and its seconds).
   */
  seen(token: string, code: string, part: SharePart, seconds: number | null): Promise<SeenAnswer>;
  /**
   * Task F5.7: one question through the link. Unlock first, in its own piece of work; on "ok", `allowAsk(tokenHash)`
   * (the access service's limit) and `room()` (the run's budget and the Brain's month, weighed on our side), then a
   * second piece of work runs share_ask() as the guest: it locks the link, checks the caps and writes the task and the
   * answer row, all in one statement.
   */
  ask(
    token: string,
    code: string,
    question: string,
    room: () => Promise<AskRoom>,
    allowAsk?: (tokenHash: string) => boolean,
  ): Promise<AskAnswer>;
  /** Task F5.7: the answer of one of this link's questions (share_answer). Unlock first. "none" for any other id. */
  answer(token: string, code: string, id: string): Promise<GuestAnswer>;
  /**
   * Task F11.2 (gap 2 of the F10 card): one fact the link reads, for Beyne sor's sources. Unlock first. Read as the
   * guest account, so the row rules decide: only a fact its own room edition cites and claim_share lets through, and
   * its file only when record_share lets it through (else `record` is null). "none" for any other id.
   */
  claim(token: string, code: string, id: string): Promise<GuestClaim>;
}

const ASK_REFUSALS: readonly string[] = ["none", "answers_off", "link_cap", "brain_cap"];

export function createGuestData(
  pool: DbPool,
  crypto: Pick<Crypto, "sha256Hex">,
  log: (line: string) => void = () => {},
): GuestData {
  async function unlockWith(tokenHash: string, codeHash: string): Promise<UnlockAnswer> {
    const rows = await guestWork(pool, tokenHash, codeHash, (tx) =>
      tx.query<{ answer: string }>("select public.share_unlock() as answer"),
    );
    const answer = rows[0]?.answer ?? "";
    if (!ANSWERS.includes(answer)) throw new Error("share_unlock() answered something unexpected");
    if (answer !== "none") return answer as UnlockAnswer;
    const closed = await guestWork(pool, tokenHash, codeHash, (tx) =>
      tx.query<{ closed: boolean }>("select public.share_closed() as closed"),
    );
    return closed[0]?.closed === true ? "closed" : "none";
  }

  return {
    async unlock(token, code) {
      return unlockWith(await crypto.sha256Hex(token), await crypto.sha256Hex(typedCode(code)));
    },

    async page(token, code, perArea, allowOpen = () => true) {
      const tokenHash = await crypto.sha256Hex(token);
      const codeHash = await crypto.sha256Hex(typedCode(code));
      const answer = await unlockWith(tokenHash, codeHash);
      if (answer !== "ok") return { answer };

      const read = await guestWork(pool, tokenHash, codeHash, async (tx) => {
        // The link, its Brain, its room edition and its card, in one statement. A null link: it closed
        // (expired, revoked, archived) between the two pieces of work.
        const [head] = await tx.query<{
          link: string | null;
          brain: string | null;
          kind: string | null;
          report: unknown;
          card: unknown;
          ask: unknown;
        }>(
          `select public.share_link_id() as link, public.share_brain() as brain,
                  public.share_brain_kind() as kind, public.share_room_report() as report,
                  public.share_card() as card, public.share_ask_state() as ask`,
        );
        if (!head || head.link === null || head.brain === null || head.kind === null) return null;
        const map = await guestMap(tx, head.brain, head.kind, perArea);
        if (allowOpen(tokenHash)) {
          await tx.query("insert into share_open (link_id) select public.share_link_id()");
        }
        return {
          link: head.link,
          kind: head.kind,
          report: head.report,
          card: withoutClaims(head.card),
          ask: head.ask,
          map,
        };
      });
      if (read === null || read.map.brain === null) return { answer: "none" };

      // A part that does not parse is left out and logged with the link's id only, never its text.
      const candidate = {
        report: read.report,
        map: {
          brain: { ...read.map.brain, kind: read.kind, phase: null },
          sections: read.map.sections,
          things: read.map.things,
          ties: read.map.ties,
          rest_ties: read.map.rest_ties,
          holes: read.map.holes,
          total: read.map.total,
        },
        card: read.card,
        // F11.3: a state that does not parse is left out, as an old page had none.
        ...(shareAskState.safeParse(read.ask).success ? { ask: read.ask } : {}),
      };
      let parsed = prospectPage.safeParse(candidate);
      if (!parsed.success) {
        const bad = new Set(parsed.error.issues.map((i) => String(i.path[0])));
        if (bad.has("map")) {
          // A fault on our side, not a closed link: the route answers 500. The line holds no content.
          log(`guest page for link ${read.link}: the map has the wrong shape`);
          throw new Error("the guest Map has the wrong shape");
        }
        for (const part of ["report", "card"] as const) {
          if (bad.has(part)) {
            log(`guest page for link ${read.link}: the ${part} has the wrong shape`);
            candidate[part] = null;
          }
        }
        parsed = prospectPage.safeParse(candidate);
        if (!parsed.success) {
          log(`guest page for link ${read.link}: the page has the wrong shape`);
          throw new Error("the guest page has the wrong shape");
        }
      }
      const masked = scrubPage(parsed.data);
      return { answer: "ok", page: parsed.data, masked };
    },

    async seen(token, code, part, seconds) {
      const tokenHash = await crypto.sha256Hex(token);
      const codeHash = await crypto.sha256Hex(typedCode(code));
      const answer = await unlockWith(tokenHash, codeHash);
      if (answer !== "ok") return answer;

      return guestWork(pool, tokenHash, codeHash, async (tx): Promise<SeenAnswer> => {
        // Only what the part needs is read: the report and the card are each read only for their own part.
        const [head] = await tx.query<{ link: string | null; shown: boolean | null }>(
          `select public.share_link_id() as link,
                  case $1::text when 'report' then public.share_room_report() is not null
                                when 'card' then public.share_card() is not null
                                when 'map' then true
                                else false end as shown`,
          [part],
        );
        // A null link: it closed (expired, revoked, archived) between the two pieces of work.
        if (!head || head.link === null) return "none";
        if (head.shown !== true) return "absent";
        // F7.6 (0084): one row a minute for the link and the part, holding the newest note of that minute.
        await tx.query("select public.share_seen($1, $2)", [part, seconds]);
        return "ok";
      });
    },

    async ask(token, code, question, room, allowAsk = () => true) {
      const tokenHash = await crypto.sha256Hex(token);
      const codeHash = await crypto.sha256Hex(typedCode(code));
      const answer = await unlockWith(tokenHash, codeHash);
      if (answer !== "ok") return { answer };
      if (!allowAsk(tokenHash)) return { answer: "limited" };
      const weighed = await room();
      if ("refused" in weighed) return { answer: weighed.refused };
      const rows = await guestWork(pool, tokenHash, codeHash, async (tx) => {
        const asked = await tx.query<{
          out: { answer?: unknown; task?: unknown; refused?: unknown } | null;
        }>("select public.share_ask($1, $2::numeric, $3, $4, $5::date) as out", [
          question,
          weighed.budgetUsd,
          weighed.month.from,
          weighed.month.to,
          weighed.month.today,
        ]);
        // F11.3: what the link has left after this question, in the same piece of work.
        const state = await tx.query<{ left: number | null }>(
          "select (public.share_ask_state() ->> 'left')::int as left",
        );
        return [{ out: asked[0]?.out ?? null, left: state[0]?.left ?? null }];
      });
      const out = rows[0]?.out ?? null;
      if (out && typeof out.answer === "string" && typeof out.task === "string") {
        return { answer: "ok", id: out.answer, task: out.task, left: rows[0]?.left ?? null };
      }
      if (out && typeof out.refused === "string" && ASK_REFUSALS.includes(out.refused)) {
        return { answer: out.refused as "none" | "answers_off" | "link_cap" | "brain_cap" };
      }
      throw new Error("share_ask() answered something unexpected");
    },

    async answer(token, code, id) {
      const tokenHash = await crypto.sha256Hex(token);
      const codeHash = await crypto.sha256Hex(typedCode(code));
      const answer = await unlockWith(tokenHash, codeHash);
      if (answer !== "ok") return { answer };
      if (!UUID.test(id)) return { answer: "none" };
      const rows = await guestWork(pool, tokenHash, codeHash, (tx) =>
        tx.query<{ out: GuestAnswerRead | null }>("select public.share_answer($1::uuid) as out", [
          id,
        ]),
      );
      const out = rows[0]?.out ?? null;
      if (out === null) return { answer: "none" };
      return { answer: "ok", read: out };
    },

    async claim(token, code, id) {
      const tokenHash = await crypto.sha256Hex(token);
      const codeHash = await crypto.sha256Hex(typedCode(code));
      const answer = await unlockWith(tokenHash, codeHash);
      if (answer !== "ok") return { answer };
      if (!UUID.test(id)) return { answer: "none" };
      const rows = await guestWork(pool, tokenHash, codeHash, (tx) =>
        tx.query<{
          short: string;
          body: string;
          record_id: string | null;
          title: string | null;
          url: string | null;
          doc_date: string | null;
        }>(
          `select c.short, c.body, r.id::text as record_id, r.title, r.url, r.doc_date::text as doc_date
             from claim c
             left join record r on r.brain_id = c.brain_id and r.id = c.record_id
            where c.id = $1::uuid`,
          [id],
        ),
      );
      const row = rows[0];
      if (!row) return { answer: "none" };
      return {
        answer: "ok",
        read: {
          short: row.short,
          body: row.body,
          record:
            row.record_id === null
              ? null
              : { title: row.title, url: row.url, doc_date: row.doc_date },
        },
      };
    },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The card a guest sees names no fact (contract line C4): CardField.claims holds ids of the Brain's facts, which
 * are ours to read, never the guest's. Anything that is not a card passes as it is, to be parsed and left out.
 */
export function withoutClaims(card: unknown): unknown {
  if (
    card === null ||
    typeof card !== "object" ||
    !Array.isArray((card as { groups?: unknown }).groups)
  )
    return card;
  const c = card as { groups: unknown[] };
  return {
    ...c,
    groups: c.groups.map((g) => {
      if (g === null || typeof g !== "object" || !Array.isArray((g as { fields?: unknown }).fields))
        return g;
      const group = g as { fields: unknown[] };
      return {
        ...group,
        fields: group.fields.map((f) => {
          if (f === null || typeof f !== "object") return f;
          const { claims: _, ...rest } = f as Record<string, unknown>;
          return rest;
        }),
      };
    }),
  };
}
