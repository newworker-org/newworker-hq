// What Ask reads and adds in a Brain (migration 0013; docs/contracts/data.md, "Conversations, keeps and
// flags" and "The Brain asks back"; api.md, "Phase 2").
//
// - Only turns: every read of "answer" here asks for "conversation_id is not null", word for word, so the
//   partial index answer_brain_time serves it and an exam or command-line answer never shows.
// - Every statement names its Brain twice: the caller has named it for the seal (inBrain), and each statement
//   also says brain_id = $1.
// - A conversation is its starter's only (contract line B-S4, esad 15 Dec 2026 2:43 PM): its turns, their question
//   text, answers, questions back and choices, keeps and flags, sources and steps go to conversation.started_by and
//   to nobody else, a Yönetici included. Each read names the starter in its own statement (never a filter after
//   reading), and someone else's conversation or answer is not there: not_found, so a 404 does not say it exists.
//   People are not part of the seal: code holds that rule, with tests.
// - SQL takes parameters only. The filters are parameters too, never pieces of text.
// - No engine logic here: nothing calls a model. queueTurn writes the Answerer's task through queueAnswer, the
//   same task input the exam's queue writes (the measure guard, test/db/ask-guard.ts); the loop runs it.

import type {
  AnswerState,
  AskBackView,
  answerReply,
  askStep,
  ConversationLine,
  MarkView,
  RecordKind,
  STARTER_FROM,
  TaskState,
  TurnLine,
} from "@hq/contracts";
import type { z } from "zod";
import { CAPITALS, LATIN_FROM, LATIN_TO, SMALLS } from "../work/fold.js";
import { queueAnswer } from "./answer.js";
import { OUR_ORIGINS } from "./face.js";
import { areaName, askGap } from "./gap-words.js";
import type { BrainMonth } from "./money.js";
import { inBrain, type Tx } from "./tx.js";

type AnswerReply = z.infer<typeof answerReply>;
type AskStep = z.infer<typeof askStep>;
type StarterFrom = (typeof STARTER_FROM)[number];

/** Who is asking: their person id. No role widens Ask (contract line B-S4). */
export type Viewer = { id: string };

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

/**
 * B-S4: the turn "a" is in a conversation the person $n started. Constant text: only the parameter's number is put
 * in, never a value.
 */
const OWN_TURN = (n: number) =>
  `exists (select from conversation o where o.brain_id = a.brain_id and o.id = a.conversation_id
            and o.started_by = $${n}::uuid)`;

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

/** Every row comes from the viewer's own conversation (OWN_TURN), so its words are theirs to read. */
function turnLine(row: TurnRow): TurnLine {
  return {
    answer_id: row.answer_id,
    conversation_id: row.conversation_id,
    turn: row.turn,
    question: row.question,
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

/** Only the viewer's own conversations are read (B-S4), so the title is always theirs. */
function conversationLine(row: ConversationRow, viewer: Viewer): ConversationLine {
  const mine = row.started_by === viewer.id;
  return {
    id: row.id,
    day: row.day,
    started_at: row.started_at.toISOString(),
    last_at: row.last_at.toISOString(),
    turns: row.turns,
    title: mine ? row.title : null,
    mine,
  };
}

/**
 * The viewer's own conversations in the Brain, newest first, older than "before". Only conversations that hold a
 * turn. B-S4 (and C2.4 for a customer before it): no line, and no count, of anyone else's, a Yönetici's view too.
 */
export async function conversations(
  tx: Tx,
  brainId: string,
  viewer: Viewer,
  page: { before: Date | null; limit: number },
): Promise<{ conversations: ConversationLine[]; next: string | null; total: number }> {
  const rows = await tx.query<ConversationRow>(
    `select ${CONVERSATION_COLUMNS} from conversation c ${CONVERSATION_TURNS}
      where c.brain_id = $1 and c.started_by = $4::uuid and s.turns > 0
        and ($2::timestamptz is null or c.created_at < $2)
      order by c.created_at desc, c.id desc limit $3`,
    [brainId, page.before, page.limit, viewer.id],
  );
  const total = await tx.query<{ n: number }>(
    `select count(*)::int as n from conversation c
      where c.brain_id = $1 and c.started_by = $2::uuid
        and exists (select from answer a where a.brain_id = c.brain_id and a.conversation_id = c.id
                      and a.conversation_id is not null)`,
    [brainId, viewer.id],
  );
  const last = rows.at(-1);
  return {
    conversations: rows.map((r) => conversationLine(r, viewer)),
    next: rows.length === page.limit && last ? last.started_at.toISOString() : null,
    total: total[0]?.n ?? 0,
  };
}

/**
 * One conversation and its turns, newest first, below "beforeTurn". Only its starter (B-S4): anyone else's is
 * not_found, as one that is not there.
 */
export async function conversationTurns(
  tx: Tx,
  brainId: string,
  viewer: Viewer,
  conversationId: string,
  page: { beforeTurn: number | null; limit: number },
): Promise<
  | { kind: "ok"; conversation: ConversationLine; turns: TurnLine[]; older: number }
  | { kind: "not_found" }
> {
  const heads = await tx.query<ConversationRow>(
    `select ${CONVERSATION_COLUMNS} from conversation c ${CONVERSATION_TURNS}
      where c.brain_id = $1 and c.id = $2 and c.started_by = $3::uuid and s.turns > 0`,
    [brainId, conversationId, viewer.id],
  );
  const head = heads[0];
  if (!head) return { kind: "not_found" };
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
    turns: rows.map(turnLine),
    older: rows.length === 0 && lowest === null ? 0 : (older[0]?.n ?? 0),
  };
}

// ---------- search and the three lists ----------

export type AnswerFilter = "kept" | "flagged" | "thinking";

/**
 * The viewer's own turns (B-S4: of conversations they started), newest first, older than "before". "q" searches
 * their words (folded the Turkish way, wildcards escaped). "filter" gives "Kaydedilenler", "İşaretli" or "Yorumlu".
 */
export async function findTurns(
  tx: Tx,
  brainId: string,
  viewer: Viewer,
  search: { q: string | null; filter: AnswerFilter | null; before: Date | null; limit: number },
): Promise<{ answers: TurnLine[]; next: string | null }> {
  const rows = await tx.query<TurnRow>(
    `select ${TURN_COLUMNS} from answer a join task t on t.id = a.task_id
      where a.brain_id = $1 and a.conversation_id is not null and ${OWN_TURN(4)}
        and ($2::timestamptz is null or a.created_at < $2)
        and ($3::text is null or a.question_plain like $3 escape '\\')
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
    answers: rows.map(turnLine),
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
 * the second waits, then finds the first and answers it ("existing"). B-S4: a mark on an answer only on a turn of a
 * conversation the person started; anyone else's is not_found. A flag on a fact alone is not Ask's: unchanged.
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
        where a.brain_id = $1 and a.id = $2 and a.conversation_id is not null and ${OWN_TURN(3)} ${lock}`,
      [brainId, input.answer_id, personId],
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

/**
 * Takes a mark back. Only its author (B-S4: no Yönetici). A mark on a turn of someone else's conversation is not
 * there for the viewer (not_found); not_allowed stays only for a mark they can see that another person made: a flag
 * on a fact (the fact's sheet lists it), or a mark another person left on their turn before B-S4. A mark undone
 * already answers as it is.
 */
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
  // A mark on an answer that is not a turn, or a turn of someone else's conversation, is not shown: not there.
  if (mark.answer_id !== null) {
    const turn = await tx.query(
      `select 1 from answer a
        where a.brain_id = $1 and a.id = $2 and a.conversation_id is not null and ${OWN_TURN(3)}`,
      [brainId, mark.answer_id, viewer.id],
    );
    if (turn.length === 0) return { kind: "not_found" };
  }
  if (mark.by_id !== viewer.id) return { kind: "not_allowed" };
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
  | { kind: "not_a_question_back" }
  | { kind: "already_tapped" }
  | { kind: "wrong_choice" };

/**
 * A tap on a question back. It stores the choice, nothing else: no turn, no task (F3-1). Only the
 * conversation's starter (anyone else: not_found, B-S4), only while it is the newest turn, and once. "Once" and
 * "newest" sit in the update itself, so two taps at once store one: the second waits for the row and then changes
 * nothing.
 */
export async function pickChoice(
  tx: Tx,
  brainId: string,
  viewer: Viewer,
  answerId: string,
  n: number,
): Promise<PickResult> {
  const row = await askBackOf(tx, brainId, answerId);
  if (!row || row.started_by !== viewer.id) return { kind: "not_found" };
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

// ---------- asking: a turn, its answer, its steps, the starters ----------

/** asked_as until wave 5 (api.md): level 4, and every area of the Brain's kind, in screen order. */
export async function askedAsOf(
  tx: Tx,
  brainId: string,
): Promise<{ level: number; sections: string[] }> {
  const rows = await tx.query<{ code: string }>(
    `select s.code from section s join brain b on b.kind = s.brain_kind
      where b.id = $1 order by s.pos, s.code`,
    [brainId],
  );
  return { level: 4, sections: rows.map((r) => r.code) };
}

/**
 * C2.4: the areas a customer's person may ask about in this Brain: every area that is not ours only (`us_only`: H, F),
 * and none at all unless they hold an open membership of this very Brain. Null: the person is one of us. A person
 * row this work cannot read (a customer's session reads only its own) counts as a customer with no area: the side
 * that shows less.
 */
export async function customerAreas(
  tx: Tx,
  brainId: string,
  personId: string,
): Promise<string[] | null> {
  const people = await tx.query<{ role: string }>("select role from person where id = $1", [
    personId,
  ]);
  const role = people[0]?.role;
  if (role !== undefined && role !== "customer") return null;
  const areas = await tx.query<{ code: string }>(
    `select s.code from section s join brain b on b.kind = s.brain_kind
      where b.id = $1 and not s.us_only
        and exists (select from member m where m.brain_id = b.id and m.person_id = $2 and m.removed_at is null)
      order by s.pos, s.code`,
    [brainId, personId],
  );
  return areas.map((a) => a.code);
}

/**
 * C2.4: what a question is answered from, by who asks it. One of us: askedAsOf. A customer: every level, only their
 * areas (customerAreas), as the face shows them their Brain (auth/face.ts).
 */
export async function askerViewOf(
  tx: Tx,
  brainId: string,
  personId: string,
): Promise<{ level: number; sections: string[] }> {
  const theirs = await customerAreas(tx, brainId, personId);
  return theirs === null ? askedAsOf(tx, brainId) : { level: 4, sections: theirs };
}

/**
 * C2.4: whether the question of this task was asked by a customer, and then the areas they may see. Null: one of us
 * asked, or no one did (the exam, the measure). The Answerer's tools read it from the answer row, never from the
 * task's input, and fence every read with it (work/run.ts).
 */
export async function customerAskerOf(
  tx: Tx,
  brainId: string,
  taskId: string,
): Promise<{ sections: string[] } | null> {
  const rows = await tx.query<{ asked_by: string | null }>(
    "select asked_by::text from answer where brain_id = $1 and task_id = $2 limit 1",
    [brainId, taskId],
  );
  const by = rows[0]?.asked_by ?? null;
  if (by === null) return null;
  const sections = await customerAreas(tx, brainId, by);
  return sections === null ? null : { sections };
}

/**
 * Contract line F5.7: whether the question of this task came through a share link (answer.link_id, which only
 * share_ask() writes, 0083), and then the link and the sections it shows (not ours only, floor 2 or lower). Null: no
 * link. Read from the answer row, never from the task's input; the Answerer's tools fence every read with it.
 */
export async function guestAskerOf(
  tx: Tx,
  brainId: string,
  taskId: string,
): Promise<{ link: string; sections: string[] } | null> {
  const rows = await tx.query<{ link: string | null; sections: string[] }>(
    `select a.link_id::text as link,
            array(select s.code from share_link l join brain b on b.id = l.brain_id
                    join section s on s.brain_kind = b.kind and s.code = any (l.sections)
                   where l.brain_id = a.brain_id and l.id = a.link_id and not s.us_only and s.sensitivity_floor <= 2
                   order by s.pos, s.code) as sections
       from answer a where a.brain_id = $1 and a.task_id = $2 limit 1`,
    [brainId, taskId],
  );
  const row = rows[0];
  if (!row || row.link === null) return null;
  return { link: row.link, sections: row.sections };
}

export type QueueTurnResult =
  | { kind: "queued"; task_id: string; answer_id: string; conversation_id: string; turn: number }
  /** The conversation is not in this Brain, or it is someone else's (B-S4: not shown, so not there). */
  | { kind: "not_found" }
  /** Task F5.10: a customer's question, weighed again under the Brain's Ask lock: its Ask reserve has no room. */
  | { kind: "no_room" };

/**
 * One turn: a new conversation (turn 1) or the next turn of the asker's own one, and the Answerer's task with its
 * answer row, all in one piece of work. The task and the row are written by queueAnswer exactly as for a
 * question with no conversation; then the row gets its conversation, turn and asked_as. So the task input is the
 * exam's ({answer_id, asked_by, asked_as}) on every turn: earlier turns are not sent yet (the engine line's).
 * Two asks at once in one conversation wait for each other on a lock held to the end of the piece of work, so
 * each gets its own turn number (call: a lock in place of the retry the lines note names).
 */
export async function queueTurn(
  tx: Tx,
  brainId: string,
  input: {
    question: string;
    personId: string;
    conversationId: string | null;
    budgetUsd: string;
    /**
     * Task F5.10 (0086): a customer's question gives the Brain's month. The piece of work first takes the Brain's Ask
     * lock (the lock of a prospect's question, share_ask) and weighs the Ask reserve again under it (ask_room), so the
     * check and the write are one transaction and two questions at once cannot pass the reserve together. Our own
     * questions give none: they have no reserve.
     */
    reserveMonth?: BrainMonth;
  },
): Promise<QueueTurnResult> {
  if (input.reserveMonth !== undefined) {
    const room = await tx.query<{ room: boolean }>(
      "select public.ask_room($1, $2, $3::date) as room",
      [input.reserveMonth.from, input.reserveMonth.to, input.reserveMonth.today],
    );
    if (room[0]?.room !== true) return { kind: "no_room" };
  }
  let conversationId = input.conversationId;
  let turn = 1;
  if (conversationId === null) {
    const made = await tx.query<{ id: string }>(
      "insert into conversation (brain_id, started_by) values ($1, $2) returning id::text",
      [brainId, input.personId],
    );
    conversationId = made[0]?.id ?? null;
    if (conversationId === null) throw new Error("the conversation was not written");
  } else {
    const found = await tx.query(
      "select 1 from conversation where brain_id = $1 and id = $2 and started_by = $3::uuid",
      [brainId, conversationId, input.personId],
    );
    if (found.length === 0) return { kind: "not_found" };
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [conversationId]);
    const last = await tx.query<{ turn: number | null }>(
      `select max(a.turn) as turn from answer a
        where a.brain_id = $1 and a.conversation_id = $2 and a.conversation_id is not null`,
      [brainId, conversationId],
    );
    turn = (last[0]?.turn ?? 0) + 1;
  }
  // C2.4: a customer's question is answered only from what they see (no H, no F); ours from the whole Brain.
  const askedAs = await askerViewOf(tx, brainId, input.personId);
  const queued = await queueAnswer(
    tx,
    brainId,
    { question: input.question, asked_by: input.personId, asked_as: askedAs },
    input.budgetUsd,
  );
  // queueAnswer names no Brain when it ends, so the row is changed with the Brain named again.
  const placed = await inBrain(tx, brainId, () =>
    tx.query(
      `update answer set conversation_id = $3, turn = $4, asked_as_level = $5, asked_as_sections = $6::text[]
        where brain_id = $1 and id = $2 and conversation_id is null returning id`,
      [brainId, queued.answer, conversationId, turn, askedAs.level, askedAs.sections],
    ),
  );
  if (placed.length !== 1) throw new Error("the turn was not written on its answer");
  return {
    kind: "queued",
    task_id: queued.task,
    answer_id: queued.answer,
    conversation_id: conversationId,
    turn,
  };
}

/** Conversations whose newest turn is a tapped question back: the round's to-do list. One Brain; one answer, or all. */
export async function tappedConversations(
  tx: Tx,
  brainId: string,
  answerId: string | null,
): Promise<string[]> {
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{ conversation_id: string }>(
      `select a.conversation_id::text from answer a
        where a.brain_id = $1 and ($2::uuid is null or a.id = $2)
          and a.conversation_id is not null and a.ask_back_pick is not null
          and not exists (select from answer b where b.brain_id = a.brain_id
                            and b.conversation_id = a.conversation_id and b.turn > a.turn)
        order by a.conversation_id limit 50`,
      [brainId, answerId],
    ),
  );
  return rows.map((r) => r.conversation_id);
}

export type AddedTurn =
  | { kind: "added"; task_id: string; answer_id: string; turn: number }
  | { kind: "none" };

/**
 * A tapped question back gets its next turn: the same question, the exam's task input, one piece of work.
 * It waits on the conversation's lock (the one queueTurn holds), then looks again: still the newest turn, still
 * tapped, or nothing is added. The turn's asked_as is turn N's own (what the asker could see then).
 */
export async function addTappedTurn(
  tx: Tx,
  brainId: string,
  conversationId: string,
  budgetUsd: string,
): Promise<AddedTurn> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [conversationId]);
  const heads = await inBrain(tx, brainId, () =>
    tx.query<{ started_by: string }>(
      "select started_by::text from conversation where brain_id = $1 and id = $2",
      [brainId, conversationId],
    ),
  );
  const starter = heads[0]?.started_by;
  if (starter === undefined) return { kind: "none" };
  const rows = await inBrain(tx, brainId, () =>
    tx.query<{
      id: string;
      question: string;
      turn: number;
      ask_back_pick: number | null;
      asked_as_level: number | null;
      asked_as_sections: string[] | null;
    }>(
      `select a.id::text, a.question, a.turn, a.ask_back_pick, a.asked_as_level, a.asked_as_sections
         from answer a
        where a.brain_id = $1 and a.conversation_id = $2
        order by a.turn desc limit 1 for update`,
      [brainId, conversationId],
    ),
  );
  const last = rows[0];
  if (!last || last.ask_back_pick === null) return { kind: "none" };
  const asked =
    last.asked_as_level !== null && last.asked_as_sections !== null
      ? { level: last.asked_as_level, sections: last.asked_as_sections }
      : await askedAsOf(tx, brainId);
  const queued = await queueAnswer(
    tx,
    brainId,
    { question: last.question, asked_by: starter, asked_as: asked },
    budgetUsd,
  );
  const turn = last.turn + 1;
  const placed = await inBrain(tx, brainId, () =>
    tx.query(
      `update answer set conversation_id = $3, turn = $4, asked_as_level = $5, asked_as_sections = $6::text[]
        where brain_id = $1 and id = $2 and conversation_id is null returning id`,
      [brainId, queued.answer, conversationId, turn, asked.level, asked.sections],
    ),
  );
  if (placed.length !== 1) throw new Error("the turn was not written on its answer");
  return { kind: "added", task_id: queued.task, answer_id: queued.answer, turn };
}

type AnswerRow = {
  id: string;
  task_id: string;
  conversation_id: string;
  turn: number;
  question: string;
  asked_by: string | null;
  asked_by_name: string | null;
  asked_at: Date;
  task_state: string;
  known: {
    n?: number;
    sentence?: string;
    facts?: string[];
    passages?: { id: string; quote: string }[];
  }[];
  thinking: string | null;
  unchecked: unknown[];
  found: boolean;
  ms_total: number | null;
  oldest_fact: string | null;
  level: number;
  searched: number | null;
  from_kept: boolean;
  seen: number;
  used: number;
  cost_usd: string;
  changed_at: Date | null;
};

/** A line of the unchecked list: the engine line writes {sentence, why}; a plain string is taken as it is. */
const uncheckedText = (u: unknown): string =>
  typeof u === "string"
    ? u
    : u !== null &&
        typeof u === "object" &&
        typeof (u as { sentence?: unknown }).sentence === "string"
      ? (u as { sentence: string }).sentence
      : "";

export type AnswerReadResult =
  | { kind: "ok"; answer: AnswerReply["answer"] }
  | { kind: "not_found" };

/**
 * One turn's answer, whole, with its sources under it: each passage a Known sentence quotes, numbered [1] to [n]
 * in the order the sentences first quote them, with its record. Only a turn; only of a conversation the viewer
 * started (B-S4): anyone else's is not_found.
 */
export async function answerOf(
  tx: Tx,
  brainId: string,
  viewer: Viewer,
  answerId: string,
): Promise<AnswerReadResult> {
  const rows = await tx.query<AnswerRow>(
    `select a.id::text, a.task_id::text, a.conversation_id::text, a.turn, a.question,
            a.asked_by::text as asked_by, p.name as asked_by_name, a.created_at as asked_at,
            t.state as task_state, a.known, a.thinking, a.unchecked, a.found, a.ms_total,
            a.oldest_fact::text, a.sensitivity::int as level, a.searched, a.from_kept,
            (select count(*)::int from answer_fact f
              where f.brain_id = a.brain_id and f.answer_id = a.id and f.use = 'seen') as seen,
            (select count(distinct f.claim_id)::int from answer_fact f
              where f.brain_id = a.brain_id and f.answer_id = a.id and f.use = 'used') as used,
            (select coalesce(sum(s.cost_usd), 0)::text from run_step s where s.task_id = a.task_id) as cost_usd,
            (select max(c.retired_at) from answer_fact f
               join claim c on c.brain_id = f.brain_id and c.id = f.claim_id
              where f.brain_id = a.brain_id and f.answer_id = a.id and c.retired_at > a.created_at) as changed_at
       from answer a join task t on t.id = a.task_id
       left join person p on p.id = a.asked_by
      where a.brain_id = $1 and a.id = $2 and a.conversation_id is not null and ${OWN_TURN(3)}`,
    [brainId, answerId, viewer.id],
  );
  const row = rows[0];
  if (!row) return { kind: "not_found" };
  const order: string[] = [];
  for (const k of row.known) {
    for (const p of k.passages ?? []) if (!order.includes(p.id)) order.push(p.id);
  }
  const passages =
    order.length === 0
      ? []
      : await tx.query<{
          id: string;
          record_id: string;
          title: string;
          kind: RecordKind;
          page: number | null;
          page_last: number | null;
          date: string | null;
          date_basis: "stated" | "file" | null;
        }>(
          // F7.1: the page from the passage, the date the paper states, else the file's own day in Istanbul.
          `select p.id::text, r.id::text as record_id, r.title, r.kind, p.page,
                  case when p.page_last > p.page then p.page_last end as page_last,
                  coalesce(r.doc_date, (r.file_date at time zone 'Europe/Istanbul')::date)::text as date,
                  case when r.doc_date is not null then 'stated'
                       when r.file_date is not null then 'file' end as date_basis
             from passage p
             join record r on r.brain_id = p.brain_id and r.id = p.record_id
            where p.brain_id = $1 and p.id = any($2::uuid[])`,
          [brainId, order],
        );
  const byId = new Map(passages.map((p) => [p.id, p]));
  const quoteOf = (id: string) =>
    row.known.flatMap((k) => k.passages ?? []).find((p) => p.id === id)?.quote ?? null;
  const sources = order.flatMap((id) => {
    const p = byId.get(id);
    return p
      ? [
          {
            record_id: p.record_id,
            passage_id: id,
            title: p.title,
            kind: p.kind,
            quote: quoteOf(id),
            page: p.page,
            page_last: p.page_last,
            date: p.date,
            date_basis: p.date_basis,
          },
        ]
      : [];
  });
  const numbered = sources.map((s, i) => ({ n: i + 1, ...s }));
  const numberOf = new Map(numbered.map((s) => [s.passage_id, s.n]));
  const marks = await tx.query<MarkRow>(
    `select ${MARK_COLUMNS} from mark m join person p on p.id = m.by_person
      where m.brain_id = $1 and m.answer_id = $2 and ${STANDS} order by m.at, m.id`,
    [brainId, answerId],
  );
  const keep = marks.find((m) => m.kind === "keep");
  return {
    kind: "ok",
    answer: {
      id: row.id,
      task_id: row.task_id,
      conversation_id: row.conversation_id,
      turn: row.turn,
      question: row.question,
      asked_by: row.asked_by === null ? null : { id: row.asked_by, name: row.asked_by_name ?? "" },
      asked_at: row.asked_at.toISOString(),
      state: answerState(row.task_state),
      known: row.known.map((k, i) => ({
        n: k.n ?? i,
        sentence: k.sentence ?? "",
        facts: k.facts ?? [],
        sources: [...new Set((k.passages ?? []).flatMap((p) => numberOf.get(p.id) ?? []))],
      })),
      thinking: (row.thinking ?? "")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length > 0),
      unchecked: row.unchecked.map(uncheckedText).filter((l) => l.length > 0),
      found: row.found,
      sources: numbered,
      ms_total: row.ms_total,
      oldest_fact: row.oldest_fact,
      level: row.level,
      seen: row.seen,
      used: row.used,
      searched: row.searched,
      cost_usd: Number(row.cost_usd),
      from_kept: row.from_kept,
      kept: keep ? markView(keep) : null,
      changed_at: row.changed_at?.toISOString() ?? null,
      flags: marks.filter((m) => m.kind === "flag").map(markView),
      ask_back: await askBackView(tx, brainId, answerId),
    },
  };
}

/** The most steps one read sends. */
export const STEPS_LIMIT = 200;

/**
 * The steps of an Ask's task after number "after", oldest first. Only the task of a turn in this Brain, of a
 * conversation the viewer started (C2.4 for a customer; B-S4 for everyone): any other task answers null, as if it
 * were not there.
 */
export async function askSteps(
  tx: Tx,
  brainId: string,
  taskId: string,
  after: number,
  viewer: Viewer,
): Promise<{ state: TaskState; steps: AskStep[] } | null> {
  const tasks = await tx.query<{ state: TaskState }>(
    `select t.state from task t
      where t.id = $2 and t.brain_id = $1
        and exists (select from answer a where a.brain_id = $1 and a.task_id = t.id
                      and a.conversation_id is not null and ${OWN_TURN(3)})`,
    [brainId, taskId, viewer.id],
  );
  const task = tasks[0];
  if (!task) return null;
  const steps = await tx.query<{
    n: number;
    verb: string;
    target: string | null;
    state: AskStep["state"];
    model: string | null;
    ms: number | null;
    cost_usd: string;
    error: string | null;
    at: Date;
  }>(
    `select n, verb, target, state, model, ms, cost_usd::text, error, at from run_step
      where task_id = $1 and n > $2 order by n limit $3`,
    [taskId, after, STEPS_LIMIT],
  );
  return {
    state: task.state,
    steps: steps.map((s) => ({ ...s, cost_usd: Number(s.cost_usd), at: s.at.toISOString() })),
  };
}

export type StarterPick = {
  from: StarterFrom;
  ref: { kind: "thing" | "record" | "claim"; id: string };
  /** The name, title or short line the starter's text is made from (src/starters.ts). */
  name: string;
};

/**
 * What the starters are made from, by code, no model (api.md, GET starters): the thing turns used most, the newest
 * source, a fact in a live clash, the newest hole, and the thing with the most checked facts. "empty": the Brain
 * has no source yet. Live facts only; every pick is one the "us" view may see (level 4, every area).
 *
 * C2.4: for a customer ("theirs": the areas they see) every pick is theirs: a thing, a fact or a hole of their areas
 * only, and a source of their own files only (not one we made, OUR_ORIGINS, and none that feeds a fact of an area they
 * do not see). The order puts their own files first: the newest file, then the topics with the most checked facts.
 */
export async function starterPicks(
  tx: Tx,
  brainId: string,
  theirs: { sections: string[] } | null = null,
): Promise<{ picks: StarterPick[]; empty: boolean }> {
  // A customer's Brain is empty for them while it holds no file of theirs (ours do not count: OUR_ORIGINS).
  const any = await tx.query(
    "select 1 from record where brain_id = $1 and origin <> all($2::text[]) limit 1",
    [brainId, theirs === null ? [] : [...OUR_ORIGINS]],
  );
  if (any.length === 0) return { picks: [], empty: true };
  const picks: StarterPick[] = [];
  // $2: their areas, or null for ours. $3: the origins of the sources we made (none for ours).
  const areas = theirs === null ? null : theirs.sections;
  const made = theirs === null ? [] : [...OUR_ORIGINS];
  const one = async (from: StarterFrom, kind: StarterPick["ref"]["kind"], sql: string) => {
    // Each statement names $1 and $2; only the source's names $3.
    const values = sql.includes("$3") ? [brainId, areas, made] : [brainId, areas];
    const rows = await tx.query<{ id: string; name: string }>(sql, values);
    const r = rows[0];
    if (r && r.name.trim().length > 0) picks.push({ from, ref: { kind, id: r.id }, name: r.name });
  };
  const inAreas = (column: string) => `($2::text[] is null or ${column} = any($2::text[]))`;
  const mostUsed = () =>
    one(
      "most_used",
      "thing",
      `select t.id::text, t.name from answer_fact f
         join answer a on a.brain_id = f.brain_id and a.id = f.answer_id and a.conversation_id is not null
         join claim c on c.brain_id = f.brain_id and c.id = f.claim_id
         join thing t on t.brain_id = c.brain_id and t.id = c.about_id
        where f.brain_id = $1 and f.use = 'used' and c.state = 'live' and t.merged_into is null
          and ${inAreas("c.section_code")} and ${inAreas("t.section_code")}
        group by t.id, t.name order by count(*) desc, t.name limit 1`,
    );
  const newestSource = () =>
    one(
      "newest_source",
      "record",
      `select id::text, title as name from record
        where brain_id = $1 and state in ('parsed', 'sorted', 'read') and origin <> 'lookup' and removed_at is null
          and origin <> all($3::text[])
          and ($2::text[] is null or not exists (
                select from claim c where c.brain_id = record.brain_id and c.record_id = record.id
                   and not (c.section_code = any($2::text[]))))
          and not exists (select 1 from change_set s where s.brain_id = record.brain_id and s.instruction_record_id = record.id)
        order by fetched_at desc, id limit 1`,
    );
  const clash = () =>
    one(
      "clash",
      "claim",
      `select a.id::text, a.short as name from claim_tie t
         join claim a on a.brain_id = t.brain_id and a.id = t.from_id
         join claim b on b.brain_id = t.brain_id and b.id = t.to_id
        where t.brain_id = $1 and t.tie = 'clashes' and a.state = 'live' and b.state = 'live'
          and ${inAreas("a.section_code")} and ${inAreas("b.section_code")}
        order by a.created_at desc, a.id limit 1`,
    );
  const newestGap = () =>
    one(
      "newest_gap",
      "claim",
      // B-S6: a gap an Ask left is named by its area only, never by the question (data/gap-words.ts).
      `select c.id::text, (case when ${askGap("c")} then ${areaName("c")} else c.short end) as name from claim c
        where c.brain_id = $1 and c.kind = 'gap' and c.state = 'live' and ${inAreas("c.section_code")}
        order by c.created_at desc, c.id limit 1`,
    );
  const mostChecked = () =>
    one(
      "most_checked",
      "thing",
      `select t.id::text, t.name from claim c join thing t on t.brain_id = c.brain_id and t.id = c.about_id
        where c.brain_id = $1 and c.state = 'live' and c.trust in ('checked', 'confirmed')
          and t.merged_into is null and ${inAreas("c.section_code")} and ${inAreas("t.section_code")}
        group by t.id, t.name order by count(*) desc, t.name limit 1`,
    );
  const order =
    theirs === null
      ? [mostUsed, newestSource, clash, newestGap, mostChecked]
      : // Not "most used" (it counts our questions too) and not "clash" (a clash is our mark): C2.4 review.
        [newestSource, mostChecked, newestGap];
  for (const pick of order) await pick();
  return { picks, empty: false };
}
