// The two erases of a customer's data (docs/contracts/customer-files.md, "The two erases"): a person out of one case, and a
// customer with everything it has. They sign in as the owner of the tables and step into hq_maint, the erase right of
// migration 0093, which no service holds: it may empty the few columns that hold words, and delete. Nothing else can
// change a claim.
//
// They print numbers, keys and counts, never a name.

import { parseArgs } from "node:util";
import type pg from "pg";
import {
  blankAddress,
  blankName,
  contactsIn,
  hasName,
  leftOut,
  namesIn,
  partOf,
} from "../../services/access/src/customer/person-name.js";
import { withClient } from "./db.js";

const USAGE = `usage:
  pnpm case:erase-person <case> <label> [--name <name>]... --by ours:<id>
  pnpm customer:erase <customer id> [--short <its short name>] --by ours:<id>
<label> is the one the person's claims carry, such as p1. A name has three letters or more`;

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Not done, and nothing changed. */
class Refused extends Error {}

/** One piece of work of one of us, or nothing of it. */
function erasing<T>(url: string, who: string, run: (c: pg.Client) => Promise<T>): Promise<T> {
  return withClient(url, async (client) => {
    await client.query("begin");
    try {
      await client.query(
        "select set_config('hq.all_brains', 'on', true), set_config('hq.customer_who', $1, true)",
        [who],
      );
      const ours = await client.query(
        "select from person where id = split_part($1, ':', 2)::uuid and role <> 'customer'",
        [who],
      );
      if (ours.rowCount !== 1) throw new Refused("--by names nobody of ours");
      const done = await run(client);
      await client.query("commit");
      return done;
    } catch (cause) {
      await client.query("rollback");
      throw cause;
    }
  });
}

// ---------- a person ----------
type Words = Record<string, unknown>;
type Row = Words & { id: string; sub: string; no: number | null };

/**
 * Where a person's name may stand in a case without a label. "read" gives each row with its words, "write" puts them back:
 * $1 the row, $2 the answer's own key (empty elsewhere), then the columns in their order.
 */
const PLACES = [
  {
    object: "claim",
    columns: [
      "text",
      "value",
      "quote",
      "basis",
      "source_title",
      "source_address",
      "looked_at",
      "searched",
    ],
    read: `select id::text, '' as sub, no, text, value, quote, basis, source_title, source_address, looked_at, searched
             from case_claim where case_id = $1 and erased_at is null order by no`,
    write: `update case_claim set text = $3, value = $4, quote = $5, basis = $6, source_title = $7, source_address = $8, looked_at = $9, searched = $10
             where id = $1 and $2 = ''`,
  },
  {
    object: "check",
    columns: ["saw"],
    read: "select id::text, '' as sub, null::int as no, saw from case_claim_check where case_id = $1",
    write: "update case_claim_check set saw = $3 where id = $1 and $2 = ''",
  },
  {
    object: "answer",
    columns: ["why"],
    read: "select id::text, '' as sub, null::int as no, why from case_answer where case_id = $1",
    write: "update case_answer set why = $3 where id = $1 and $2 = ''",
  },
  {
    object: "score",
    columns: ["why"],
    read: "select score_id::text as id, kind || '/' || key as sub, null::int as no, why from case_score_answer where case_id = $1",
    write: "update case_score_answer set why = $3 where score_id = $1 and kind || '/' || key = $2",
  },
  {
    object: "state",
    columns: ["next_step", "reason"],
    read: "select id::text, '' as sub, null::int as no, next_step, reason from case_state where case_id = $1",
    write: "update case_state set next_step = $3, reason = $4 where id = $1 and $2 = ''",
  },
  {
    object: "page",
    columns: ["address", "final_address", "title"],
    read: "select id::text, '' as sub, null::int as no, address, final_address, title from case_page where case_id = $1",
    write:
      "update case_page set address = $3, final_address = $4, title = $5 where id = $1 and $2 = ''",
  },
  {
    object: "gate",
    columns: ["ask", "facts", "reason"],
    read: "select id::text, '' as sub, null::int as no, ask, facts::text as facts, reason from work_gate where case_id = $1",
    write:
      "update work_gate set ask = $3, facts = $4::jsonb, reason = $5 where id = $1 and $2 = ''",
  },
  {
    object: "place",
    columns: ["reason"],
    read: "select id::text, '' as sub, null::int as no, reason from case_place where case_id = $1 and reason is not null",
    write: "update case_place set reason = $3 where id = $1 and $2 = ''",
  },
  {
    object: "idea",
    columns: ["text", "because", "why", "could_break"],
    read: "select id::text, '' as sub, null::int as no, text, because, why, could_break from case_idea where case_id = $1",
    write:
      "update case_idea set text = $3, because = $4, why = $5, could_break = $6 where id = $1 and $2 = ''",
  },
  // What the teams believe about this company, and about none: that belongs to no other case either.
  {
    object: "memory",
    columns: ["text", "why"],
    read: `select m.id::text, '' as sub, null::int as no, m.text, m.why from work_memory m join customer_case c on c.customer_id = m.customer_id
            where c.id = $1 and coalesce(m.case_id, c.id) = c.id and m.erased_at is null`,
    write: "update work_memory set text = $3, why = $4 where id = $1 and $2 = ''",
  },
  {
    object: "memory",
    columns: ["text", "why"],
    read: `select h.id::text, '' as sub, null::int as no, h.text, h.why
             from work_memory_change h join work_memory m on m.id = h.memory_id join customer_case c on c.customer_id = m.customer_id
            where c.id = $1 and coalesce(m.case_id, c.id) = c.id and h.erased_at is null`,
    write: "update work_memory_change set text = $3, why = $4 where id = $1 and $2 = ''",
  },
] as const;

type Looked = { address: string; opened: string }[];
/** One column without the names. An address loses its path, a text only the name. */
function without(column: string, value: unknown, names: readonly string[]): unknown {
  if (value === null) return null;
  const every = (blank: (text: string, name: string) => string, text: string) =>
    names.reduce(blank, text);
  if (/address$/.test(column)) return every(blankAddress, String(value));
  if (column === "looked_at")
    return JSON.stringify(
      (value as Looked).map((l) => ({ ...l, address: every(blankAddress, l.address) })),
    );
  if (column === "searched")
    return JSON.stringify((value as string[]).map((words) => every(blankName, words)));
  return every(blankName, String(value));
}
const written = (value: unknown) =>
  typeof value === "object" && value !== null ? JSON.stringify(value) : value;

/** What the server's planner remembers of a column: samples of its values, until the table is looked at again. */
const forget = (url: string, tables: readonly string[]) =>
  withClient(url, (client) =>
    client.query(`analyze ${tables.map((t) => client.escapeIdentifier(t)).join(", ")}`),
  );

type Person = { caseId: string; label: string; names: string[]; who: string };

async function erasePerson(url: string, { caseId, label, names: typed, who }: Person) {
  const done = await erasing(url, who, async (client) => {
    const rows = async <T extends pg.QueryResultRow>(sql: string, values: unknown[]) =>
      (await client.query<T>(sql, values)).rows;
    const [c] = await rows<{ customer: string; no: number; name: string; own: string }>(
      `select customer_id::text as customer, no, name, concat_ws(' ', name, other_names::text, address, fields::text) as own
         from customer_case where id = $1 for no key update`,
      [caseId],
    );
    if (!c) throw new Refused("There is no such case");
    // Whoever writes for a run of this case holds the run's row while it does. So from here on nobody brings back words,
    // and what was being written stands there to be emptied.
    await rows("select 1 from case_run where case_id = $1 for update", [caseId]);
    // The names stand in the claims about this person themselves, and what they are reached by: an e-mail, an account or
    // a number.
    const about = await rows<{ text: string | null; value: string | null; asked: boolean }>(
      `select c.text, c.value, exists (
              select from jsonb_array_elements(v.file -> 'team' -> 'questions') q
               where q ->> 'key' = c.question and q ->> 'about' = 'person' and q ->> 'answer' = 'name') as asked
         from case_claim c join team_version v on v.id = c.version_id
        where c.case_id = $1 and c.about_person = $2 and c.erased_at is null`,
      [caseId, label],
    );
    const known = about.flatMap((a) => (a.value === null ? [] : namesIn(a.value, a.asked)));
    const people = [...new Set([...known, ...typed])];
    const reached = about.flatMap((a) => contactsIn(`${a.text ?? ""} ${a.value ?? ""}`));
    const names = [...new Set([...people, ...reached])];
    const versions = await rows<{ n: number; file: string }>(
      `select v.n, v.file::text as file from team_version v
        where v.product_id = (select product_id from customer_case where id = $1) order by v.n`,
      [caseId],
    );

    await client.query("set local role hq_maint");
    const line = (object: string, id: string, result: string | null = null) =>
      client.query(
        `insert into customer_log (customer_id, case_id, act, object, object_id, result) values ($1, $2, 'erased', $3, $4, $5)`,
        [c.customer, caseId, object, id, result],
      );
    await line("case", caseId, label);

    // By the label: every word of the claim, what the checker saw, and why an answer that rested on it was given.
    const emptied = await rows<{ id: string; no: number }>(
      `update case_claim set text = null, value = null, quote = null, basis = null, looked_at = null, searched = null,
              source_address = null, source_title = null, erased_at = clock_timestamp()
        where case_id = $1 and about_person = $2 and erased_at is null returning id::text, no`,
      [caseId, label],
    );
    if (emptied.length === 0 && typed.length === 0)
      throw new Refused(
        `Nobody in this case carries the label ${label} any more. To look for a name: --name <name>`,
      );
    const ids = emptied.map((e) => e.id);
    const saw = await rows<{ id: string }>(
      "update case_claim_check set saw = null where claim_id = any($1::uuid[]) and saw is not null returning id::text",
      [ids],
    );
    const why = await rows<{ id: string }>(
      `update case_score_answer a set why = null where a.why is not null and exists (
              select from case_score_claim s where s.score_id = a.score_id and s.kind = a.kind and s.key = a.key and s.claim_id = any($1::uuid[]))
       returning a.score_id::text as id`,
      [ids],
    );
    const said = await rows<{ id: string }>(
      `update case_answer set why = null
        where case_id = $2 and why is not null and claims && $1::uuid[] returning id::text`,
      [ids, caseId],
    );
    // The words of every page this case read go at once: nobody has looked who stands in them.
    const pages = await rows<{ id: string }>(
      "update case_page set text = null, beside = null where case_id = $1 and text is not null returning id::text",
      [caseId],
    );
    // So does all that was said in its runs. One that was open ends, and none of them goes on or takes a late answer.
    const talks = await rows<{ steps: number }>(
      `with gone as (
         update case_step set message = null
          where message is not null and run_id in (select id from case_run where case_id = $1) returning run_id),
       ended as (
         update case_run set has_words = false, lease_until = null,
                state = case when ended_at is null then 'stopped' else state end,
                reason = case when ended_at is null then 'words_gone' else reason end,
                detail = case when ended_at is null then null else detail end,
                ended_at = coalesce(ended_at, clock_timestamp())
          where case_id = $1 and has_words)
       select count(*)::int as steps from gone`,
      [caseId],
    );
    const changed = new Map<string, Set<string>>([
      ["page", new Set(pages.map((r) => r.id))],
      ["check", new Set(saw.map((r) => r.id))],
      ["answer", new Set(said.map((r) => r.id))],
      ["score", new Set(why.map((r) => r.id))],
    ]);

    // By the name: every other text of the case.
    const found = { claims: [] as number[], others: 0 };
    const parts = { claims: [] as number[], others: 0 };
    const words = { claims: [] as number[], others: 0 };
    const leftAlone = people.flatMap((n) => leftOut(n, c.name) ?? []);
    const left = { claims: [] as number[], others: 0 };
    for (const { object, columns, read, write } of PLACES)
      for (const row of await rows<Row>(read, [caseId])) {
        const before = columns.map((k) => written(row[k]));
        const after = columns.map((k) => without(k, row[k], names));
        const add = (to: typeof found) => {
          if (row.no === null) to.others += 1;
          else to.claims.push(row.no);
        };
        if (after.some((x, i) => x !== before[i])) {
          await client.query(write, [row.id, row.sub, ...after]);
          changed.set(object, (changed.get(object) ?? new Set()).add(row.id));
          add(found);
        }
        const text = after.filter((x) => x !== null).join("\n");
        const close = people.map((n) => partOf(text, n, c.name));
        if (close.includes("name")) add(parts);
        else if (close.includes("word")) add(words);
        if (leftAlone.some((l) => l.standsIn(text))) add(left);
      }
    for (const [object, all] of changed) for (const id of all) await line(object, id);

    // The same customer's other cases: each has labels of its own, so each is erased by itself.
    const others: number[] = [];
    const cases = await rows<{ id: string; no: number }>(
      "select id::text, no from customer_case where customer_id = $1 and id <> $2 order by no",
      [c.customer, caseId],
    );
    for (const other of cases) {
      let holds = false;
      for (const { columns, read } of PLACES)
        for (const row of await rows<Row>(read, [other.id]))
          holds ||= columns.some((k) => without(k, row[k], names) !== written(row[k]));
      const seen = await rows<{ words: string }>(
        "select concat_ws(' ', text, beside::text) as words from case_page where case_id = $1 and text is not null",
        [other.id],
      );
      holds ||= seen.some(({ words }) => names.some((n) => hasName(words, n)));
      if (holds) others.push(other.no);
    }

    return {
      ...{ no: c.no, label, emptied: emptied.map((e) => e.no).toSorted((a, b) => a - b) },
      ...{ looked: people.length > 0, found, parts, words, others, pages: pages.length },
      steps: talks[0]?.steps ?? 0,
      left: { ...left, own: leftAlone.some((l) => l.own), short: leftAlone.some((l) => l.short) },
      own: names.some((n) => hasName(c.own, n)),
      versions: versions.filter((v) => names.some((n) => hasName(v.file, n))).map((v) => v.n),
    };
  });
  await forget(url, [
    ...["case_claim", "case_claim_check", "case_answer", "case_score_answer", "case_state"],
    ...["case_page", "work_gate", "work_memory", "work_memory_change"],
    ...["case_place", "case_idea"],
  ]);
  return done;
}

/** "claims 1, 3 and of 2 other texts" */
function placesOf({ claims, others }: { claims: number[]; others: number }, joint: string): string {
  return [
    claims.length > 0 && `claim${claims.length === 1 ? "" : "s"} ${claims.join(", ")}`,
    others > 0 && `${others} other text${others === 1 ? "" : "s"}`,
  ]
    .filter(Boolean)
    .join(joint);
}

function saysPerson(p: Awaited<ReturnType<typeof erasePerson>>): string[] {
  const found = placesOf(p.found, " and of ");
  const [parts, words] = [placesOf(p.parts, " and in "), placesOf(p.words, " and in ")];
  const lines = [
    `case ${p.no}: what we hold about ${p.label} is erased`,
    `claims emptied: ${p.emptied.join(", ") || "none"}`,
  ];
  if (p.pages > 0)
    lines.push(
      `the words of ${p.pages} page${p.pages === 1 ? "" : "s"} it read are deleted. Their quotes stay in the claims`,
    );
  if (p.steps > 0)
    lines.push(
      `what was said in ${p.steps} step${p.steps === 1 ? "" : "s"} of its runs is deleted, so none of them can go on`,
    );
  if (!p.looked)
    lines.push(
      "No claim gives this person's name, so no other text was looked through. If you know it, run this again with --name",
    );
  else {
    if (found) lines.push(`the name was also taken out of ${found}`);
    if (!parts && !words && !p.own && !p.left.own && !p.left.short)
      lines.push("The name and its parts stand nowhere else in this case");
  }
  if (parts)
    lines.push(
      `a part of the name stands in ${parts}. Read ${p.parts.claims.length + p.parts.others === 1 ? "it" : "them"}, and run this again with --name for each word that has to go`,
    );
  if (words)
    lines.push(
      `a part of the name stands with a small letter, so perhaps as a plain word, in ${words}. If it is the person, run this again with --name`,
    );
  if (p.left.own || p.left.short) {
    const which = [
      p.left.own && "a word of the name that the brand's own name has too",
      p.left.short && "a word of the name with one or two letters",
    ].filter(Boolean);
    const left = placesOf(p.left, " and in ");
    lines.push(
      `NOT TAKEN OUT BY ITSELF: ${which.join(", and ")}. Beside the brand's whole name and the names of sites it stands ${left ? `in ${left}` : "nowhere"}${left ? ". Read them. Where it means the person, run this again with --name and the words that stand there, such as the title after the name" : ""}`,
    );
  }
  if (p.others.length > 0)
    lines.push(
      `STILL THERE: ${p.others.length} other case${p.others.length === 1 ? "" : "s"} of this customer hold${p.others.length === 1 ? "s" : ""} the name: ${p.others.join(", ")}. Each has labels of its own, so run this for each`,
    );
  if (p.own)
    lines.push(
      "STILL THERE: the case's own name, address or fields hold the name. This changes none",
    );
  if (p.versions.length > 0)
    lines.push(
      `STILL THERE: the team's version ${p.versions.join(", ")} holds the name, and a version is never changed`,
    );
  lines.push(
    "Now by hand: write the case and make its page again, and delete every older file of both",
    "Points that rested on an emptied claim go at the next score",
  );
  return lines;
}

// ---------- a customer ----------
/** Every table with a customer's rows, those that point to another before it. */
const TABLES = [
  // The workspace (0115, 0116).
  ...["case_idea", "case_place"],
  ...["work_memory_change", "work_memory", "work_gate", "work_setup", "team_draft", "company_logo"],
  ...["customer_log", "case_state", "case_score_claim", "case_score_answer", "case_score"],
  ...[
    "case_step",
    "case_run",
    "case_page",
    "case_answer",
    "case_claim_check",
    "case_claim_tie",
    "case_claim",
    "customer_case",
  ],
  "team_version",
  // The hub (0108 to 0114).
  ...[
    "hub_private_note",
    "hub_draft",
    "hub_visit",
    "hub_letter",
    "hub_system_access",
    "hub_calendar",
  ],
  ...["hub_measure_value", "hub_measure", "hub_document", "hub_task", "hub_decision"],
  ...["hub_meeting_note", "hub_meeting_point", "hub_meeting_person", "hub_request_line"],
  ...["hub_test_result", "hub_test", "hub_delivery", "hub_approval", "hub_stage_date"],
  ...["hub_upload", "hub_file", "hub_meeting", "hub_request", "hub_stage"],
  ...["hub_invitation", "customer_access", "hub_settings", "hub_count"],
  ...["customer_duty", "customer_product", "customer_person", "customer_short_name", "customer"],
];

async function eraseCustomer(url: string, id: string, short: string | undefined, who: string) {
  const done = await erasing(url, who, async (client) => {
    const [c] = (
      await client.query<{ state: string; short: string | null }>(
        `select c.state, (select s.short from customer_short_name s where s.customer_id = c.id and s.until is null) as short
           from customer c where c.id = $1 for update`,
        [id],
      )
    ).rows;
    if (!c) throw new Refused("There is no such customer");
    if (short !== undefined && short !== c.short)
      throw new Refused("This is not its short name. Nothing was erased");
    if (short !== undefined && c.state !== "ended")
      throw new Refused(
        `The customer is ${c.state}. Only one that has ended is erased: write "state: ended" in customer.yaml and load it`,
      );
    await client.query("set local role hq_maint");
    const rows: [string, number][] = [];
    for (const t of TABLES) {
      const at = `${client.escapeIdentifier(t)} where ${t === "customer" ? "id" : "customer_id"} = $1`;
      const sql =
        short === undefined ? `select count(*)::int as n from ${at}` : `delete from ${at}`;
      const done = await client.query<{ n: number }>(sql, [id]);
      rows.push([t, short === undefined ? (done.rows[0]?.n ?? 0) : (done.rowCount ?? 0)]);
    }
    return { erased: short !== undefined, rows };
  });
  if (done.erased) await forget(url, TABLES);
  return done;
}

// ---------- the commands ----------
export async function eraseCommand(
  args: readonly string[],
  url: string,
  say: (line: string) => void,
): Promise<number> {
  const typed = read(args);
  if (!typed) {
    say(USAGE);
    return 2;
  }
  const { what, id, label, names, short, who } = typed;
  try {
    if (what === "person") {
      const lines = saysPerson(await erasePerson(url, { caseId: id, label, names, who }));
      for (const l of lines) say(l);
      return 0;
    }
    const { erased, rows } = await eraseCustomer(url, id, short, who);
    say(`customer ${id}, ${erased ? "rows erased" : "rows it has"}`);
    for (const [table, n] of rows) say(`  ${table}: ${n}`);
    if (erased) {
      say(`erased ${new Date().toISOString()} by ${who}. Keep these lines: the log went with it`);
      say("Now by hand: delete its folder, its written cases and their pages");
    } else say("Nothing was erased. To erase all of it, type its short name: --short");
    return 0;
  } catch (cause) {
    if (!(cause instanceof Refused)) throw cause;
    say(cause.message);
    return 1;
  }
}

function read([what, ...rest]: readonly string[]) {
  const text = { type: "string" } as const;
  try {
    const { values, positionals } = parseArgs({
      args: rest,
      options: { by: text, short: text, name: { type: "string", multiple: true } },
      allowPositionals: true,
    });
    const { by: who = "", short, name: names = [] } = values;
    const [id = "", label = "", ...more] = positionals;
    const isPerson = what === "person";
    const right =
      ID.test(id) &&
      more.length === 0 &&
      ID.test(who.replace(/^ours:/, "")) &&
      who.startsWith("ours:") &&
      (isPerson
        ? /^p[0-9]{1,3}$/.test(label) && short === undefined
        : what === "customer" && label === "" && names.length === 0) &&
      names.every((n) => (n.match(/\p{L}/gu) ?? []).length >= 3);
    return right ? { what, id, label, names, short, who } : null;
  } catch {
    return null;
  }
}
