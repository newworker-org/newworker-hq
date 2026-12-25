// What a customer does in the hub (docs/contracts/api.md, "The customer's hub"). The rules live in the database: who may
// answer, that an answer stands once, that a meeting is over. This file writes, and turns a refusal of the database into
// the contract's word. It names no customer and no writer: both are the session's.

import {
  type HUB_ACTS,
  HUB_FILES_AN_HOUR,
  HUB_LINES_AN_HOUR,
  HUB_POINTS_AN_HOUR,
  HUB_REQUESTS_AN_HOUR,
  type HubAct,
  type HubRefusal,
} from "@hq/contracts";
import type { Platform } from "../../platform/types.js";
import { sha256 } from "../../sha256.js";
import type { Tx } from "../tx.js";
import { newCalendar } from "./calendar.js";
import { HubRefused } from "./refused.js";

export { HubRefused };

const no = (word: HubRefusal): never => {
  throw new HubRefused(word);
};

type Body<A extends HubAct> = ReturnType<(typeof HUB_ACTS)[A]["body"]["parse"]>;
type Done<A extends HubAct> = ReturnType<(typeof HUB_ACTS)[A]["answer"]["parse"]>;
/** `secrets` makes the one thing an act cannot: a long secret (the calendar address). */
type Acts = {
  [A in HubAct]: (tx: Tx, body: Body<A>, secrets: Platform["crypto"]) => Promise<Done<A>>;
};

/** Rows the database's own rules refuse, by the name of the rule. */
const RULES: Record<string, HubRefusal> = {
  hub_stage_date_once: "already_answered",
  hub_approval_once: "already_answered",
  hub_task_once: "already_done",
  hub_meeting_over: "meeting_over",
  hub_request_people_known: "not_found",
  hub_request_page: "bad_request",
};
/** What a text can hold that no column takes: a day that does not exist, a number too large, a zero byte. */
const NOT_A_VALUE = new Set(["22003", "22007", "22008", "22021", "22P05"]);

/** The contract's word for what the database said, or null: then it is a fault of ours and stays one. */
export function refusalOf(cause: unknown): HubRefusal | null {
  if (cause instanceof HubRefused) return cause.word;
  const { code = "", constraint = "" } = (cause ?? {}) as { code?: string; constraint?: string };
  return RULES[constraint] ?? (NOT_A_VALUE.has(code) ? "bad_request" : null);
}

/** An answer to a question about a stage: one update, which the database takes from the stage's approver only, once. */
async function answered(tx: Tx, sql: string, values: unknown[]): Promise<{ ok: true }> {
  try {
    const rows = await tx.query(sql, values);
    return rows.length === 0 ? no("not_found") : { ok: true };
  } catch (cause) {
    // Here, and only here, a missing right is the reader's own: the question is another person's to answer.
    if ((cause as { code?: string } | null)?.code === "42501") no("not_yours");
    throw cause;
  }
}

type Seen = "customer_product" | "hub_file" | "hub_meeting" | "hub_request" | "hub_stage";
/** The thing is there for this customer. Asked before the row is written, so that a foreign id says "not_found". */
async function mustSee(tx: Tx, table: Seen, id: string | undefined) {
  if (id === undefined) return;
  const sql = {
    customer_product: "select 1 from customer_product where id = $1",
    hub_file: "select 1 from hub_file where id = $1 and shown",
    hub_meeting: "select 1 from hub_meeting where id = $1",
    hub_request: "select 1 from hub_request where id = $1",
    hub_stage: "select 1 from hub_stage where id = $1",
  }[table];
  if ((await tx.query(sql, [id])).length === 0) no("not_found");
}

/** Programs, scripts and disk images: nobody of ours should be able to start one by opening a customer's file. */
const PROGRAMS =
  /\.(apk|app|bat|cmd|com|cpl|dll|dmg|exe|hta|img|iso|jar|js|jse|lnk|msi|msix|nrg|pif|pkg|ps1|reg|scr|sh|sparseimage|toast|udf|vbe|vbs|vdi|vhd|vhdx|vmdk|wim|wsf)$/i;
/** Windows drops dots and spaces at the end of a name, and nobody sees the rest: "a.exe." would be a program again. */
const TAIL = /[\s.\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]+$/u;
const TYPE = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/;

/** Says what file is coming. The row lives for an hour, for this sign-in, and becomes the file when the bytes are there. */
async function announce(tx: Tx, b: Body<"add_file">): Promise<{ ok: true; id: string }> {
  // "text/plain; charset=utf-8" is a text: what follows the type says how to read it, not what it is.
  const type = (b.type.split(";", 1)[0] ?? "").trim().toLowerCase();
  const name = b.name.replace(TAIL, "");
  if (name === "") no("bad_request");
  if (!TYPE.test(type) || PROGRAMS.test(name)) no("type_not_taken");
  const at = (kind: "stage" | "meeting" | "request") => (b.to?.kind === kind ? b.to.id : undefined);
  await mustSee(tx, "hub_stage", at("stage"));
  await mustSee(tx, "hub_meeting", at("meeting"));
  await mustSee(tx, "hub_request", at("request"));
  await oneByOne(tx, "hub_upload");
  await notTooMany(tx, "select hub_files_lately() as n", HUB_FILES_AN_HOUR);
  const [row] = await tx.query<{ id: string }>(
    `insert into hub_upload (customer_id, name, type, bytes, sha256, stage_id, meeting_id, request_id)
     values (hub_customer(), $1, $2, $3, $4, $5, $6, $7) returning id`,
    [
      ...[name, type, b.bytes, b.sha256],
      ...[at("stage") ?? null, at("meeting") ?? null, at("request") ?? null],
    ],
  );
  if (!row) throw new Error("the file was not announced");
  return { ok: true, id: row.id };
}

/** Two sendings of one person wait for each other, so the second one sees the first. */
const oneByOne = (tx: Tx, what: "hub_request" | "hub_request_line" | "hub_point" | "hub_upload") =>
  tx.query("select pg_advisory_xact_lock(hashtextextended($1 || ':' || hub_person(), 0))", [what]);

async function notTooMany(tx: Tx, count: string, most: number) {
  const [sent] = await tx.query<{ n: string }>(count);
  if (Number(sent?.n) >= most) no("too_many");
}

type NewRequest = {
  kind: string;
  title: string;
  text?: string;
  product_id?: string;
  page?: string;
  times?: string[];
  people?: string[];
  after?: string;
  instead_of?: string;
  files?: string[];
};

/**
 * Writes a request and answers its number. The same person sending the same words again within five minutes pressed twice
 * or lost the answer on the way: they get the number of the first one, and no second request is written.
 */
async function request(tx: Tx, r: NewRequest): Promise<{ ok: true; no: number }> {
  await mustSee(tx, "customer_product", r.product_id);
  await mustSee(tx, "hub_meeting", r.after);
  await mustSee(tx, "hub_meeting", r.instead_of);
  const list = (items: string[] | undefined) => (items?.length ? items : null);
  const files = [...new Set(r.files ?? [])];
  const values = [
    r.kind,
    r.title,
    r.text ?? null,
    r.product_id ?? null,
    r.page ?? null,
    list(r.times),
    list(r.people),
    r.after ?? null,
    r.instead_of ?? null,
  ];
  await oneByOne(tx, "hub_request");
  const before = await tx.query<{ no: number }>(
    `select r.no from hub_request r
      where r.from_person = hub_person() and r.at > now() - interval '5 minutes'
        and (r.kind, r.title, r.text, r.product_id, r.page, r.times, r.people, r.after_meeting, r.instead_of)
            is not distinct from ($1::text, $2::text, $3::text, $4::uuid, $5::text, $6::timestamptz[], $7::uuid[], $8::uuid, $9::uuid)
        and array(select f.id from hub_file f where f.request_id = r.id order by f.id)
            = array(select x from unnest($10::uuid[]) x order by x)
      order by r.no desc limit 1`,
    [...values, files],
  );
  if (before[0]) return { ok: true, no: before[0].no };
  // One that we typed for them after a call is not theirs to count.
  await notTooMany(
    tx,
    "select count(*) as n from hub_request r where r.who = 'theirs:' || hub_person() and r.at > now() - interval '1 hour'",
    HUB_REQUESTS_AN_HOUR,
  );
  const [made] = await tx.query<{ id: string; no: number }>(
    `insert into hub_request (customer_id, kind, title, text, product_id, page, times, people, after_meeting, instead_of)
     values (hub_customer(), $1, $2, $3, $4, $5, $6, $7, $8, $9) returning id, no`,
    values,
  );
  if (!made) throw new Error("the request was not written");
  if (files.length > 0) {
    // Only files this person sent, which lie nowhere else yet.
    const put = await tx.query(
      `update hub_file set request_id = $1
        where id = any($2::uuid[]) and num_nonnulls(stage_id, meeting_id, request_id) = 0 returning id`,
      [made.id, files],
    );
    if (put.length !== files.length) no("not_found");
  }
  return { ok: true, no: made.no };
}

/**
 * A point for the agenda of a planned meeting. The same person sending the same words again within five minutes pressed
 * twice: no second point is written.
 */
async function point(tx: Tx, b: Body<"add_point">): Promise<{ ok: true }> {
  await mustSee(tx, "hub_meeting", b.meeting_id);
  await mustSee(tx, "hub_file", b.file_id);
  await oneByOne(tx, "hub_point");
  const values = [b.meeting_id, b.text, b.file_id ?? null];
  const before = await tx.query(
    `select 1 from hub_meeting_point q
      where q.meeting_id = $1 and q.text = $2 and q.file_id is not distinct from $3::uuid
        and q.who = 'theirs:' || hub_person() and q.at > now() - interval '5 minutes'`,
    values,
  );
  if (before.length === 0) {
    await notTooMany(
      tx,
      "select count(*) as n from hub_meeting_point q where q.who = 'theirs:' || hub_person() and q.at > now() - interval '1 hour'",
      HUB_POINTS_AN_HOUR,
    );
    // The database refuses a meeting that is over (hub_meeting_over).
    await tx.query(
      "insert into hub_meeting_point (customer_id, meeting_id, text, file_id) values (hub_customer(), $1, $2, $3)",
      values,
    );
  }
  return { ok: true };
}

/**
 * A line under a request, by anybody of the customer. The database takes a waiting or finished request up again with it.
 * The same words again within five minutes were a second press, unless one of ours wrote in between.
 */
async function writeLine(tx: Tx, b: Body<"write_line">): Promise<{ ok: true }> {
  await mustSee(tx, "hub_request", b.request_id);
  await mustSee(tx, "hub_file", b.file_id);
  await oneByOne(tx, "hub_request_line");
  const values = [b.request_id, b.text, b.file_id ?? null];
  const before = await tx.query(
    `select 1 from hub_request_line l
      where l.request_id = $1 and l.text = $2 and l.file_id is not distinct from $3::uuid
        and l.who = 'theirs:' || hub_person() and l.at > now() - interval '5 minutes'
        and not exists (select from hub_request_line o where o.request_id = $1 and o.at > l.at and o.who not like 'theirs:%')`,
    values,
  );
  if (before.length === 0) {
    await notTooMany(
      tx,
      "select count(*) as n from hub_request_line l where l.who = 'theirs:' || hub_person() and l.at > now() - interval '1 hour'",
      HUB_LINES_AN_HOUR,
    );
    await tx.query(
      "insert into hub_request_line (customer_id, request_id, text, file_id) values (hub_customer(), $1, $2, $3)",
      values,
    );
  }
  return { ok: true };
}

/** The acts this server takes. */
export const acts: Acts = {
  answer_date: (tx, b) =>
    answered(tx, "update hub_stage_date set state = $2, note = $3 where id = $1 returning id", [
      b.date_id,
      b.answer,
      b.note ?? null,
    ]),

  answer_approval: (tx, b) =>
    answered(tx, "update hub_approval set answer = $2, note = $3 where id = $1 returning id", [
      b.approval_id,
      b.answer,
      b.note ?? null,
    ]),

  add_point: point,

  add_file: announce,

  tick_task: async (tx, b) => {
    // The row rules let a person tick their own tasks only, and the database keeps the moment of the first tick.
    const done = await tx.query("update hub_task set done_at = now() where id = $1 returning id", [
      b.task_id,
    ]);
    if (done.length > 0) return { ok: true };
    const seen = await tx.query("select 1 from hub_task where id = $1", [b.task_id]);
    return no(seen.length > 0 ? "not_yours" : "not_found");
  },

  put_letter_away: async (tx) => {
    const away = () =>
      tx.query(
        "update hub_visit set letter_away_at = now() where their_person = hub_person() returning id",
      );
    // The first visit makes the row. Who puts the letter away without one makes it here.
    if ((await away()).length === 0) {
      await tx.query("select hub_seen()");
      await away();
    }
    return { ok: true };
  },

  send_request: (tx, b) => request(tx, b),
  write_line: writeLine,
  ask_meeting: (tx, b) => request(tx, { ...b, kind: "ask" }),
  new_calendar: async (tx, _body, secrets) => {
    const token = secrets.randomToken();
    await newCalendar(tx, await sha256(token));
    return { ok: true, path: `/api/c/calendar/${token}.ics` };
  },
};
export type HubActHere = keyof typeof acts;
export const isAct = (name: string): name is HubActHere => Object.hasOwn(acts, name);
