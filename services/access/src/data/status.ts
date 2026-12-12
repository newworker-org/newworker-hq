// What the worker loop and the queues are doing, as counts and times only (pnpm loop:status).
// Read only. It reads task, worker_beat and run_step, which hold no Brain's knowledge and are not sealed,
// so no Brain is named and no knowledge table is touched. It selects no name, id, address, note or text:
// only a worker name (a card's name, such as "reader"), a state, a reason code, counts and ages in seconds.
// A failed task's error text and handover are read only to sort them into a fixed code (errorClass) and leave here as that code.
// The ages are worked out by the database's clock, in the one transaction. SQL takes parameters only.

import type { Tx } from "./tx.js";

/** A beat older than this many seconds is not counted as "a beat in the last N minutes". */
export const BEAT_WINDOW_SECONDS = 300;
/** The workers of the record service (services/record), whose queue is the file reader's. */
export const FILE_READER_WORKER = "parser";
const RESEARCH_ROOT = { worker: "research-plan", kind: "research" } as const;
const OPEN_STATES = ["queued", "running", "waiting"];
const ENDED_STATES = ["done", "failed", "stopped"];

export type LoopStatus = {
  beatWindowSeconds: number;
  /** Per worker name: how many beat rows exist, and seconds since the newest one. */
  beats: { worker: string; rows: number; secondsSince: number }[];
  /** Worker cards that are current, and queued or waiting tasks whose worker has none (the loop never takes those). */
  cards: { current: number; queuedWithout: number };
  /** Per worker name and state. */
  tasks: { worker: string; state: string; count: number }[];
  /** Queued tasks, the oldest one's age, and how many of them are due now. */
  queued: { count: number; due: number; oldestSeconds: number | null };
  /** The oldest running task's age since it was made, and whether its lease has run out. */
  oldestRunning: { ageSeconds: number; leaseRanOut: boolean } | null;
  /** Tasks made in the last hour. */
  createdLastHour: number;
  /** Tasks now done, failed or stopped that wrote a step in the last hour (a task has no end time). */
  endedLastHour: number;
  /**
   * The last 5 failed tasks: worker, the task's kind, age (since the task's last step, or since it was made), the
   * reason code of its last step that had one, a safe error class (errorClass: a fixed code, never the error's text)
   * and its last three steps, newest first, by verb, kind, state and a target of a known shape only.
   */
  failed: {
    worker: string;
    kind: string;
    ageSeconds: number;
    reason: string | null;
    errorClass: string;
    steps: { verb: string; kind: string; state: string; target: string | null }[];
  }[];
  /** The file reader's queue (the worker "parser"): counts by state and the oldest queued task's age. */
  files: { states: { state: string; count: number }[]; oldestQueuedSeconds: number | null };
  /** Research rounds (root tasks): counts by state and the oldest open one's age. */
  rounds: { states: { state: string; count: number }[]; oldestOpenSeconds: number | null };
  /**
   * Thread J3: the last files read in the last 6 hours (at most 5), each with the tasks that came after it, step by
   * step: for each task its worker, depth (0 the file reader's task, 1 its follow-up, ...), state, seconds from made to
   * its first step (waiting), seconds from its first step to its last (working), and seconds from the file's own task
   * being made to this task's last step. Counts and seconds only.
   */
  files6h: {
    tasks: {
      worker: string;
      depth: number;
      state: string;
      waitSeconds: number | null;
      workSeconds: number | null;
      sinceFileSeconds: number | null;
      /** Thread L: the task's model calls, their own seconds added up (calls at once overlap), their output tokens. */
      modelCalls: number;
      modelSeconds: number | null;
      tokensOut: number | null;
    }[];
    /**
     * Thread M: seconds from the file's own task being made to the first step of its chain that wrote facts. Until
     * then only an asker of every area finds the file's passages by search (record_seen's early row, migration 0045).
     * Null when none was written yet.
     */
    firstFactsSeconds: number | null;
  }[];
};

/**
 * What a failed task's error was, as a fixed code: the error text is read here and never leaves this module. A thrown
 * error is written "The worker's code failed: <class>: <message>" (work/run.ts); the class is kept only when it is a
 * plain class name. A message of a known shape (our own code's words, never a Brain's) adds a code; any other is
 * "other". No host, key, query, name or Brain word can pass: every code is one of the fixed words below, or a class
 * name of letters only, or a three-digit status.
 */
const KNOWN_ERRORS: [RegExp, string | ((m: RegExpExecArray) => string)][] = [
  [/the plan named no question/, "plan_kept_no_question"],
  [/The file gate answered (\d{3})\b/, (m) => `file_gate_${m[1]}`],
  [/file gate's address/, "file_gate_address"],
  [/\bfetch failed\b/, "fetch_failed"],
  [
    /\b(ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT|UND_ERR_CLOSED|UND_ERR_ABORTED)\b/,
    (m) => `net_${(m[1] ?? "").toLowerCase()}`,
  ],
  [/kept as a text file: the searcher needs a file store/, "no_file_store"],
  [/the round has no search tool/, "no_search_tool"],
  [/this loop has no search set up/, "no_web_settings"],
  [/the round's Brain is not there/, "no_brain"],
  [/waiting for the model/, "model_wait"],
  [/cannot be run: /, "card_cannot_run"],
  [/it asked to come back in/, "bad_come_back"],
  [/a query is at most|a search needs a query|country and lang are two small letters/, "bad_query"],
  [/Taken \d+ times and its runner stopped each time/, "taken_too_often"],
  [/the call failed \d+ times with an error that is not known/, "unknown_call_error"],
  [
    /permission denied|row-level security|violates|duplicate key|syntax error|does not exist/,
    "database",
  ],
];

export function errorClass(error: string | null, handover: string | null): string {
  const text = error ?? "";
  const thrown = /^The worker's code failed: ([A-Za-z][A-Za-z0-9]{0,39}): /.exec(text);
  const known = [text, handover ?? ""].flatMap((t) => {
    for (const [re, out] of KNOWN_ERRORS) {
      const m = re.exec(t);
      if (m) return [typeof out === "string" ? out : out(m)];
    }
    return [];
  })[0];
  const cls = thrown?.[1] === "error" ? "DatabaseError" : thrown?.[1];
  if (cls && known) return `${cls} ${known}`;
  if (cls) return `${cls} other`;
  if (known) return known;
  return error === null && handover === null ? "no error written" : "other";
}

/** A step's target, only when it has one of the loop's own fixed shapes (never a query, a name or an address). */
const SAFE_TARGET =
  /^(round pass \d{1,3}( (PLAN|PICK|NEXT|reads|waiting|denetle))?|round list( queued)?|close|model:wait|model:retry|a web search held back)$/;
export const safeTarget = (t: string | null): string | null =>
  t !== null && SAFE_TARGET.test(t) ? t : null;

const secs = (n: unknown): number | null => (n === null || n === undefined ? null : Number(n));

export async function loopStatus(tx: Tx): Promise<LoopStatus> {
  const beats = await tx.query<{ worker: string; rows: number; seconds: number }>(
    `select worker, count(*)::int as rows, floor(extract(epoch from now() - max(at)))::int as seconds
       from worker_beat group by worker order by worker`,
  );
  const cards = await tx.query<{ current: number; without: number }>(
    `select (select count(*)::int from worker_card where status = 'current') as current,
            (select count(*)::int from task t where t.state in ('queued', 'waiting')
                and not exists (select 1 from worker_card w
                                 where w.worker = t.worker and w.status = 'current')) as without`,
  );
  const tasks = await tx.query<{ worker: string; state: string; count: number }>(
    `select worker, state, count(*)::int as count from task group by worker, state order by worker, state`,
  );
  const queued = await tx.query<{ count: number; due: number; oldest: number | null }>(
    `select count(*)::int as count, (count(*) filter (where wake_at <= now()))::int as due,
            floor(extract(epoch from now() - min(created_at) filter (where wake_at <= now())))::int as oldest
       from task where state = 'queued'`,
  );
  const running = await tx.query<{ age: number; ran_out: boolean }>(
    `select floor(extract(epoch from now() - created_at))::int as age,
            coalesce(lease_until < now(), false) as ran_out
       from task where state = 'running' order by created_at limit 1`,
  );
  const made = await tx.query<{ created: number }>(
    `select count(*)::int as created from task where created_at > now() - interval '1 hour'`,
  );
  const ended = await tx.query<{ ended: number }>(
    `select count(*)::int as ended from task t
      where t.state = any($1::text[])
        and t.id in (select s.task_id from run_step s where s.at > now() - interval '1 hour')`,
    [ENDED_STATES],
  );
  const failed = await tx.query<{
    id: string;
    worker: string;
    kind: string;
    age: number;
    reason: string | null;
    error: string | null;
    handover: string | null;
  }>(
    `select t.id, t.worker, t.kind, floor(extract(epoch from now() - coalesce(l.at, t.created_at)))::int as age,
            r.reason, e.error, t.handover
       from task t
       left join lateral (select s.at from run_step s where s.task_id = t.id order by s.n desc limit 1) l on true
       left join lateral (select s.reason from run_step s where s.task_id = t.id and s.reason is not null
                           order by s.n desc limit 1) r on true
       left join lateral (select s.error from run_step s where s.task_id = t.id and s.state = 'failed'
                           and s.error is not null order by s.n desc limit 1) e on true
      where t.state = 'failed'
      order by coalesce(l.at, t.created_at) desc limit 5`,
  );
  const lastSteps = await tx.query<{
    task_id: string;
    verb: string;
    kind: string;
    state: string;
    target: string | null;
  }>(
    `select x.task_id, x.verb, x.kind, x.state, x.target from (
       select s.task_id, s.verb, s.kind, s.state, s.target,
              row_number() over (partition by s.task_id order by s.n desc) as k
         from run_step s where s.task_id = any($1::uuid[])) x
      where x.k <= 3 order by x.task_id, x.k`,
    [failed.map((f) => f.id)],
  );
  const files = await tx.query<{ state: string; count: number }>(
    `select state, count(*)::int as count from task where worker = $1 group by state order by state`,
    [FILE_READER_WORKER],
  );
  const filesOldest = await tx.query<{ oldest: number | null }>(
    `select floor(extract(epoch from now() - min(created_at)))::int as oldest
       from task where worker = $1 and state = 'queued'`,
    [FILE_READER_WORKER],
  );
  const rounds = await tx.query<{ state: string; count: number }>(
    `select state, count(*)::int as count from task
      where worker = $1 and kind = $2 and parent_id is null group by state order by state`,
    [RESEARCH_ROOT.worker, RESEARCH_ROOT.kind],
  );
  const roundsOldest = await tx.query<{ oldest: number | null }>(
    `select floor(extract(epoch from now() - min(created_at)))::int as oldest
       from task where worker = $1 and kind = $2 and parent_id is null and state = any($3::text[])`,
    [RESEARCH_ROOT.worker, RESEARCH_ROOT.kind, OPEN_STATES],
  );
  // J3: each recent file's chain of tasks (parent_id), at most 4 deep and 40 tasks a file.
  const chain = await tx.query<{
    root: string;
    worker: string;
    depth: number;
    state: string;
    wait: number | null;
    work: number | null;
    since: number | null;
    calls: number;
    model_ms: number | null;
    tokens_out: number | null;
    first_wrote: number | null;
  }>(
    `with recursive roots as (
       select id, created_at from task
        where worker = $1 and parent_id is null and not (input ? 'part')
          and created_at > now() - interval '6 hours'
        order by created_at desc limit 5
     ), tree as (
       select r.id as root, r.created_at as root_at, r.id, 0 as depth from roots r
       union all
       select tr.root, tr.root_at, t.id, tr.depth + 1 from tree tr join task t on t.parent_id = tr.id
        where tr.depth < 4 and not (t.worker = $1 and t.input ? 'part')
     )
     select tr.root::text as root, t.worker, tr.depth, t.state,
            floor(extract(epoch from s.first_at - t.created_at))::int as wait,
            floor(extract(epoch from s.last_at - s.first_at))::int as work,
            floor(extract(epoch from s.last_at - tr.root_at))::int as since,
            s.calls, s.model_ms, s.tokens_out,
            floor(extract(epoch from s.first_wrote - tr.root_at))::int as first_wrote
       from tree tr join task t on t.id = tr.id
       left join lateral (select min(x.at) as first_at, max(x.at) as last_at,
                                 (count(*) filter (where x.model is not null and x.ms is not null))::int as calls,
                                 (sum(x.ms) filter (where x.model is not null))::bigint::float8 as model_ms,
                                 (sum(x.tokens_out) filter (where x.model is not null))::bigint::float8 as tokens_out,
                                 min(x.at) filter (where x.verb = 'wrote' and x.claims > 0) as first_wrote
                            from run_step x where x.task_id = t.id) s on true
      order by tr.root_at desc, tr.root, tr.depth, t.created_at
      limit 200`,
    [FILE_READER_WORKER],
  );
  const files6h = new Map<string, LoopStatus["files6h"][number]["tasks"]>();
  const firstFacts = new Map<string, number>();
  for (const c of chain) {
    if (c.first_wrote !== null) {
      const was = firstFacts.get(c.root);
      firstFacts.set(c.root, was === undefined ? c.first_wrote : Math.min(was, c.first_wrote));
    }
    const list = files6h.get(c.root) ?? [];
    if (list.length < 40) {
      list.push({
        worker: c.worker,
        depth: c.depth,
        state: c.state,
        waitSeconds: secs(c.wait),
        workSeconds: secs(c.work),
        sinceFileSeconds: secs(c.since),
        modelCalls: c.calls ?? 0,
        modelSeconds: c.model_ms === null ? null : Math.round(Number(c.model_ms) / 1000),
        tokensOut: c.tokens_out === null ? null : Number(c.tokens_out),
      });
    }
    files6h.set(c.root, list);
  }
  const q = queued[0];
  const run = running[0];
  return {
    cards: { current: cards[0]?.current ?? 0, queuedWithout: cards[0]?.without ?? 0 },
    beatWindowSeconds: BEAT_WINDOW_SECONDS,
    beats: beats.map((b) => ({ worker: b.worker, rows: b.rows, secondsSince: Number(b.seconds) })),
    tasks,
    queued: { count: q?.count ?? 0, due: q?.due ?? 0, oldestSeconds: secs(q?.oldest) },
    oldestRunning: run ? { ageSeconds: Number(run.age), leaseRanOut: run.ran_out } : null,
    createdLastHour: made[0]?.created ?? 0,
    endedLastHour: ended[0]?.ended ?? 0,
    failed: failed.map((f) => ({
      worker: f.worker,
      kind: f.kind,
      ageSeconds: Number(f.age),
      reason: f.reason,
      errorClass: errorClass(f.error, f.handover),
      steps: lastSteps
        .filter((st) => st.task_id === f.id)
        .map((st) => ({
          verb: st.verb,
          kind: st.kind,
          state: st.state,
          target: safeTarget(st.target),
        })),
    })),
    files: { states: files, oldestQueuedSeconds: secs(filesOldest[0]?.oldest) },
    rounds: { states: rounds, oldestOpenSeconds: secs(roundsOldest[0]?.oldest) },
    files6h: [...files6h.entries()].map(([root, tasks]) => ({
      tasks,
      firstFactsSeconds: secs(firstFacts.get(root) ?? null),
    })),
  };
}
