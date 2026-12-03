// What Ask reads and adds in a Brain (migration 0013; docs/contracts/data.md, "Conversations, keeps and
// flags" and "The Brain asks back"; api.md, "Phase 2").
//
// - Only turns: every read of "answer" here asks for "conversation_id is not null", word for word, so the
//   partial index answer_brain_time serves it and an exam or command-line answer never shows.
// - Every statement names its Brain twice: the caller has named it for the seal (inBrain), and each statement
//   also says brain_id = $1.
// - A question's text, and a question back with its choices, go only to its asker and a Yönetici (in wave 2,
//   the role "founder"). People are not part of the seal: code holds that rule, with tests.
// - SQL takes parameters only. The filters are parameters too, never pieces of text.
// - No engine logic here: nothing queues a task, nothing calls a model.

import type { AnswerState, AskBackView, ConversationLine, MarkView, TurnLine } from "@hq/contracts";
import { CAPITALS, LATIN_FROM, LATIN_TO, SMALLS } from "../work/fold.js";
import type { Tx } from "./tx.js";

/** Who is asking: their person id, and whether they are a Yönetici (role founder in wave 2). */
export type Viewer = { id: string; admin: boolean };

/** The day edge on screen. The money month stays the wrapper's own window. */
export const DAY_ZONE = "Europe/Istanbul";

/** A to Z and the Latin-1 capitals, paired by position: the same two lists as the column's swap in 0013. */
export const OTHER_CAPITALS = "ABCDEFGHIJKLMNOPQRSTUVWXYZÀÁÃÄÅÆÈÉÊËÌÍÏÐÑÒÓÔÕØÙÚÝÞ";
export const OTHER_SMALLS = "abcdefghijklmnopqrstuvwxyzàáãäåæèéêëìíïðñòóôõøùúýþ";

const SMALL = new Map([
  ...[...CAPITALS].map((c, i) => [c, SMALLS[i] ?? c] as const),
  ...[...OTHER_CAPITALS].map((c, i) => [c, OTHER_SMALLS[i] ?? c] as const),
]);
const LATIN = new Map([...LATIN_FROM].map((c, i) => [c, LATIN_TO[i] ?? c]));

/**
 * The code twin of answer.question_plain (0013): the Turkish capitals, A to Z and the Latin-1 capitals made
 * small by a fixed swap, then the Turkish letters as Latin ones. Every other letter stays as it is, as in the
 * column: lower() is not used on either side, because the database's lower() follows its language setting.
 */
export const plainQuestion = (text: string): string =>
  [...text.normalize("NFC")]
    .map((c) => SMALL.get(c) ?? c)
    .map((c) => LATIN.get(c) ?? c)
    .join("");

/** A search pattern for "like … escape '\'": the folded words, with \ % _ escaped, inside %…%. */
export const searchPattern = (q: string): string =>
  `%${plainQuestion(q).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** From task.state. "stopped" is a task the money wrapper refused, never a person's stop. */
export function answerState(taskState: string): AnswerState {
  if (taskState === "done") return "ready";
  if (taskState === "failed") return "failed";
  if (taskState === "stopped") return "stopped";
  return "working";
}

// ---------- the shared pieces of SQL: constant text, no values ----------

/** A mark stands while no undo names it. "m" is the mark. */
const STANDS =
  "not exists (select from mark_undo u where u.brain_id = m.brain_id and u.mark_id = m.id)";

/** The columns of one turn line. "a" is the answer, "t" its task. */
const TURN_COLUMNS = `a.id::text as answer_id, a.conversation_id::text as conversation_id, a.turn,
  a.question, a.asked_by::text as asked_by, a.created_at as asked_at, t.state as task_state,
  jsonb_array_length(a.known) as known,
  coalesce(array_length(array_remove(regexp_split_to_array(coalesce(a.thinking, ''), E'\\n'), ''), 1), 0) as thinking,
  exists (select from mark m where m.brain_id = a.brain_id and m.answer_id = a.id and m.kind = 'keep'
            and ${STANDS}) as kept,
  exists (select from mark m where m.brain_id = a.brain_id and m.answer_id = a.id and m.kind = 'flag'
            and ${STANDS}) as flagged,
  exists (select from answer_fact f join claim c on c.brain_id = f.brain_id and c.id = f.claim_id
           where f.brain_id = a.brain_id and f.answer_id = a.id and c.retired_at > a.created_at) as changed,
  a.ask_back is not null as asked_back`;

type TurnRow = {
  answer_id: string;
  conversation_id: string;
  turn: number;
  question: string;
  asked_by: string | null;
  asked_at: Date;
  task_state: string;
  known: number;
  thinking: number;
  kept: boolean;
  flagged: boolean;
  changed: boolean;
  asked_back: boolean;
};

const mayRead = (viewer: Viewer, askedBy: string | null) => viewer.admin || askedBy === viewer.id;

function turnLine(row: TurnRow, viewer: Viewer): TurnLine {
  return {
    answer_id: row.answer_id,
    conversation_id: row.conversation_id,
    turn: row.turn,
    question: mayRead(viewer, row.asked_by) ? row.question : null,
    asked_at: row.asked_at.toISOString(),
    state: answerState(row.task_state),
    known: row.known,
    thinking: row.thinking,
    kept: row.kept,
    flagged: row.flagged,
    changed: row.changed,
    asked_back: row.asked_back,
  };
}

// ---------- conversations ----------

type ConversationRow = {
  id: string;
  day: string;
  started_by: string;
  started_at: Date;
  last_at: Date;
  turns: number;
  title: string | null;
};

/** One conversation's line, from its own turns through answer_turn. "c" is the conversation. */
const CONVERSATION_COLUMNS = `c.id::text as id, c.started_by::text as started_by, c.created_at as started_at,
  to_char(c.created_at at time zone '${DAY_ZONE}', 'YYYY-MM-DD') as day,
  s.last_at, s.turns, (select f.question from answer f
     where f.brain_id = c.brain_id and f.conversation_id = c.id and f.turn = 1) as title`;
const CONVERSATION_TURNS = `cross join lateral (
    select max(a.created_at) as last_at, count(*)::int as turns from answer a
     where a.brain_id = c.brain_id and a.conversation_id = c.id and a.conversation_id is not null) s`;

function conversationLine(row: ConversationRow, viewer: Viewer): ConversationLine {
  const mine = row.started_by === viewer.id;
  return {
    id: row.id,
    day: row.day,
    started_at: row.started_at.toISOString(),
    last_at: row.last_at.toISOString(),
    turns: row.turns,
    title: mine || viewer.admin ? row.title : null,
    mine,
  };
}

/** The Brain's conversations, newest first, older than "before". Only conversations that hold a turn. */
export async function conversations(
  tx: Tx,
  brainId: string,
  viewer: Viewer,
  page: { before: Date | null; limit: number },
): Promise<{ conversations: ConversationLine[]; next: string | null; total: number }> {
  const rows = await tx.query<ConversationRow>(
    `select ${CONVERSATION_COLUMNS} from conversation c ${CONVERSATION_TURNS}
      where c.brain_id = $1 and s.turns > 0 and ($2::timestamptz is null or c.created_at < $2)
      order by c.created_at desc, c.id desc limit $3`,
    [brainId, page.before, page.limit],
  );
  const total = await tx.query<{ n: number }>(
    `select count(*)::int as n from conversation c
      where c.brain_id = $1
        and exists (select from answer a where a.brain_id = c.brain_id and a.conversation_id = c.id
                      and a.conversation_id is not null)`,
    [brainId],
  );
  const last = rows.at(-1);
  return {
    conversations: rows.map((r) => conversationLine(r, viewer)),
    next: rows.length === page.limit && last ? last.started_at.toISOString() : null,
    total: total[0]?.n ?? 0,
  };
}

/** One conversation and its turns, newest first, below "beforeTurn". Only its starter or a Yönetici. */
export async function conversationTurns(
  tx: Tx,
  brainId: string,
  viewer: Viewer,
  conversationId: string,
  page: { beforeTurn: number | null; limit: number },
): Promise<
  | { kind: "ok"; conversation: ConversationLine; turns: TurnLine[]; older: number }
  | { kind: "not_found" }
  | { kind: "not_allowed" }
> {
  const heads = await tx.query<ConversationRow>(
    `select ${CONVERSATION_COLUMNS} from conversation c ${CONVERSATION_TURNS}
      where c.brain_id = $1 and c.id = $2 and s.turns > 0`,
    [brainId, conversationId],
  );
  const head = heads[0];
  if (!head) return { kind: "not_found" };
  if (head.started_by !== viewer.id && !viewer.admin) return { kind: "not_allowed" };
  const rows = await tx.query<TurnRow>(
    `select ${TURN_COLUMNS} from answer a join task t on t.id = a.task_id
      where a.brain_id = $1 and a.conversation_id = $2 and a.conversation_id is not null
        and ($3::int is null or a.turn < $3)
      order by a.turn desc limit $4`,
    [brainId, conversationId, page.beforeTurn, page.limit],
  );
  const lowest = rows.at(-1)?.turn ?? page.beforeTurn;
  const older = await tx.query<{ n: number }>(
    `select count(*)::int as n from answer a
      where a.brain_id = $1 and a.conversation_id = $2 and a.conversation_id is not null
        and ($3::int is null or a.turn < $3)`,
    [brainId, conversationId, lowest ?? null],
  );
  return {
    kind: "ok",
    conversation: conversationLine(head, viewer),
    turns: rows.map((r) => turnLine(r, viewer)),
    older: rows.length === 0 && lowest === null ? 0 : (older[0]?.n ?? 0),
  };
}

// ---------- search and the three lists ----------

export type AnswerFilter = "kept" | "flagged" | "thinking";

/**
 * Turns, newest first, older than "before". "q" searches the words of the viewer's own questions only
 * (folded the Turkish way, wildcards escaped). "filter" gives "Kaydedilenler", "İşaretli" or "Yorumlu".
 */
export async function findTurns(
  tx: Tx,
  brainId: string,
  viewer: Viewer,
  search: { q: string | null; filter: AnswerFilter | null; before: Date | null; limit: number },
): Promise<{ answers: TurnLine[]; next: string | null }> {
  const rows = await tx.query<TurnRow>(
    `select ${TURN_COLUMNS} from answer a join task t on t.id = a.task_id
      where a.brain_id = $1 and a.conversation_id is not null
        and ($2::timestamptz is null or a.created_at < $2)
        and ($3::text is null or (a.asked_by = $4 and a.question_plain like $3 escape '\\'))
        and ($5::text is distinct from 'kept' or exists (select from mark m
              where m.brain_id = a.brain_id and m.answer_id = a.id and m.kind = 'keep' and ${STANDS}))
        and ($5::text is distinct from 'flagged' or exists (select from mark m
              where m.brain_id = a.brain_id and m.answer_id = a.id and m.kind = 'flag' and ${STANDS}))
        and ($5::text is distinct from 'thinking' or coalesce(btrim(a.thinking), '') <> '')
      order by a.created_at desc, a.id desc limit $6`,
    [
      brainId,
      search.before,
      search.q === null ? null : searchPattern(search.q),
      viewer.id,
      search.filter,
      search.limit,
    ],
  );
  const last = rows.at(-1);
  return {
    answers: rows.map((r) => turnLine(r, viewer)),
    next: rows.length === search.limit && last ? last.asked_at.toISOString() : null,
  };
}

// ---------- keep, flag and undo ----------

type MarkRow = {
  id: string;
  kind: "keep" | "flag";
  reason: "wrong" | "missing" | "badly_told" | null;
  answer_id: string | null;
  claim_id: string | null;
  by_id: string;
  by_name: string;
  at: Date;
  undone_at: Date | null;
};

const MARK_COLUMNS = `m.id::text as id, m.kind, m.reason, m.answer_id::text as answer_id,
  m.claim_id::text as claim_id, m.by_person::text as by_id, p.name as by_name, m.at,
  (select u.at from mark_undo u where u.brain_id = m.brain_id and u.mark_id = m.id) as undone_at`;

const markView = (r: MarkRow): MarkView => ({
  id: r.id,
  kind: r.kind,
  reason: r.reason,
  answer_id: r.answer_id,
  claim_id: r.claim_id,
  by: { id: r.by_id, name: r.by_name },
  at: r.at.toISOString(),
  undone_at: r.undone_at?.toISOString() ?? null,
});

async function markById(tx: Tx, brainId: string, markId: string): Promise<MarkRow | null> {
  const rows = await tx.query<MarkRow>(
    `select ${MARK_COLUMNS} from mark m join person p on p.id = m.by_person
      where m.brain_id = $1 and m.id = $2`,
    [brainId, markId],
  );
  return rows[0] ?? null;
}

export type MarkInput =
  | { kind: "keep"; answer_id: string }
  | {
      kind: "flag";
      reason: "wrong" | "missing" | "badly_told";
      answer_id?: string | undefined;
      claim_id?: string | undefined;
    };

/**
 * Adds a keep or a flag. A keep locks its answer row first, so two keeps at once leave one that stands:
 * the second waits, then finds the first and answers it ("existing").
 */
export async function addMark(
  tx: Tx,
  brainId: string,
  personId: string,
  input: MarkInput,
): Promise<
  { kind: "added" | "existing"; mark: MarkView } | { kind: "not_found" } | { kind: "bad_request" }
> {
  if (input.answer_id !== undefined) {
    // Only a turn, in this Brain. The keep holds the row until the piece of work ends.
    const lock = input.kind === "keep" ? "for update of a" : "";
    const answers = await tx.query<{ ask_back: string | null }>(
      `select a.ask_back from answer a
        where a.brain_id = $1 and a.id = $2 and a.conversation_id is not null ${lock}`,
      [brainId, input.answer_id],
    );
    const answer = answers[0];
    if (!answer) return { kind: "not_found" };
    // A question back has nothing to reuse: it can be flagged, never kept.
    if (input.kind === "keep" && answer.ask_back !== null) return { kind: "bad_request" };
  }
  if (input.kind === "flag" && input.claim_id !== undefined) {
    const claims = await tx.query("select 1 from claim where brain_id = $1 and id = $2", [
      brainId,
      input.claim_id,
    ]);
    if (claims.length === 0) return { kind: "not_found" };
  }
  if (input.kind === "keep") {
    const standing = await tx.query<{ id: string }>(
      `select m.id::text as id from mark m
        where m.brain_id = $1 and m.answer_id = $2 and m.kind = 'keep' and ${STANDS}
        order by m.at limit 1`,
      [brainId, input.answer_id],
    );
    const found = standing[0] && (await markById(tx, brainId, standing[0].id));
    if (found) return { kind: "existing", mark: markView(found) };
  }
  const made = await tx.query<{ id: string }>(
    `insert into mark (brain_id, kind, answer_id, claim_id, reason, by_person)
     values ($1, $2, $3, $4, $5, $6) returning id::text`,
    [
      brainId,
      input.kind,
      input.answer_id ?? null,
      input.kind === "flag" ? (input.claim_id ?? null) : null,
      input.kind === "flag" ? input.reason : null,
      personId,
    ],
  );
  const row = made[0] && (await markById(tx, brainId, made[0].id));
  if (!row) throw new Error("the mark was not written");
  return { kind: "added", mark: markView(row) };
}

/** Takes a mark back. Only its author or a Yönetici. A mark undone already answers as it is. */
export async function undoMark(
  tx: Tx,
  brainId: string,
  viewer: Viewer,
  markId: string,
): Promise<
  { kind: "undone" | "already"; mark: MarkView } | { kind: "not_found" } | { kind: "not_allowed" }
> {
  const mark = await markById(tx, brainId, markId);
  if (!mark) return { kind: "not_found" };
  // A mark on an answer that is not a turn is not shown, so it is not there.
  if (mark.answer_id !== null) {
    const turn = await tx.query(
      "select 1 from answer a where a.brain_id = $1 and a.id = $2 and a.conversation_id is not null",
      [brainId, mark.answer_id],
    );
    if (turn.length === 0) return { kind: "not_found" };
  }
  if (mark.by_id !== viewer.id && !viewer.admin) return { kind: "not_allowed" };
  if (mark.undone_at !== null) return { kind: "already", mark: markView(mark) };
  const added = await tx.query(
    `insert into mark_undo (brain_id, mark_id, by_person) values ($1, $2, $3)
     on conflict (brain_id, mark_id) do nothing returning mark_id`,
    [brainId, markId, viewer.id],
  );
  const after = await markById(tx, brainId, markId);
  if (!after) throw new Error("the mark is gone");
  return { kind: added.length > 0 ? "undone" : "already", mark: markView(after) };
}

// ---------- asking back: the tap ----------

type AskBackRow = {
  conversation_id: string;
  started_by: string;
  ask_back: string | null;
  ask_back_pick: number | null;
  ask_back_picked_at: Date | null;
  newest: boolean;
};

async function askBackOf(tx: Tx, brainId: string, answerId: string): Promise<AskBackRow | null> {
  const rows = await tx.query<AskBackRow>(
    `select a.conversation_id::text as conversation_id, c.started_by::text as started_by, a.ask_back,
            a.ask_back_pick, a.ask_back_picked_at,
            not exists (select from answer b where b.brain_id = a.brain_id
                          and b.conversation_id = a.conversation_id and b.turn > a.turn) as newest
       from answer a join conversation c on c.brain_id = a.brain_id and c.id = a.conversation_id
      where a.brain_id = $1 and a.id = $2 and a.conversation_id is not null`,
    [brainId, answerId],
  );
  return rows[0] ?? null;
}

async function askBackView(tx: Tx, brainId: string, answerId: string): Promise<AskBackView | null> {
  const row = await askBackOf(tx, brainId, answerId);
  if (!row || row.ask_back === null) return null;
  const choices = await tx.query<{ n: number; label: string; thing_id: string | null }>(
    `select n, label, thing_id::text as thing_id from ask_back_choice
      where brain_id = $1 and answer_id = $2 order by n`,
    [brainId, answerId],
  );
  return {
    question: row.ask_back,
    choices,
    picked: row.ask_back_pick,
    picked_at: row.ask_back_picked_at?.toISOString() ?? null,
    open: row.ask_back_pick === null && row.newest,
  };
}

export type PickResult =
  | { kind: "ok"; ask_back: AskBackView }
  | { kind: "not_found" }
  | { kind: "not_allowed" }
  | { kind: "not_a_question_back" }
  | { kind: "already_tapped" }
  | { kind: "wrong_choice" };

/**
 * A tap on a question back. It stores the choice, nothing else: no turn, no task (F3-1). Only the
 * conversation's starter, only while it is the newest turn, and once. "Once" and "newest" sit in the
 * update itself, so two taps at once store one: the second waits for the row and then changes nothing.
 */
export async function pickChoice(
  tx: Tx,
  brainId: string,
  viewer: Viewer,
  answerId: string,
  n: number,
): Promise<PickResult> {
  const row = await askBackOf(tx, brainId, answerId);
  if (!row) return { kind: "not_found" };
  if (row.started_by !== viewer.id) return { kind: "not_allowed" };
  if (row.ask_back === null) return { kind: "not_a_question_back" };
  if (row.ask_back_pick !== null) return { kind: "already_tapped" };
  if (!row.newest) return { kind: "not_a_question_back" };
  const choice = await tx.query(
    "select 1 from ask_back_choice where brain_id = $1 and answer_id = $2 and n = $3",
    [brainId, answerId, n],
  );
  if (choice.length === 0) return { kind: "wrong_choice" };
  const changed = await tx.query(
    `update answer a set ask_back_pick = $3, ask_back_picked_at = now()
      where a.brain_id = $1 and a.id = $2 and a.conversation_id is not null
        and a.ask_back is not null and a.ask_back_pick is null
        and not exists (select from answer b where b.brain_id = a.brain_id
                          and b.conversation_id = a.conversation_id and b.turn > a.turn)
      returning a.id`,
    [brainId, answerId, n],
  );
  if (changed.length === 0) {
    const now = await askBackOf(tx, brainId, answerId);
    return now?.ask_back_pick !== null && now?.ask_back_pick !== undefined
      ? { kind: "already_tapped" }
      : { kind: "not_a_question_back" };
  }
  const view = await askBackView(tx, brainId, answerId);
  if (!view) throw new Error("the question back is gone");
  return { kind: "ok", ask_back: view };
}

// ---------- the frame ----------

/**
 * The count line. "checked": live facts whose trust is checked or confirmed. "in_clash": live facts in a
 * clashes tie with another live fact whose periods overlap (a missing end is open). The caller names the Brain.
 */
export async function brainCounts(
  tx: Tx,
  brainId: string,
): Promise<{ facts: number; checked: number; in_clash: number; latest_at: string | null }> {
  const rows = await tx.query<{ facts: number; checked: number; latest: Date | null }>(
    `select count(*) filter (where state = 'live')::int as facts,
            count(*) filter (where state = 'live' and trust in ('checked', 'confirmed'))::int as checked,
            max(created_at) as latest
       from claim where brain_id = $1`,
    [brainId],
  );
  const clash = await tx.query<{ n: number }>(
    `select count(distinct x.id)::int as n from (
       select unnest(array[a.id, b.id]) as id
         from claim_tie t
         join claim a on a.brain_id = t.brain_id and a.id = t.from_id
         join claim b on b.brain_id = t.brain_id and b.id = t.to_id
        where t.brain_id = $1 and t.tie = 'clashes' and a.state = 'live' and b.state = 'live'
          and daterange(a.true_from, a.true_to, '[]') && daterange(b.true_from, b.true_to, '[]')) x`,
    [brainId],
  );
  const row = rows[0];
  return {
    facts: row?.facts ?? 0,
    checked: row?.checked ?? 0,
    in_clash: clash[0]?.n ?? 0,
    latest_at: row?.latest?.toISOString() ?? null,
  };
}

/** The one Brain of kind "own", for Home. The brain table holds no knowledge. */
export async function ownBrain(tx: Tx): Promise<{ slug: string; name: string } | null> {
  const rows = await tx.query<{ slug: string; name: string }>(
    "select slug, name from brain where kind = 'own' order by created_at limit 1",
  );
  return rows[0] ?? null;
}

/** "bugün N satır": today in Europe/Istanbul at "now", and the steps written since it began. */
export async function stepsToday(tx: Tx, now: Date): Promise<{ day: string; lines: number }> {
  const rows = await tx.query<{ day: string; lines: number }>(
    `with d as (select ($1::timestamptz at time zone '${DAY_ZONE}')::date as day)
     select to_char(d.day, 'YYYY-MM-DD') as day,
            (select count(*)::int from run_step s
              where s.at >= (d.day::timestamp at time zone '${DAY_ZONE}') and s.at <= $1::timestamptz) as lines
       from d`,
    [now],
  );
  const row = rows[0];
  if (!row) throw new Error("the day was not worked out");
  return row;
}
