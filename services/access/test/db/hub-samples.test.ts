// The two invented customers of the hub (scripts/lib/hub-samples.ts): loaded twice without harm, read through the wall by one
// of their people, and erased whole. What that person reads is held against the screens' own samples
// (packages/contracts/samples/hub/screens), so the tables and the types answer the same.

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  hubDocuments,
  hubFile,
  hubHome,
  hubMeeting,
  hubMeetings,
  hubPeople,
  hubPlan,
  hubRequests,
  hubResults,
} from "@hq/contracts";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../../../../scripts/lib/config.js";
import { eraseCommand } from "../../../../scripts/lib/customer-erase.js";
import { withClient } from "../../../../scripts/lib/db.js";
import { loadHubSamples, upToNow } from "../../../../scripts/lib/hub-samples.js";
import { asOwner, OWNER_URL } from "./support.js";

/** The day the samples were written around, so nothing moves. */
const THAT_WEEK = new Date("2026-12-25T12:00:00Z");
const owner = (sql: string, values: unknown[] = []) => asOwner(sql, values, true);
const sample = (path: string) =>
  JSON.parse(
    readFileSync(
      join(REPO_ROOT, "packages", "contracts", "samples", "hub", `${path}.json`),
      "utf8",
    ),
  );
const NAMES = ["Örnek Ajans", "Örnek Üretim"];
const idOf = async (name: string) =>
  (await owner("select id from customer where name = $1", [name]))[0]?.id as string;
const load = () => loadHubSamples(OWNER_URL, THAT_WEEK);

/** Every file that stands anywhere in the screens' samples, once. */
function filesIn(screens: unknown) {
  const found = new Map<string, { no: number }>();
  const look = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    const f = hubFile.safeParse(value);
    if (f.success) found.set(f.data.id, { ...f.data, by: f.data.by?.id ?? null } as { no: number });
    else for (const part of Object.values(value)) look(part);
  };
  look(screens);
  return [...found.values()].sort((a, b) => a.no - b.no);
}

/** Asks as the hub's role, signed in as the person of this address. */
async function signedIn(
  email: string,
  ask: (one: (sql: string) => Promise<unknown>) => Promise<void>,
) {
  const [session] = await owner(
    `insert into session (token_sha256, person_id, expires_at)
     select $1, id, now() + interval '1 hour' from person where email = $2 returning id`,
    [randomBytes(32).toString("hex"), email],
  );
  await withClient(OWNER_URL, async (client) => {
    await client.query("begin");
    await client.query("set local role hq_hub");
    await client.query("select set_config('hq.session', $1, true)", [session?.id]);
    /** The answer to one query, as JSON with the times of Istanbul. */
    await client.query("set local time zone 'Europe/Istanbul'");
    await ask(
      async (sql) =>
        (await client.query(`select coalesce(json_agg(x), '[]') as x from (${sql}) x`)).rows[0]?.x,
    );
    await client.query("rollback");
  });
}

describe("the invented customers of the hub", () => {
  it("load, and load again without a change", async () => {
    expect(await load()).toEqual({ loaded: NAMES, alreadyThere: [] });
    const count = () =>
      owner(
        `select (select count(*) from customer_log) as log, (select count(*) from hub_guide) as guides,
                (select count(*) from person) as people, (select sum(last) from hub_count) as given`,
      );
    const before = await count();
    expect(await load()).toEqual({ loaded: [], alreadyThere: NAMES });
    expect(await count()).toEqual(before);
  });

  it("answer a general manager as the screens' samples say", async () => {
    const screens = sample("screens/ornek-ajans");
    const home = hubHome.parse(screens.home);
    await signedIn("derya@ornek-ajans.example", async (one) => {
      expect(
        await one(
          "select s.no, s.name, s.state, d.first, d.agreed, d.asked, s.closed_on, s.ready, s.approver from hub_stage s join hub_stage_day d on d.stage_id = s.id order by s.no",
        ),
      ).toEqual(
        hubPlan.parse(screens.plan).products.flatMap((p) =>
          p.stages.map((s) => ({
            ...{ no: s.no, name: s.name, state: s.state, first: s.first_date, agreed: s.date },
            ...{
              asked: s.asked_date,
              closed_on: s.closed_on,
              ready: s.ready,
              approver: s.approver?.id,
            },
          })),
        ),
      );
      expect(
        await one(
          "select s.no, d.name, d.state from hub_delivery d join hub_stage s on s.id = d.stage_id order by s.no, d.ord",
        ),
      ).toEqual(
        hubPlan
          .parse(screens.plan)
          .products.flatMap((p) =>
            p.stages.flatMap((s) => s.deliveries.map((d) => ({ no: s.no, ...d }))),
          ),
      );
      const meetings = hubMeetings.parse(screens.meetings).meetings;
      expect(
        await one(
          `select m.id, m.no, m.title, m.state, m.note_state, (select count(*) from hub_meeting_person p where p.meeting_id = m.id) as people,
                  (select count(*) from hub_meeting_point p where p.meeting_id = m.id) as points, (select count(*) from hub_decision d where d.meeting_id = m.id) as decisions
             from hub_meeting m order by m.no`,
        ),
      ).toEqual(
        meetings
          .map((m) => ({
            ...{ id: m.id, no: m.no, title: m.title, state: m.state, note_state: m.notes },
            ...{ people: m.people.length, points: m.points, decisions: m.decisions },
          }))
          .sort((a, b) => a.no - b.no),
      );
      const windows = Object.values(screens.meeting).map((m) => hubMeeting.parse(m));
      expect(
        await one(
          "select n.id, n.topic, n.text, n.point_id from hub_meeting_note n join hub_meeting m on m.id = n.meeting_id order by m.no, n.ord",
        ),
      ).toEqual(
        windows.flatMap((m) =>
          m.notes.items.map((n) => ({ id: n.id, topic: n.topic, text: n.text, point_id: n.point })),
        ),
      );
      expect(
        await one(
          "select p.id, p.text, p.state, split_part(p.who, ':', 2) as by, p.file_id from hub_meeting_point p join hub_meeting m on m.id = p.meeting_id order by m.no, p.ord",
        ),
      ).toEqual(
        windows.flatMap((m) =>
          m.points.map((p) => ({
            ...{
              id: p.id,
              text: p.text,
              state: p.state,
              by: p.by?.id ?? null,
              file_id: p.file?.id ?? null,
            },
          })),
        ),
      );
      expect(
        await one(
          "select id, no, text, coalesce(their_person, our_person) as owner, due, done_at from hub_task order by no",
        ),
      ).toEqual(
        hubPlan
          .parse(screens.plan)
          .tasks.map((t) => ({
            ...{
              id: t.id,
              no: t.no,
              text: t.text,
              owner: t.owner.id,
              due: t.due,
              done_at: t.done_at,
            },
          }))
          .sort((a, b) => a.no - b.no),
      );
      expect(
        await one(
          "select id, no, name, type, bytes, at, split_part(who, ':', 2) as by from hub_file order by no",
        ),
      ).toEqual(filesIn(screens));
      const people = hubPeople.parse(screens.people);
      expect(
        await one(
          "select id, coalesce(our_person, product_id) as of, system, may, last_used, stops from hub_system_access order by since desc",
        ),
      ).toEqual(
        people.access
          .toSorted((a, b) => b.since.localeCompare(a.since))
          .map((a) => ({
            ...{ id: a.id, of: a.person?.id ?? a.product?.id, system: a.system, may: a.right },
            ...{ last_used: a.last_used, stops: a.stops },
          })),
      );
      const cards = (l: typeof people.ours) =>
        l
          .map((p) => ({
            id: p.id,
            name: p.name,
            email: p.email,
            phone: p.phone,
            prefers: p.prefers,
          }))
          .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
      expect(
        await one(
          "select person_id as id, name, email, phone, prefers from our_card order by name",
        ),
      ).toEqual(cards(people.ours));
      expect(
        await one("select id, name, email, phone, prefers from customer_person order by name"),
      ).toEqual(cards(people.theirs));
      // The hour an answer is due comes from the database here, and from its own reckoning in the samples.
      expect(
        await one(
          "select no, title, state, owner, at, answer_due, first_answer_at from hub_request order by no",
        ),
      ).toEqual(
        hubRequests
          .parse(screens.requests)
          .requests.map((r) => ({
            ...{ no: r.no, title: r.title, state: r.state, owner: r.owner?.id, at: r.at },
            ...{ answer_due: r.answer_due, first_answer_at: r.first_answer_at },
          }))
          .sort((a, b) => a.no - b.no),
      );
      expect(
        await one("select no, title, state, day, ends_on, lines from hub_document order by no"),
      ).toEqual(
        hubDocuments.parse(screens.documents).documents.map((d) => ({
          ...{
            no: d.no,
            title: d.title,
            state: d.state,
            day: d.date,
            ends_on: d.ends_on,
            lines: d.lines,
          },
        })),
      );
      expect(
        await one(
          `select m.no, m.name, (select json_agg(json_build_object('on', r.day, 'value', r.value) order by r.day) from hub_measure_reading r where r.measure_id = m.id) as values
             from hub_measure m order by m.no`,
        ),
      ).toEqual(
        hubResults
          .parse(screens.results)
          .measures.map((m) => ({ no: m.no, name: m.name, values: m.values })),
      );
      // What waits, and the news since the last visit. The day of a stage that waits for a yes is its agreed one.
      expect(
        await one("select kind, thing, no, name, since, due from hub_waits order by kind, no"),
      ).toEqual(
        home.waits
          .map((w) => ({
            ...{
              kind: w.kind,
              thing: w.on.kind,
              no: w.on.no,
              name: w.on.name,
              since: w.since,
              due: w.due,
            },
          }))
          .sort((a, b) => a.kind.localeCompare(b.kind)),
      );
      expect(await one("select hub_seen() as since")).toEqual([{ since: home.news.since }]);
      expect(
        await one(
          `select n.at, n.kind, split_part(n.who, ':', 2) as by, n.thing, n.no, n.name from hub_news n, hub_visit v where n.at > v.since_at and n.who <> 'theirs:' || hub_person() order by n.seq desc`,
        ),
      ).toEqual(
        home.news.lines.map((l) => ({
          ...{
            at: l.at,
            kind: l.kind,
            by: l.by?.id,
            thing: l.on.kind,
            no: l.on.no,
            name: l.on.name,
          },
        })),
      );
    });
  });

  it("give the other company its own first day, and nothing of the first one", async () => {
    await signedIn("orhan@ornek-uretim.example", async (one) => {
      expect(await one("select name from customer")).toEqual([{ name: "Örnek Üretim" }]);
      expect(await one("select distinct state from hub_stage")).toEqual([{ state: "planned" }]);
      expect(await one("select kind from hub_news order by seq")).toEqual(
        Array(4)
          .fill(0)
          .map((_, i) => ({ kind: i < 3 ? "document_added" : "meeting_planned" })),
      );
      expect(await one("select hub_seen() as since")).toEqual([{ since: null }]);
      expect(await one("select * from hub_waits")).toEqual([]);
    });
  });

  it("go on counting after the loaded rows", async () => {
    const id = await idOf("Örnek Ajans");
    const [row] = await owner(
      `with who as (select set_config('hq.customer_who', 'rule:sample', true) as w)
       insert into hub_document (customer_id, shelf, title, state, day) select $1, 'report', 'Örnek', 'current', '2026-12-25' from who where w <> '' returning no`,
      [id],
    );
    expect(row?.no).toBe(6);
  });

  it("get one file from two finishing calls at once", async () => {
    const id = await idOf("Örnek Ajans");
    const [session] = await owner(
      `insert into session (token_sha256, person_id, expires_at)
       select $1, person_id, now() + interval '1 hour' from customer_access where customer_id = $2 and until is null and hub limit 1 returning id`,
      [randomBytes(32).toString("hex"), id],
    );
    const as = async (client: Client) => {
      await client.query("begin");
      await client.query("set local role hq_hub");
      await client.query("select set_config('hq.session', $1, true)", [session?.id]);
    };
    const announce = async (client: Client, name: string) =>
      (
        await client.query<{ id: string }>(
          `insert into hub_upload (customer_id, name, type, bytes, sha256) values ($1, $2, 'text/plain', 1, $3) returning id`,
          [id, name, "a".repeat(64)],
        )
      ).rows[0]?.id;
    const done = async (client: Client, upload: string | undefined, key: string) =>
      (
        await client.query<{ no: number | null }>("select hub_upload_done($1, $2) as no", [
          upload,
          `${id}/${key}`,
        ])
      ).rows[0]?.no;
    await withClient(OWNER_URL, (one) =>
      withClient(OWNER_URL, async (two) => {
        await as(one);
        const upload = await announce(one, "ornek-iki-kez.txt");
        // This one never arrives, so the erase below has an announcement to take along.
        await announce(one, "ornek-gelmeyen.txt");
        await one.query("commit");
        await as(one);
        await as(two);
        const first = await done(one, upload, "bir");
        const second = done(two, upload, "iki");
        await one.query("commit");
        expect(first).toBeGreaterThan(0);
        expect(await second).toBeNull();
        await two.query("commit");
        expect(await owner("select no, storage_key from hub_file where id = $1", [upload])).toEqual(
          [{ no: first, storage_key: `${id}/bir` }],
        );
      }),
    );
  });

  it("are erased whole, and can be loaded afresh", async () => {
    const [us] = await owner("select id from person where email = 'ada@newworker.example'");
    for (const [name, short] of [
      ["Örnek Ajans", "ornek-ajans"],
      ["Örnek Üretim", "ornek-uretim"],
    ] as const) {
      await owner(
        `with who as (select set_config('hq.customer_who', 'rule:sample', true) as w)
         update customer c set state = 'ended' from who where w <> '' and name = $1`,
        [name],
      );
      const args = ["customer", await idOf(name), "--short", short, "--by", `ours:${us?.id}`];
      const said: string[] = [];
      expect(await eraseCommand(args, OWNER_URL, (l) => said.push(l)), said.join()).toBe(0);
      expect(await idOf(name)).toBeUndefined();
    }
    expect((await load()).loaded).toEqual(NAMES);
  });

  it("move by whole weeks, so they never get old and a Monday stays one", () => {
    const file = sample("data/ornek-ajans");
    expect(upToNow(file, THAT_WEEK)).toEqual(file);
    const later = upToNow(file, new Date("2027-03-03T12:00:00Z"));
    expect(later.today).toBe("2027-02-25");
    expect(later.meetings[0]?.starts_at).toBe("2026-11-16T10:00:00+03:00");
    expect(later.letter.text).toBe(file.letter.text);
  });
});
