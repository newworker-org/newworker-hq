// One research round as it runs (plan 1, task R2.1; contract list 5, L1 to L7; design 1, part 10.9). The Brain's Map
// page asks every 2 s: GET /api/brains/:slug/research/:id/live?after=<cursor>.
//
// What comes from where:
//   L1 step, pass    the root's own note steps (the pass's plan "round pass N", its reads "round pass N reads", the list
//                    step) and which of the round's tasks run (task.root_id, 0040): fetcher Oku, reader Yaz, matcher
//                    Birleştir, checker Denetle. The newest running task wins; with none running, the first open step.
//   L2 waits         a root that has written no step yet: its state and wait fields (0040), how many tasks the loop takes
//                    before it, and the loop's last beat (house_beat) plus its timer for the next start.
//   L3 now, L4 sites the round's pages: the records its fetcher tasks name, by host. Facts per page from the claims the
//                    round's tasks wrote. Read in the Brain (inBrain): record and claim are sealed.
//   L5 events        round_event (0069) after the cursor, joined to the fact's topic, area and question, and the topic's
//                    name, in the Brain. Ids from the event; no text is ever written there.
//   L6, L7           the root's budget_usd (the cap) beside roundSpend; links are the round's facts of kind relation.
//
// The cursor is the Live page's method (data/live.ts; events.md, "Live"), on round_event: "<seq>.<count>", where count is
// how many of this round's events had numbers in (seq - OVERLAP, seq] when it was made. Each call counts that range
// again in the same statement that reads the events: the same count sends only what is above seq; another count (an
// event saved late) sends the range again, and the screen drops what it has by seq. When no event of this round has the
// number seq any more (the database was restored), the answer is reset with no events and the cursor at the top: the
// screen draws what stands and goes on. No cursor: no events, the cursor at the top (what is written stands still; only
// what comes after pops). "0": from the first event.
//
// Text from the web (a host, an address, a page's title) is data: cut to ROUND_TEXT_CUT, never followed.

import {
  ROUND_EVENTS_MOST,
  type ROUND_SITE_STATES,
  type ROUND_STEPS,
  ROUND_TEXT_CUT,
  type ROUND_WAITS,
  type RoundEventKind,
} from "@hq/contracts";
import { LIST_DONE, LIST_QUEUED } from "../work/list-reader.js";
import { hostOf } from "./round-events.js";
import { ROUND_KIND, ROUND_WORKER, roundSpend } from "./rounds.js";
import { inBrain, type Tx } from "./tx.js";

/** How far behind the cursor each call reads again, in event numbers. Less than ROUND_EVENTS_MOST, so a full answer still moves the cursor on. */
export const OVERLAP = 100;
/** The loop's timer: it starts every 5 minutes (infra/, the worker's cron). A wait twice as long is "Takıldı". */
export const LOOP_MINUTES = 5;

type Step = (typeof ROUND_STEPS)[number];
type Wait = (typeof ROUND_WAITS)[number];
type SiteState = (typeof ROUND_SITE_STATES)[number];

/** The step a running task of the round stands for. Other workers (the sorter, the close) are no step of the six. */
const STEP_OF: Record<string, Step> = {
  fetcher: "read",
  reader: "write",
  matcher: "merge",
  checker: "check",
};
const STEP_ORDER: Step[] = ["read", "write", "merge", "check"];
const OPEN = ["queued", "running", "waiting", "person"];

export type LiveRoundEvent = {
  seq: string;
  at: Date;
  kind: RoundEventKind;
  claimId: string | null;
  topicId: string | null;
  toTopicId: string | null;
  area: string | null;
  question: string | null;
  host: string | null;
  name: string | null;
};

export type LiveRound = {
  taskId: string;
  depth: string;
  state: string;
  startedAt: Date;
  step: Step | null;
  pass: number;
  waits: {
    reason: Wait;
    ahead: number | null;
    nextStart: Date | null;
    since: Date;
    stuck: boolean;
  } | null;
  now: { host: string; address: string; page: number } | null;
  counts: { sites: number; pages: number; facts: number; links: number };
  costUsd: string;
  capUsd: string;
  sites: {
    host: string;
    pages: number;
    facts: number;
    state: SiteState;
    lastReadAt: Date | null;
  }[];
  events: LiveRoundEvent[];
  cursor: string;
  reset: boolean;
};

/** Cuts a text from the web to n characters, in the middle, as the top line shows an address. */
export function cutMiddle(text: string, n = ROUND_TEXT_CUT): string {
  const chars = Array.from(text.replace(/\s+/g, " ").trim());
  if (chars.length <= n) return chars.join("");
  const head = Math.ceil((n - 1) / 2);
  const tail = n - 1 - head;
  return `${chars.slice(0, head).join("")}…${chars.slice(chars.length - tail).join("")}`;
}

/** The address after the host: path and query, "/" when there is none. */
function pathOf(address: string): string {
  try {
    const u = new URL(address);
    return `${u.pathname}${u.search}` || "/";
  } catch {
    return "/";
  }
}

type Cursor = { seq: string; count: number };
function parseCursor(text: string | null): Cursor | null {
  if (text === null) return null;
  const m = /^([0-9]{1,19})(?:\.([0-9]{1,9}))?$/.exec(text);
  if (!m) return null;
  return { seq: BigInt(m[1] as string).toString(), count: m[2] === undefined ? -1 : Number(m[2]) };
}

/** True when the text is a cursor this read gave, or "0". */
export function isRoundCursor(text: string): boolean {
  return parseCursor(text) !== null;
}

/**
 * The round with this root in the Brain with this slug, as it runs. Null: no such Brain, or no research round with
 * that id in it.
 */
export async function liveRound(
  tx: Tx,
  input: {
    slug: string;
    rootId: string;
    after: string | null;
    now: Date;
    passesOf: (depth: string) => number;
  },
): Promise<(LiveRound & { passes: number }) | null> {
  const brains = await tx.query<{ id: string }>("select id::text from brain where slug = $1", [
    input.slug,
  ]);
  const brainId = brains[0]?.id;
  if (!brainId) return null;
  const roots = await tx.query<{
    state: string;
    created_at: Date;
    depth: string | null;
    cap: string;
    wait_reason: string | null;
    wait_since: Date | null;
    wake_at: Date;
  }>(
    `select state, created_at, input ->> 'depth' as depth, budget_usd::text as cap, wait_reason, wait_since, wake_at
       from task where id = $1 and brain_id = $2 and parent_id is null and worker = $3 and kind = $4`,
    [input.rootId, brainId, ROUND_WORKER, ROUND_KIND],
  );
  const root = roots[0];
  if (!root) return null;
  const depth = root.depth ?? "light";

  // ---------- L1: the root's note steps, and the round's tasks ----------
  const notes = await tx.query<{ verb: string; target: string | null; state: string }>(
    `select verb, target, state from run_step where task_id = $1 and kind = 'note' order by n`,
    [input.rootId],
  );
  const tasks = await tx.query<{
    worker: string;
    state: string;
    record_id: string | null;
    taken: Date | null;
    made: Date;
  }>(
    `select worker, state, input ->> 'record_id' as record_id, lease_until as taken, created_at as made
       from task where root_id = $1 and id <> $1 and brain_id = $2 order by created_at, id`,
    [input.rootId, brainId],
  );
  let pass = 0;
  const planned = new Set<number>();
  const readsOut = new Set<number>();
  let listQueued = false;
  let listDone = false;
  for (const s of notes) {
    const m = /^round pass ([0-9]+)( reads)?$/.exec(s.target ?? "");
    if (m && s.verb === "queued") {
      const n = Number(m[1]);
      if (m[2]) readsOut.add(n);
      else planned.add(n);
      pass = Math.max(pass, n);
    }
    if (s.target === LIST_QUEUED) listQueued = true;
    if (s.target === LIST_DONE) listDone = true;
  }
  const ended = !OPEN.includes(root.state);
  const started = notes.length > 0 || tasks.length > 0 || root.state === "running";
  let step: Step | null = null;
  if (!ended && started) {
    const running = tasks
      .filter((t) => t.state === "running" && STEP_OF[t.worker])
      .sort((a, b) => (b.taken?.getTime() ?? 0) - (a.taken?.getTime() ?? 0));
    if (planned.has(pass) && !readsOut.has(pass)) step = "search";
    else if (listQueued && !listDone && pass === 0) step = "list";
    else if (running[0]) step = STEP_OF[running[0].worker] ?? null;
    else {
      const open = new Set(
        tasks.filter((t) => OPEN.includes(t.state)).map((t) => STEP_OF[t.worker]),
      );
      step = STEP_ORDER.find((s) => open.has(s)) ?? (pass === 0 ? "search" : "check");
    }
  }

  // ---------- L2: why a round that has not started waits ----------
  let waits: LiveRound["waits"] = null;
  if (!ended && !started) {
    const since = root.wait_since ?? root.created_at;
    if (root.state === "person") {
      waits = {
        reason: root.wait_reason === "cap" ? "cap" : "person",
        ahead: null,
        nextStart: null,
        since,
        stuck: false,
      };
    } else if (root.state === "waiting") {
      waits = { reason: "model", ahead: null, nextStart: root.wake_at, since, stuck: false };
    } else {
      // The loop takes by wake_at, then created_at (data/loop.ts): count the tasks due before this one. A count, no names.
      const ahead = await tx.query<{ n: number; beat: Date | null }>(
        `select (select count(*)::int from task t
                  where t.state = 'queued' and t.wake_at <= $1
                    and (t.wake_at, t.created_at) < ($2::timestamptz, $3::timestamptz)) as n,
                (select at from house_beat where part = 'loop') as beat`,
        [input.now, root.wake_at, root.created_at],
      );
      const n = ahead[0]?.n ?? 0;
      const beat = ahead[0]?.beat ?? null;
      const step = LOOP_MINUTES * 60_000;
      let next = beat ? new Date(beat.getTime() + step) : null;
      while (next && next.getTime() < input.now.getTime()) next = new Date(next.getTime() + step);
      const waited = input.now.getTime() - Math.max(since.getTime(), root.wake_at.getTime());
      waits = {
        reason: n > 0 ? "queue" : "worker",
        ahead: n,
        nextStart: next,
        since,
        stuck: waited > 2 * step,
      };
    }
  }

  // ---------- L3, L4: the round's pages by host ----------
  const recordIds = [
    ...new Set(tasks.flatMap((t) => (t.worker === "fetcher" && t.record_id ? [t.record_id] : []))),
  ];
  const reading = new Set(
    tasks.flatMap((t) =>
      (t.worker === "fetcher" || t.worker === "reader") && OPEN.includes(t.state) && t.record_id
        ? [t.record_id]
        : [],
    ),
  );
  const takenAt = new Map<string, number>();
  for (const t of tasks) {
    if ((t.worker === "fetcher" || t.worker === "reader") && t.state === "running" && t.record_id)
      takenAt.set(t.record_id, Math.max(takenAt.get(t.record_id) ?? 0, t.taken?.getTime() ?? 0));
  }
  const pageRows = await inBrain(tx, brainId, async () => {
    // In the order they were fetched, then the order queued: page 3 of a site is the third read there.
    const pages = await tx.query<{
      id: string;
      address: string | null;
      state: string;
      made: Date | null;
      read_at: Date | null;
    }>(
      `select r.id::text, coalesce(r.meta ->> 'final_url', r.url) as address, r.state, r.fetched_at as made,
              (select max(c.created_at) from claim c where c.brain_id = $1 and c.record_id = r.id) as read_at
         from unnest($2::uuid[]) with ordinality as q(id, n)
         join record r on r.brain_id = $1 and r.id = q.id
        order by r.fetched_at nulls last, q.n`,
      [brainId, recordIds],
    );
    const facts = await tx.query<{ record_id: string | null; kind: string; n: number }>(
      `select c.record_id::text, case when c.kind = 'relation' then 'link' else 'fact' end as kind, count(*)::int as n
         from claim c join task t on t.id = c.task_id
        where c.brain_id = $1 and t.root_id = $2 and c.kind <> 'gap'
          and c.check_verdict is distinct from 'broken'
        group by 1, 2`,
      [brainId, input.rootId],
    );
    return { pages, facts };
  });
  const factsOf = new Map<string, number>();
  let facts = 0;
  let links = 0;
  for (const f of pageRows.facts) {
    if (f.kind === "link") links += f.n;
    else {
      facts += f.n;
      if (f.record_id) factsOf.set(f.record_id, (factsOf.get(f.record_id) ?? 0) + f.n);
    }
  }
  type Site = {
    host: string;
    pages: number;
    facts: number;
    open: number;
    failed: number;
    last: number;
    now: number;
  };
  const sites = new Map<string, Site>();
  let nowPage: LiveRound["now"] = null;
  let nowAt = -1;
  for (const p of pageRows.pages) {
    const host = hostOf(p.address);
    if (!host || !p.address) continue;
    const s = sites.get(host) ?? { host, pages: 0, facts: 0, open: 0, failed: 0, last: 0, now: 0 };
    s.pages += 1;
    s.facts += factsOf.get(p.id) ?? 0;
    if (reading.has(p.id)) s.open += 1;
    if (p.state === "failed" || p.state === "skipped") s.failed += 1;
    const last = p.read_at?.getTime() ?? p.made?.getTime() ?? 0;
    s.last = Math.max(s.last, last);
    const taken = takenAt.get(p.id);
    if (taken !== undefined) {
      s.now = Math.max(s.now, taken);
      if (taken > nowAt) {
        nowAt = taken;
        nowPage = { host: cutMiddle(host), address: cutMiddle(pathOf(p.address)), page: s.pages };
      }
    }
    sites.set(host, s);
  }
  const siteList = [...sites.values()]
    .sort((a, b) => b.now - a.now || b.last - a.last || a.host.localeCompare(b.host))
    .map((s) => ({
      host: cutMiddle(s.host),
      pages: s.pages,
      facts: s.facts,
      state: (s.open > 0 && !ended
        ? "reading"
        : s.failed === s.pages
          ? "blocked"
          : s.facts === 0
            ? "none"
            : "done") as SiteState,
      lastReadAt: s.last > 0 ? new Date(s.last) : null,
    }));
  const pages = pageRows.pages.filter(
    (p) => p.state !== "received" && p.state !== "failed" && p.state !== "skipped",
  ).length;

  // ---------- L5: the events after the cursor ----------
  const feed = await roundFeed(tx, brainId, input.rootId, input.after);

  return {
    taskId: input.rootId,
    depth,
    state: root.state,
    startedAt: root.created_at,
    step,
    pass,
    passes: input.passesOf(depth),
    waits,
    now: step === "read" || step === "write" ? nowPage : null,
    counts: { sites: sites.size, pages, facts, links },
    costUsd: await roundSpend(tx, input.rootId),
    capUsd: root.cap,
    sites: siteList,
    ...feed,
  };
}

/** L5: the round's events after the cursor, with what the screen needs to place each, read in the Brain. */
export async function roundFeed(
  tx: Tx,
  brainId: string,
  rootId: string,
  after: string | null,
): Promise<{ events: LiveRoundEvent[]; cursor: string; reset: boolean }> {
  const asked = parseCursor(after);
  return inBrain(tx, brainId, async () => {
    // $1 root, $2 seq, $3 count (-1: always the range again), $4 whether events are wanted at all (a cursor came),
    // $5 OVERLAP, $6 MOST. "same": seq is 0, or this round still has the event numbered seq.
    const rows = await tx.query<{
      same: boolean;
      top: string | null;
      new_count: string | null;
      seq: string | null;
      at: Date | null;
      kind: RoundEventKind | null;
      claim_id: string | null;
      thing_id: string | null;
      host: string | null;
      topic_id: string | null;
      to_topic_id: string | null;
      area: string | null;
      question: string | null;
      name: string | null;
    }>(
      `with c as (
         select $4::boolean and ($2::bigint = 0 or exists (select from round_event where root_id = $1 and seq = $2::bigint)) as same,
                (select count(*) from round_event where root_id = $1 and seq > $2::bigint - $5 and seq <= $2::bigint) as count_now
       ),
       picked as (
         select e.seq from round_event e, c
          where c.same and e.root_id = $1
            and e.seq > case when c.count_now <> $3::bigint then $2::bigint - $5 else $2::bigint end
          order by e.seq limit $6
       ),
       edge as (select coalesce((select max(seq) from picked),
                                case when (select same from c) then $2::bigint end,
                                (select max(seq) from round_event where root_id = $1), 0) as seq)
       select c.same, edge.seq::text as top,
              (select count(*) from round_event r where r.root_id = $1 and r.seq > edge.seq - $5 and r.seq <= edge.seq)::text as new_count,
              x.*
         from c cross join edge left join (
           select e.seq::text as seq, e.at, e.kind, e.claim_id::text, e.thing_id::text, e.host,
                  coalesce(cl.about_id, e.thing_id)::text as topic_id, cl.to_id::text as to_topic_id,
                  coalesce(cl.section_code, th.section_code) as area, cl.question_code as question,
                  case when e.kind = 'topic' then left(th.name, $7) end as name
             from picked p join round_event e on e.seq = p.seq
             left join claim cl on cl.brain_id = e.brain_id and cl.id = e.claim_id
             left join thing th on th.brain_id = e.brain_id and th.id = e.thing_id
            where (e.claim_id is null or cl.id is not null) and (e.thing_id is null or th.id is not null)
         ) x on true
        order by x.seq::bigint`,
      [
        rootId,
        asked?.seq ?? "0",
        asked?.count ?? -1,
        asked !== null,
        OVERLAP,
        ROUND_EVENTS_MOST,
        ROUND_TEXT_CUT,
      ],
    );
    const head = rows[0];
    const reset = asked !== null && head?.same === false;
    const top = head?.top ?? "0";
    const cursor = `${top}.${head?.new_count ?? "0"}`;
    const events: LiveRoundEvent[] = rows.flatMap((r) =>
      r.seq === null || r.at === null || r.kind === null
        ? []
        : [
            {
              seq: r.seq,
              at: r.at,
              kind: r.kind,
              claimId: r.claim_id,
              topicId: r.topic_id,
              toTopicId: r.to_topic_id,
              area: r.area,
              question: r.question,
              host: r.host === null ? null : cutMiddle(r.host),
              name: r.name,
            },
          ],
    );
    return { events, cursor, reset };
  });
}
