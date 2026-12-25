// The invented customers of the hub, from packages/contracts/samples/hub/data into a database (pnpm hub:samples, pnpm demo).
//
// The files are plain data, written around one day, "today". Loading moves every date by whole weeks up to the present, so a
// Monday stays a Monday and the sample never gets old. An id comes from the names of the things in the file: the same on every
// machine, and the same as in samples/hub/screens. Loading again changes nothing: a customer that is there is left alone.
//
// It works as the owner of the tables and reads the rows back (hq.customer_read_back, 0093): they keep their own times and
// writers, and the lines of the log are written here. Nobody pressed the answers a customer gives in these files, so only
// invented customers go in: a name that doesn't start with "Örnek", or an address outside ".example", stops it.
// The files of a sample are names and sizes. Nothing is stored for them, so none can be opened.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { z } from "zod";
import { REPO_ROOT } from "./config.js";
import { withClient } from "./db.js";

const FOLDER = join(REPO_ROOT, "packages", "contracts", "samples", "hub", "data");
export const HUB_SAMPLES = ["ornek-ajans", "ornek-uretim"] as const;

// ---------- the files. The allowed words and lengths are the database's ----------
const text = z.string().min(1);
const maybe = text.nullable();
const day = z.iso.date();
const moment = z.iso.datetime({ offset: true });
const count = z.number().int().min(1);
const file = z.strictObject({ name: text, type: text, bytes: count });
const person = z.strictObject({
  name: text.startsWith("Örnek "),
  title: text,
  about: text,
  email: text.endsWith(".example"),
  phone: maybe,
  from: maybe,
  until: maybe,
});
const people = z.record(text, person);
const theirPeople = z.record(text, person.extend({ address_as: text, prefers: maybe }));
const asked = { asked_by: text, asked_at: moment, answered_by: maybe, note: maybe };
const answered = { ...asked, answered_at: moment.nullable() };
const stage = z.strictObject({
  ...{ key: text, name: text, approver: text, first: day, state: text },
  ...{ ready: z.number().int(), closed_on: day.nullable() },
  dates: z.array(z.strictObject({ date: day, state: text, reason: text, ...answered })),
  approvals: z.array(z.strictObject({ answer: maybe, ...answered })),
  deliveries: z.array(
    z.strictObject({
      ...{ name: text, state: text, line: maybe, file: file.nullable(), link: maybe, page: maybe },
    }),
  ),
  tests: z.array(
    z.strictObject({
      sentence: text,
      limit: z.number().nullable(),
      results: z.array(
        z.strictObject({
          ...{ on: day, passed: z.boolean() },
          ...{ result: z.number().nullable(), out_of: z.number().nullable() },
        }),
      ),
    }),
  ),
});
const meeting = z.strictObject({
  ...{ key: text, title: text, product: maybe, starts_at: moment, minutes: count, place: text },
  ...{ link: maybe, state: text, moved_from: moment.nullable(), transcript: z.boolean() },
  ...{ started_at: moment.nullable(), ended_at: moment.nullable(), summary: maybe },
  notes: z.strictObject({ state: text, at: moment.nullable(), by: maybe }),
  /** Who is asked and what they said. Of a meeting that was held: who came. */
  coming: z.record(text, maybe),
  joined: z.array(text),
  points: z.array(
    z.strictObject({
      ...{ text, by: text, state: text, moved_to: maybe, file: file.nullable() },
      note: maybe.optional(),
    }),
  ),
  /** `date` counts in the stage's `dates`: the question this decision opened. */
  decisions: z.array(
    z.strictObject({
      text,
      reason: maybe,
      stage: maybe,
      date: count.or(z.literal(0)).nullable(),
      state: text,
    }),
  ),
  tasks: z.array(z.strictObject({ owner: text, text, due: day, done_on: day.nullable() })),
  files: z.array(file),
});
const customerFile = z.strictObject({
  today: day,
  customer: z.strictObject({
    ...{ short: text.startsWith("ornek-"), name: text.startsWith("Örnek "), state: text },
    ...{ language: text, time_zone: text, first_day: day, mark: maybe },
  }),
  settings: z.strictObject({
    ...{ opened_on: day, day_from: text, day_until: text },
    answer_minutes: z.strictObject({ ask: count, problem: count, complaint: count }),
  }),
  people: theirPeople,
  access: z.array(z.strictObject({ person: text, hub: z.boolean(), panel: z.boolean() })),
  duties: z.array(
    z.strictObject({ side: z.enum(["theirs", "ours"]), topic: text, person: text, deputy: maybe }),
  ),
  letter: z.strictObject({ text, signed_by: text, at: moment }),
  products: z.array(
    z.strictObject({
      ...{ key: text, product: text, line: text, state: text, since: day },
      stages: z.array(stage),
    }),
  ),
  meetings: z.array(meeting),
  requests: z.array(
    z.strictObject({
      ...{ key: text, kind: text, title: text, text: maybe, from: text, owner: text },
      ...{ product: maybe, page: maybe, state: text, at: moment, file: file.optional() },
      /** Who, when, what. */
      lines: z.array(z.tuple([text, moment, text])),
    }),
  ),
  measures: z.array(
    z.strictObject({
      ...{ key: text, name: text, unit: text, goal: z.number().nullable(), direction: text },
      ...{ every: z.enum(["week", "month"]), product: maybe, source: maybe },
      ...{ times_a_week: z.number().nullable(), minutes_each: z.number().nullable() },
      /** The first day, then one value every week or month. */
      ...{ from: day, values: z.array(z.number()) },
    }),
  ),
  system_access: z.array(
    z.strictObject({
      ...{ person: maybe, product: maybe, system: text, right: text, since: day },
      ...{ until: day.nullable(), last_used: day.nullable(), stops: maybe },
    }),
  ),
  documents: z.array(
    z.strictObject({
      ...{ key: text, shelf: text, title: text, state: text, date: day, ends_on: day.nullable() },
      ...{ lines: z.array(text), file: file.nullable(), at: moment },
      ...{ product: maybe.optional(), stage: maybe.optional() },
    }),
  ),
  files: z.array(file.extend({ key: text, by: text, at: moment })),
  private_note: z.strictObject({ by: text, at: moment, text }),
  /** Changes we have not published: the row of a stage, by its key. */
  drafts: z.array(
    z.strictObject({
      ...{ by: text, at: moment },
      change: z.strictObject({
        table: z.literal("hub_stage"),
        key: text,
        set: z.strictObject({ ready: z.number().int() }),
      }),
    }),
  ),
  /** When each of them was last here. */
  visits: z.record(text, moment),
});
type CustomerFile = z.infer<typeof customerFile>;
type SampleFile = z.infer<typeof file>;

const oursFile = z.strictObject({ people });
const guidesFile = z.strictObject({
  guides: z.array(
    z.strictObject({
      ...{ key: text, shelf: text, product: maybe, title: text },
      ...{ lines: z.array(text), text: maybe },
    }),
  ),
});
const templatesFile = z.strictObject({
  templates: z.array(z.strictObject({ product: text, stages: z.array(z.json()) })),
});

const read = <T>(schema: z.ZodType<T>, name: string): T =>
  schema.parse(JSON.parse(readFileSync(join(FOLDER, `${name}.json`), "utf8")));

/** The sample's days, moved by whole weeks: its "today" becomes the last such weekday up to now. */
export function upToNow(file: CustomerFile, now: Date): CustomerFile {
  const week = 7 * 86_400_000;
  const by = Math.floor((now.getTime() - Date.parse(`${file.today}T00:00:00+03:00`)) / week) * week;
  const moved = (d: string) =>
    new Date(Date.parse(`${d}T00:00:00Z`) + by).toISOString().slice(0, 10);
  const walk = (value: unknown): unknown => {
    if (typeof value === "string")
      return /^\d{4}-\d{2}-\d{2}(T|$)/.test(value)
        ? moved(value.slice(0, 10)) + value.slice(10)
        : value;
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
    return value;
  };
  return customerFile.parse(walk(file));
}

/** An id made from words, in the form of a UUID. */
function idOf(words: string): string {
  const hex = createHash("sha256").update(words).digest("hex").split("");
  hex[12] = "5";
  hex[16] = "8";
  const h = hex.join("");
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20, 32)].join(
    "-",
  );
}
const ourId = (key: string) => idOf(`ours/person/${key}`);

// ---------- loading ----------
type Row = Record<string, unknown>;

/** Adds rows whose columns are the keys of the first one. The names are this file's own, the values go in as one parameter. */
async function add(client: pg.Client, table: string, rows: Row[], again = "") {
  if (!rows[0]) return;
  const names = Object.keys(rows[0]).map((c) => client.escapeIdentifier(c));
  const t = client.escapeIdentifier(table);
  await client.query(
    `insert into ${t} (${names}) select ${names} from jsonb_populate_recordset(null::${t}, $1::jsonb) ${again}`,
    [JSON.stringify(rows)],
  );
}

export interface HubSamplesDone {
  loaded: string[];
  alreadyThere: string[];
}

/** Loads our invented people, the guides, the templates and both customers into the database of its owner. */
export async function loadHubSamples(url: string, now = new Date()): Promise<HubSamplesDone> {
  const ours = read(oursFile, "ours");
  const { guides } = read(guidesFile, "guides");
  const { templates } = read(templatesFile, "templates");
  const files = HUB_SAMPLES.map((name) => upToNow(read(customerFile, name), now));
  return withClient(url, async (client) => {
    await client.query("begin");
    try {
      // One load at a time, as the owner of the tables, keeping what the files say.
      await client.query("select pg_advisory_xact_lock(hashtext('hub:samples'))");
      await client.query(
        "select set_config('hq.all_brains', 'on', true), set_config('hq.customer_read_back', 'on', true)",
      );
      const by = {
        who: `ours:${ourId("ada")}`,
        at: `${files[0]?.settings.opened_on}T08:00:00+03:00`,
      };
      const again = "on conflict do nothing";
      const ourPeople = Object.entries(ours.people).map(([key, p]) => ({ id: ourId(key), p }));
      await add(
        client,
        "person",
        ourPeople.map(({ id, p }) => ({
          id,
          email: p.email,
          name: p.name,
          role: "engineer",
          created_at: by.at,
        })),
        again,
      );
      await add(
        client,
        "our_card",
        ourPeople.map(({ id, p }) => ({
          ...{ person_id: id, name: p.name, title: p.title, about: p.about, email: p.email },
          ...{ phone: p.phone, reach_from: p.from, reach_until: p.until, ...by },
        })),
        again,
      );
      await add(
        client,
        "hub_guide",
        guides.map((g, i) => ({
          ...{ id: idOf(`guide/${g.key}`), no: i + 1, n: 1, off: false, shelf: g.shelf },
          ...{ product: g.product, title: g.title, lines: g.lines, text: g.text, ...by },
        })),
        again,
      );
      await add(
        client,
        "hub_template",
        templates.map((t) => ({
          ...{ id: idOf(`template/${t.product}`), product: t.product, n: 1, ...by },
          file: { stages: t.stages },
        })),
        again,
      );
      const done: HubSamplesDone = { loaded: [], alreadyThere: [] };
      for (const c of files) {
        const { rows } = await client.query("select 1 from customer where id = $1", [
          idOf(`${c.customer.short}/customer`),
        ]);
        if (rows.length > 0) done.alreadyThere.push(c.customer.name);
        else {
          await loadCustomer(client, c);
          done.loaded.push(c.customer.name);
        }
      }
      await client.query("commit");
      return done;
    } catch (cause) {
      await client.query("rollback");
      throw cause;
    }
  });
}

async function loadCustomer(client: pg.Client, c: CustomerFile) {
  const id = (kind: string, key: string | number) => idOf(`${c.customer.short}/${kind}/${key}`);
  const customer_id = idOf(`${c.customer.short}/customer`);
  const isTheirs = (key: string) => key in c.people;
  const personId = (key: string) => (isTheirs(key) ? id("person", key) : ourId(key));
  const who = (key: string) => `${isTheirs(key) ? "theirs" : "ours"}:${personId(key)}`;
  const maybeWho = (key: string | null) => key && who(key);
  /** The column that names a person of either side. */
  const oneOf = (key: string | null) => ({
    their_person: key && isTheirs(key) ? personId(key) : null,
    our_person: key && !isTheirs(key) ? personId(key) : null,
  });
  const product = (key: string | null | undefined) => (key ? id("product", key) : null);
  const into = (table: string, rows: Row[]) =>
    add(
      client,
      table,
      rows.map((r) => ({ customer_id, ...r })),
    );
  const at = (d: string, time: string) => `${d}T${time}:00+03:00`;
  const opened = at(c.settings.opened_on, "08:30");

  const log: {
    at: string;
    who: string;
    act: string;
    object: string;
    object_id: string;
    result: string | null;
  }[] = [];
  const say = (
    when: string,
    by: string,
    act: "added" | "changed",
    object: string,
    object_id: string,
    result: string | null = null,
  ) => log.push({ at: when, who: who(by), act, object, object_id, result });

  const files: (Row & { at: string })[] = [];
  const store = (f: SampleFile | null | undefined, by: string, when: string, place: Row = {}) => {
    if (!f) return null;
    const fileId = id("file", f.name);
    files.push({
      ...{
        id: fileId,
        name: f.name,
        type: f.type,
        bytes: f.bytes,
        shown: true,
        who: who(by),
        at: when,
      },
      ...{
        sha256: createHash("sha256").update(fileId).digest("hex"),
        storage_key: `${customer_id}/${fileId}`,
      },
      ...{ stage_id: null, meeting_id: null, request_id: null, ...place },
    });
    say(when, by, "added", "file", fileId, "shown");
    return fileId;
  };

  // ---------- the customer and its people ----------
  await add(client, "customer", [
    {
      ...{
        id: customer_id,
        name: c.customer.name,
        state: c.customer.state,
        language: c.customer.language,
      },
      ...{ time_zone: c.customer.time_zone, first_day: c.customer.first_day, created_at: opened },
    },
  ]);
  await into("customer_short_name", [{ short: c.customer.short, since: opened }]);
  await into(
    "customer_person",
    Object.entries(c.people).map(([key, p]) => ({
      ...{ id: personId(key), name: p.name, address_as: p.address_as, job_title: p.title },
      ...{ about: p.about, email: p.email, phone: p.phone, prefers: p.prefers },
      ...{ reach_from: p.from, reach_until: p.until, active_from: c.settings.opened_on },
    })),
  );
  await into(
    "customer_duty",
    c.duties.map((d) => ({
      ...{ id: id("duty", `${d.side}-${d.topic}`), side: d.side, topic: d.topic },
      ...{ their_person: null, their_deputy: null, our_person: null, our_deputy: null },
      ...{ [`${d.side === "ours" ? "our" : "their"}_person`]: personId(d.person) },
      ...{ [`${d.side === "ours" ? "our" : "their"}_deputy`]: d.deputy && personId(d.deputy) },
      since: c.settings.opened_on,
    })),
  );
  await into(
    "customer_product",
    c.products.map((p) => ({
      ...{ id: product(p.key), product: p.product, line: p.line, state: p.state, since: p.since },
    })),
  );
  await into("hub_settings", [
    {
      ask_minutes: c.settings.answer_minutes.ask,
      problem_minutes: c.settings.answer_minutes.problem,
      complaint_minutes: c.settings.answer_minutes.complaint,
      ...{ day_from: c.settings.day_from, day_until: c.settings.day_until },
      ...{ mark: c.customer.mark, opened_on: c.settings.opened_on },
    },
  ]);
  await add(
    client,
    "person",
    c.access.map((a) => ({
      ...{ id: id("sign-in", a.person), email: c.people[a.person]?.email },
      ...{ name: c.people[a.person]?.name, role: "customer", created_at: opened },
    })),
    // An erase of the customer leaves its sign-ins, switched off.
    "on conflict (id) do update set disabled_at = null",
  );
  await into(
    "customer_access",
    c.access.map((a) => ({
      ...{ id: id("access", a.person), person_id: id("sign-in", a.person) },
      ...{ their_person: personId(a.person), hub: a.hub, panel: a.panel },
      ...{ since: opened, who: who("ada"), at: opened },
    })),
  );

  // ---------- the plan ----------
  const stages = c.products.flatMap((p) => p.stages.map((s, i) => ({ p, s, ord: i + 1 })));
  await into(
    "hub_stage",
    stages.map(({ p, s, ord }, i) => ({
      ...{ id: id("stage", s.key), product_id: product(p.key), no: i + 1, ord, name: s.name },
      ...{ approver: personId(s.approver), state: s.state, ready: s.ready, closed_on: s.closed_on },
      ...{ who: who("mert"), at: opened },
    })),
  );
  await into(
    "hub_stage_date",
    stages.flatMap(({ s }) => [
      {
        ...{
          id: id("date", `${s.key}-0`),
          stage_id: id("stage", s.key),
          day: s.first,
          state: "first",
        },
        ...{
          reason: null,
          note: null,
          answered_by: null,
          answered_at: null,
          who: who("mert"),
          at: opened,
        },
      },
      ...s.dates.map((d, i) => {
        const dateId = id("date", `${s.key}-${i + 1}`);
        say(d.asked_at, d.asked_by, "added", "stage_date", dateId, "asked");
        if (d.answered_by && d.answered_at)
          say(d.answered_at, d.answered_by, "changed", "stage_date", dateId, d.state);
        return {
          ...{
            id: dateId,
            stage_id: id("stage", s.key),
            day: d.date,
            state: d.state,
            reason: d.reason,
            note: d.note,
          },
          ...{
            answered_by: maybeWho(d.answered_by),
            answered_at: d.answered_at,
            who: who(d.asked_by),
            at: d.asked_at,
          },
        };
      }),
    ]),
  );
  await into(
    "hub_approval",
    stages.flatMap(({ s }) =>
      s.approvals.map((a, i) => {
        const approvalId = id("approval", `${s.key}-${i}`);
        say(a.asked_at, a.asked_by, "added", "approval", approvalId);
        if (a.answered_by && a.answered_at) {
          say(a.answered_at, a.answered_by, "changed", "approval", approvalId, a.answer);
          if (a.answer === "approved")
            say(a.answered_at, a.answered_by, "changed", "stage", id("stage", s.key), "done");
        }
        return {
          ...{ id: approvalId, stage_id: id("stage", s.key), answer: a.answer, note: a.note },
          ...{
            answered_by: maybeWho(a.answered_by),
            answered_at: a.answered_at,
            who: who(a.asked_by),
            at: a.asked_at,
          },
        };
      }),
    ),
  );
  const deliveries = stages.flatMap(({ p, s }) =>
    s.deliveries.map((d, i) => {
      const when = s.approvals.at(-1)?.asked_at ?? at(p.since, "09:00");
      return {
        ...{
          id: id("delivery", `${s.key}-${i}`),
          stage_id: id("stage", s.key),
          ord: i + 1,
          name: d.name,
        },
        ...{
          state: d.state,
          line: d.line,
          link: d.link,
          page: d.page,
          who: who("mert"),
          at: opened,
        },
        file_id: store(d.file, "mert", when, { stage_id: id("stage", s.key) }),
      };
    }),
  );
  const tests = stages.flatMap(({ s }) =>
    s.tests.map((t, i) => ({ s, t, i, testId: id("test", `${s.key}-${i}`) })),
  );
  await into(
    "hub_test",
    tests.map(({ s, t, i, testId }) => ({
      ...{
        id: testId,
        stage_id: id("stage", s.key),
        ord: i + 1,
        sentence: t.sentence,
        limit_value: t.limit,
      },
      ...{ who: who("mert"), at: opened },
    })),
  );
  await into(
    "hub_test_result",
    tests.flatMap(({ s, t, i, testId }) =>
      t.results.map((r, j) => ({
        ...{ id: id("result", `${s.key}-${i}-${j}`), test_id: testId, day: r.on, passed: r.passed },
        ...{ result: r.result, out_of: r.out_of, who: who("can"), at: at(r.on, "17:00") },
      })),
    ),
  );

  // ---------- requests and meetings ----------
  const requests: Row[] = [];
  for (const [i, r] of c.requests.entries()) {
    const requestId = id("request", r.key);
    const { rows } = await client.query<{ due: Date }>("select hub_answer_due($1, $2, $3) as due", [
      customer_id,
      r.kind,
      r.at,
    ]);
    requests.push({
      ...{
        id: requestId,
        no: i + 1,
        kind: r.kind,
        title: r.title,
        text: r.text,
        page: r.page,
        state: r.state,
      },
      ...{
        from_person: personId(r.from),
        owner: personId(r.owner),
        product_id: product(r.product),
      },
      ...{
        answer_due: rows[0]?.due,
        first_answer_at: r.lines.find(([by]) => !isTheirs(by))?.[1] ?? null,
      },
      ...{ who: who(r.from), at: r.at },
    });
    say(r.at, r.from, "added", "request", requestId, "sent");
    store(r.file, r.from, r.at, { request_id: requestId });
    const last = r.lines.at(-1);
    if (r.state === "done" && last) say(last[1], last[0], "changed", "request", requestId, "done");
  }
  await into("hub_request", requests);
  await into(
    "hub_meeting",
    c.meetings.map((m, i) => {
      const meetingId = id("meeting", m.key);
      // The whole row of meetings was planned on the first day.
      say(opened, "mert", "added", "meeting", meetingId, "planned");
      if (m.ended_at) say(m.ended_at, "mert", "changed", "meeting", meetingId, m.state);
      if (m.notes.at && m.notes.by)
        say(m.notes.at, m.notes.by, "changed", "meeting", meetingId, "notes_shared");
      return {
        ...{
          id: meetingId,
          no: i + 1,
          title: m.title,
          product_id: product(m.product),
          starts_at: m.starts_at,
        },
        ...{
          minutes: m.minutes,
          place: m.place,
          link: m.link,
          state: m.state,
          moved_from: m.moved_from,
        },
        ...{ started_at: m.started_at, ended_at: m.ended_at, transcript_ok: m.transcript },
        ...{ note_state: m.notes.state, shared_at: m.notes.at, shared_by: maybeWho(m.notes.by) },
        ...{ who: who("mert"), at: opened },
      };
    }),
  );
  const points = c.meetings.flatMap((m) =>
    m.points.map((q, i) => ({
      ...{
        id: id("point", `${m.key}-${i}`),
        meeting_id: id("meeting", m.key),
        ord: i + 1,
        text: q.text,
      },
      ...{
        state: q.state,
        moved_to: q.moved_to && id("meeting", q.moved_to),
        who: who(q.by),
        at: opened,
      },
      file_id: store(q.file, q.by, at(m.starts_at.slice(0, 10), "09:10"), {
        meeting_id: id("meeting", m.key),
      }),
    })),
  );
  for (const m of c.meetings)
    for (const f of m.files)
      store(f, "can", at(m.starts_at.slice(0, 10), "09:00"), { meeting_id: id("meeting", m.key) });
  const documents = c.documents.map((d, i) => {
    say(d.at, "mert", "added", "document", id("document", d.key), d.state);
    return {
      ...{
        id: id("document", d.key),
        no: i + 1,
        shelf: d.shelf,
        title: d.title,
        state: d.state,
        day: d.date,
      },
      ...{ ends_on: d.ends_on, lines: d.lines, product_id: product(d.product) },
      ...{ stage_id: d.stage ? id("stage", d.stage) : null, file_id: store(d.file, "mert", d.at) },
      ...{ who: who("mert"), at: d.at },
    };
  });
  for (const f of c.files) store(f, f.by, f.at);
  // Numbered as in samples/hub/screens: the papers first, then what belongs to a stage, a meeting, a request, and the rest.
  const papers = new Set(documents.map((d) => d.file_id));
  const rank = (f: Row) => {
    if (f.stage_id) return 1;
    if (f.meeting_id) return 2;
    if (f.request_id) return 3;
    return papers.has(f.id as string) ? 0 : 4;
  };
  files.sort((a, b) => rank(a) - rank(b));
  await into(
    "hub_file",
    files.map((f, i) => ({ no: i + 1, ...f })),
  );
  await into("hub_delivery", deliveries);
  await into("hub_document", documents);
  await into(
    "hub_meeting_person",
    c.meetings.flatMap((m) =>
      (m.state === "held" ? m.joined : Object.keys(m.coming)).map((key) => ({
        ...{
          id: id("meeting-person", `${m.key}-${key}`),
          meeting_id: id("meeting", m.key),
          ...oneOf(key),
        },
        ...{
          coming: m.state === "held" ? "yes" : m.coming[key],
          joined: m.state === "held" ? true : null,
        },
        ...{ who: who("mert"), at: opened },
      })),
    ),
  );
  await into("hub_meeting_point", points);
  await into(
    "hub_meeting_note",
    c.meetings.flatMap((m) => {
      const said = { meeting_id: id("meeting", m.key), who: who("mert"), at: m.ended_at };
      const topics = m.points.flatMap((q, i) =>
        q.note
          ? [
              {
                id: id("note", `${m.key}-${i}`),
                topic: q.text,
                text: q.note,
                point_id: id("point", `${m.key}-${i}`),
                ...said,
              },
            ]
          : [],
      );
      const summary = m.summary
        ? [{ id: id("note", `${m.key}-s`), topic: null, text: m.summary, point_id: null, ...said }]
        : [];
      return [...summary, ...topics].map((n, i) => ({ ord: i + 1, ...n }));
    }),
  );
  await into(
    "hub_decision",
    c.meetings
      .flatMap((m) => m.decisions.map((d, i) => ({ m, d, i })))
      .map(({ m, d, i }, n) => ({
        ...{
          id: id("decision", `${m.key}-${i}`),
          no: n + 1,
          meeting_id: id("meeting", m.key),
          text: d.text,
        },
        ...{ reason: d.reason, state: d.state, stage_id: d.stage ? id("stage", d.stage) : null },
        ...{
          date_id: d.date === null ? null : id("date", `${d.stage}-${d.date + 1}`),
          who: who("mert"),
          at: m.ended_at,
        },
      })),
  );
  await into(
    "hub_task",
    c.meetings
      .flatMap((m) => m.tasks.map((t, i) => ({ m, t, i })))
      .map(({ m, t, i }, n) => {
        const taskId = id("task", `${m.key}-${i}`);
        const doneAt = t.done_on && at(t.done_on, "17:30");
        if (doneAt) say(doneAt, t.owner, "changed", "task", taskId, "done");
        return {
          ...{
            id: taskId,
            no: n + 1,
            text: t.text,
            ...oneOf(t.owner),
            due: t.due,
            done_at: doneAt,
          },
          ...{
            done_by: doneAt && who(t.owner),
            meeting_id: id("meeting", m.key),
            who: who("mert"),
            at: m.ended_at,
          },
        };
      }),
  );
  await into(
    "hub_request_line",
    c.requests.flatMap((r) =>
      r.lines.map(([by, when, words], i) => {
        say(
          when,
          by,
          "added",
          "request_line",
          id("line", `${r.key}-${i}`),
          isTheirs(by) ? "theirs" : "ours",
        );
        return {
          ...{ id: id("line", `${r.key}-${i}`), request_id: id("request", r.key), text: words },
          ...{ who: who(by), at: when },
        };
      }),
    ),
  );

  // ---------- results, access, the letter ----------
  await into(
    "hub_measure",
    c.measures.map((o, i) => ({
      ...{
        id: id("measure", o.key),
        no: i + 1,
        name: o.name,
        unit: o.unit,
        goal: o.goal,
        direction: o.direction,
      },
      ...{ every: o.every, product_id: product(o.product), source: o.source },
      ...{
        times_a_week: o.times_a_week,
        minutes_each: o.minutes_each,
        who: who("mert"),
        at: opened,
      },
    })),
  );
  await into(
    "hub_measure_value",
    c.measures.flatMap((o) =>
      o.values.map((value, i) => {
        const on = new Date(`${o.from}T00:00:00Z`);
        if (o.every === "week") on.setUTCDate(on.getUTCDate() + 7 * i);
        else on.setUTCMonth(on.getUTCMonth() + i);
        const measured = on.toISOString().slice(0, 10);
        return {
          ...{
            id: id("value", `${o.key}-${i}`),
            measure_id: id("measure", o.key),
            day: measured,
            value,
          },
          ...{ who: who("mert"), at: at(measured, "18:00") },
        };
      }),
    ),
  );
  await into(
    "hub_system_access",
    c.system_access.map((a, i) => ({
      ...{
        id: id("system_access", i),
        our_person: a.person && personId(a.person),
        product_id: product(a.product),
      },
      ...{
        system: a.system,
        may: a.right,
        since: a.since,
        until: a.until,
        last_used: a.last_used,
        stops: a.stops,
      },
      ...{ who: who("can"), at: at(a.since, "09:00") },
    })),
  );
  await into("hub_letter", [
    {
      ...{ id: id("letter", 0), text: c.letter.text, signed_by: personId(c.letter.signed_by) },
      ...{ who: who(c.letter.signed_by), at: c.letter.at },
    },
  ]);
  await into("hub_private_note", [
    {
      id: id("private-note", 0),
      text: c.private_note.text,
      who: who(c.private_note.by),
      at: c.private_note.at,
    },
  ]);
  await into(
    "hub_draft",
    c.drafts.map((d, i) => ({
      ...{
        id: id("draft", i),
        object: "stage",
        object_id: id("stage", d.change.key),
        change: d.change.set,
      },
      was: { ready: stages.find(({ s }) => s.key === d.change.key)?.s.ready },
      ...{ state: "waiting", who: who(d.by), at: d.at },
    })),
  );
  await into(
    "hub_visit",
    Object.entries(c.visits).map(([key, seen_at]) => ({
      ...{ id: id("visit", key), their_person: personId(key), seen_at, letter_away_at: seen_at },
    })),
  );
  // The log in the order things happened. Its own number follows the order of the rows.
  log.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  await into(
    "customer_log",
    log.map((l) => ({ id: crypto.randomUUID(), ...l })),
  );
}
