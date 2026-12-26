// The door of the customer's hub: a person without a Brain signs in, both sides open from one session, a founder's three
// calls, and two customers that never see each other. Örnek data only.

import { customerPlaceReply, hubFrame, hubInviteReply, invitationReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inCustomer } from "../../src/data/customer/tx.js";
import { devSettings, TestClock } from "../support/platform.js";
import { type HubPersonMade, hubHarness } from "./hub-support.js";
import { addPerson, asOwner, cookieFrom, harness, unique } from "./support.js";

const HUB_ONLY = { brain: null, role: null, hub: true };

let h: Awaited<ReturnType<typeof hubHarness>>;
type Customer = Awaited<ReturnType<typeof h.customer>>;
let ajans: Customer;
let uretim: Customer;

beforeAll(async () => {
  h = await hubHarness();
  ajans = await h.customer("Örnek Ajans", 6);
  uretim = await h.customer("Örnek Üretim", 6);
});
afterAll(() => h.end());

const frameOf = (cookie: string, path = "/api/c/hub/frame", headers = {}) =>
  h.call(path, { cookie, headers });
const personOf = (c: Customer, i: number) => c.people[i] as HubPersonMade;

/** A company Brain and this person as a member of it, as a founder makes them. */
async function brainFor(name: string, email: string) {
  const made = await h.call("/api/brains", {
    method: "POST",
    body: { name: `${name} ${unique("b")}`, kind: "company", state: "customer" },
  });
  expect(made.status, made.text).toBe(201);
  const { slug } = (made.json as { brain: { slug: string } }).brain;
  await asOwner(
    `insert into member (brain_id, person_id, role)
     select b.id, p.id, 'member' from brain b, person p where b.slug = $1 and p.email = $2`,
    [slug, email],
    true,
  );
  return slug;
}

describe("a person without a Brain", () => {
  it("comes in through the link, the code to that address and nothing else, and later by the address alone", async () => {
    const c = await h.customer("Örnek İlk");
    const { id, email, name } = c.first;
    const invited = await h.press(c.short, "invite", { person_id: id, hub: true, panel: false });
    expect(invited.status, invited.text).toBe(201);
    expect(hubInviteReply.parse(invited.json).mail).toBe("sent");
    const token = h.linkTo(email);
    const link = () => h.call(`/api/c/invitations/${token}`);
    expect(invitationReply.parse((await link()).json)).toEqual({
      state: "open",
      brain: { name: "Örnek İlk" },
    });
    // Without the link's token the address is an unknown one: the same answer, and no mail.
    expect(await h.codeFor(`${unique()}@ornek.example`, token)).toBe("");
    const code = await h.codeFor(email, token);
    const wrong = await h.signIn(email, code === "000000" ? "000001" : "000000");
    expect([wrong.status, wrong.json]).toEqual([403, { error: "wrong_code" }]);
    const reply = await h.signIn(email, code);
    expect([reply.status, reply.json]).toEqual([200, HUB_ONLY]);
    const cookie = cookieFrom(reply.setCookie) as string;

    expect((await h.call("/api/c/session", { cookie })).json).toEqual(HUB_ONLY);
    const frame = await frameOf(cookie);
    expect(frame.status, frame.text).toBe(200);
    expect(hubFrame.parse(frame.json)).toEqual({
      today: expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
      time_zone: "Europe/Istanbul",
      company: { name: "Örnek İlk", mark: null, first_day: "2026-09-14" },
      me: { id, name, title: "Genel müdür", side: "theirs", address_as: "Örnek Hanım" },
      sides: { work: null, hub: { waits: 0 }, panel: null },
    });
    const settings = await asOwner<{ opened: boolean }>(
      "select opened_on is not null as opened from hub_settings where customer_id = $1",
      [c.id],
      true,
    );
    expect(settings).toEqual([{ opened: true }]);

    // The link is used up, the address is not.
    expect((await link()).json).toEqual({ state: "used", brain: null });
    await h.forgetCodes(email);
    const again = await h.signIn(email, await h.codeFor(email));
    expect([again.status, again.json]).toEqual([200, HUB_ONLY]);
  });

  it("gets nothing of the dashboard, whatever they ask for", async () => {
    const cookie = await h.walkIn(ajans.short, personOf(ajans, 0));
    for (const path of ["/api/c/me", "/api/c/brains", "/api/c/brains/ornek", "/api/c/people"]) {
      const reply = await h.call(path, { cookie });
      expect([path, reply.status, reply.json]).toEqual([path, 403, { error: "no_access" }]);
    }
  });

  it("is told of a closed door only with the right code: an invitation taken back after it was sent", async () => {
    const c = await h.customer("Örnek Geri");
    const { id, email } = c.first;
    await h.press(c.short, "invite", { person_id: id, hub: true, panel: false });
    const code = await h.codeFor(email, h.linkTo(email));
    expect((await h.press(c.short, "take-back", { person_id: id })).json).toEqual({ ok: true });
    const reply = await h.signIn(email, code);
    expect([reply.status, reply.json]).toEqual([410, { error: "invitation_closed" }]);
    expect((await h.press(c.short, "take-back", { person_id: id })).status).toBe(404);
    const link = await h.call(`/api/c/invitations/${h.linkTo(email)}`);
    expect(link.json).toEqual({ state: "closed", brain: null });
  });
});

describe("both sides from one session", () => {
  const both = { hub: true, panel: true };

  it("a person with both rights and a Brain has both; the hub says what stands in the panel", async () => {
    const person = personOf(ajans, 1);
    await h.walkIn(ajans.short, person, both);
    const slug = await brainFor("Örnek Ajans", person.email);
    await h.forgetCodes(person.email);
    const reply = await h.signIn(person.email, await h.codeFor(person.email));
    const cookie = cookieFrom(reply.setCookie) as string;
    const place = customerPlaceReply.parse(reply.json);
    expect(place).toMatchObject({ brain: { slug }, role: "member", hub: true });
    expect((await h.call("/api/c/session", { cookie })).json).toEqual(reply.json);
    expect((await h.call(`/api/c/brains/${slug}`, { cookie })).status).toBe(200);
    const frame = hubFrame.parse((await frameOf(cookie)).json);
    expect(frame.sides).toEqual({ work: null, hub: { waits: 0 }, panel: { waits: 0 } });
  });

  it("the right to the panel shows nothing before there is something in it", async () => {
    const cookie = await h.walkIn(ajans.short, personOf(ajans, 2), both);
    const frame = hubFrame.parse((await frameOf(cookie)).json);
    expect(frame.sides.panel).toBeNull();
    expect((await h.call("/api/c/session", { cookie })).json).toEqual(HUB_ONLY);
  });

  it("the hub alone keeps the panel shut, also for a member of a Brain", async () => {
    const person = personOf(ajans, 3);
    const cookie = await h.walkIn(ajans.short, person);
    const slug = await brainFor("Örnek Ajans", person.email);
    expect((await h.call("/api/c/session", { cookie })).json).toEqual(HUB_ONLY);
    const asked = await h.call(`/api/c/brains/${slug}`, { cookie });
    expect([asked.status, asked.json]).toEqual([403, { error: "no_access" }]);
    expect(hubFrame.parse((await frameOf(cookie)).json).sides.panel).toBeNull();
  });

  it("the panel alone keeps the hub shut", async () => {
    const person = personOf(ajans, 4);
    await h.press(ajans.short, "invite", { person_id: person.id, hub: false, panel: true });
    // Nothing in the panel yet: the right code, and no empty page.
    const early = await h.signIn(
      person.email,
      await h.codeFor(person.email, h.linkTo(person.email)),
    );
    expect([early.status, early.json, early.setCookie]).toEqual([
      403,
      { error: "no_access" },
      null,
    ]);
    const slug = await brainFor("Örnek Ajans", person.email);
    await h.forgetCodes(person.email);
    const reply = await h.signIn(person.email, await h.codeFor(person.email));
    expect(reply.json).toEqual({
      brain: { slug, name: expect.any(String) },
      role: "member",
    });
    const cookie = cookieFrom(reply.setCookie) as string;
    expect((await h.call(`/api/c/brains/${slug}`, { cookie })).status).toBe(200);
    const frame = await frameOf(cookie);
    expect([frame.status, frame.json]).toEqual([403, { error: "not_open" }]);
  });
});

describe("a hub that is not open", () => {
  it("answers 401 without a sign-in, after the session ended, and to a person switched off", async () => {
    const out = await h.call("/api/c/hub/frame");
    expect([out.status, out.json]).toEqual([401, { error: "not_signed_in" }]);
    const c = await h.customer("Örnek Kapalı", 2);
    const left = await h.walkIn(c.short, personOf(c, 0));
    await h.call("/api/c/sign-out", { method: "POST", cookie: left });
    const off = await h.walkIn(c.short, personOf(c, 1));
    await asOwner("update person set disabled_at = now() where email = $1", [personOf(c, 1).email]);
    for (const cookie of [left, off]) {
      const reply = await frameOf(cookie);
      expect([reply.status, reply.json]).toEqual([401, { error: "not_signed_in" }]);
    }
  });

  it("a founder ends an access: every session of it is over, and no code goes to the address", async () => {
    const c = await h.customer("Örnek Biten", 2);
    const cookie = await h.walkIn(c.short, c.first);
    const other = await h.walkIn(c.short, personOf(c, 1));
    const end = () => h.press(c.short, "end-access", { person_id: c.first.id });
    expect((await end()).json).toEqual({ ok: true });
    expect((await end()).status).toBe(404);
    expect((await frameOf(cookie)).status).toBe(401);
    expect((await frameOf(other)).status).toBe(200);
    await h.forgetCodes(c.first.email);
    expect(await h.codeFor(c.first.email)).toBe("");
  });

  it("an end opens nothing: the hub alone, a Brain beside it, and then the access ends or the last day passes", async () => {
    const c = await h.customer("Örnek Son", 2);
    for (const [person, over] of [
      [c.first, () => h.press(c.short, "end-access", { person_id: c.first.id })],
      [personOf(c, 1), () => h.gone(c.id, personOf(c, 1).id)],
    ] as const) {
      const cookie = await h.walkIn(c.short, person);
      const slug = await brainFor("Örnek Son", person.email);
      // A code that is on its way when the access ends opens nothing either.
      await h.forgetCodes(person.email);
      const late = await h.codeFor(person.email);
      expect(late).toMatch(/^\d{6}$/);
      await over();
      const reply = await h.signIn(person.email, late);
      expect([reply.status, reply.json, reply.setCookie]).toEqual([
        403,
        { error: "no_access" },
        null,
      ]);
      await h.forgetCodes(person.email);
      expect(await h.codeFor(person.email)).toBe("");
      // The page they still have open: neither side answers, and the Brain is not named.
      expect((await frameOf(cookie)).status).toBeGreaterThan(400);
      const asked = await h.call(`/api/c/brains/${slug}`, { cookie });
      expect(asked.status).toBeGreaterThan(400);
      const session = await h.call("/api/c/session", { cookie });
      expect(session.status).toBeGreaterThan(400);
      expect(session.text + asked.text).not.toContain(slug);
    }
  });

  it("without its database account it answers 500 and says so, and the rest of the door works", async () => {
    const bare = harness(devSettings(`${unique()}@example.com`), {
      clock: new TestClock(Date.now()),
      hubDb: undefined,
    });
    const cookie = await h.walkIn(ajans.short, personOf(ajans, 5));
    const frame = await bare.call("/api/c/hub/frame", { cookie });
    expect([frame.status, frame.json]).toEqual([500, { error: "server_error" }]);
    expect(bare.logs.join("\n")).toContain("no hub pool");
    expect((await bare.call("/api/c/session", { cookie })).json).toEqual(HUB_ONLY);
    await bare.end();
  });
});

describe("our side's three calls", () => {
  const sides = { hub: true, panel: false };

  it("are a founder's: an engineer is refused, and a customer's cookie never reaches them", async () => {
    const email = `${unique("ornek-muhendis")}@example.com`;
    await addPerson(h.data, { email, role: "engineer" });
    const engineer = harness(devSettings(email), { clock: new TestClock(Date.now()) });
    const body = { person_id: uretim.first.id };
    for (const [act, sent] of [
      ["invite", { ...body, ...sides }],
      ["take-back", body],
      ["end-access", body],
    ] as const) {
      const path = `/customers/${uretim.short}/hub/${act}`;
      const reply = await engineer.call(`/api${path}`, { method: "POST", body: sent });
      expect([reply.status, reply.json]).toEqual([403, { error: "not_allowed" }]);
      expect((await h.call(`/api/c${path}`, { method: "POST", body: sent })).status).toBe(401);
    }
    await engineer.end();
  });

  it("say why an invitation is not made", async () => {
    const c = await h.customer("Örnek Ret", 3);
    const [a, b, d] = [personOf(c, 0), personOf(c, 1), personOf(c, 2)];
    const invite = async (id: string, short = c.short, more: object = sides) => {
      const reply = await h.press(short, "invite", { person_id: id, ...more });
      return [reply.status, (reply.json as { error?: string }).error];
    };
    expect(await invite(a.id, "ornek-yok")).toEqual([404, "not_found"]);
    // Another customer's person is as unknown as one that is nowhere.
    expect(await invite(uretim.first.id)).toEqual([404, "not_found"]);
    expect(await invite("00000000-0000-4000-8000-000000000001")).toEqual([404, "not_found"]);
    expect(await invite(a.id, c.short, { hub: false, panel: false })).toEqual([400, "bad_request"]);
    expect(await invite(a.id)).toEqual([201, undefined]);
    expect(await invite(a.id)).toEqual([409, "already_invited"]);
    await h.press(c.short, "take-back", { person_id: a.id });
    await h.walkIn(c.short, a);
    expect(await invite(a.id)).toEqual([409, "signs_in_already"]);
    await h.setEmail(c.id, b.id, null);
    expect(await invite(b.id)).toEqual([409, "no_address"]);
    await h.setEmail(c.id, d.id, h.founder.email);
    expect(await invite(d.id)).toEqual([409, "not_a_customer"]);
  });

  it("write who pressed: the customer's log and the audit", async () => {
    const c = await h.customer("Örnek Defter");
    await h.walkIn(c.short, c.first);
    await h.press(c.short, "end-access", { person_id: c.first.id });
    const log = await asOwner<{ line: string }>(
      `select concat_ws(' ', who, object, result) as line from customer_log
        where customer_id = $1 and object in ('access', 'invitation') order by at, id`,
      [c.id],
      true,
    );
    const ours = `ours:${h.founder.id}`;
    expect(log.map((l) => l.line).sort()).toEqual(
      [
        `${ours} invitation open`,
        "rule:sign_in access hub",
        "rule:sign_in invitation used",
        `${ours} access ended`,
      ].sort(),
    );
    const audit = await asOwner<{ action: string }>(
      "select action from audit where detail ->> 'customer_id' = $1 order by at, id",
      [c.id],
    );
    expect(audit.map((a) => a.action).sort()).toEqual(["hub.end_access", "hub.invite", "hub.join"]);
  });
});

describe("a last day", () => {
  it("ends at midnight where the customer is, for every read and act at once", async () => {
    const c = await h.customer("Örnek Son Gün");
    const cookie = await h.walkIn(c.short, c.first);
    // In Kiritimati it is always a later day than twelve hours west of Greenwich, at any hour this runs.
    const ours = (sql: string, values: unknown[]) =>
      inCustomer(h.pool, c.id, `ours:${h.founder.id}`, (tx) => tx.query(sql, values));
    const move = (zone: string) =>
      ours("update customer set time_zone = $2 where id = $1", [c.id, zone]);
    await ours(
      "update customer_person set active_until = customer_day('Etc/GMT+12') where id = $1",
      [c.first.id],
    );
    const every = async () => {
      const replies = await Promise.all([
        ...["frame", "home", "plan", "people", "meetings"].map((path) =>
          h.call(`/api/c/hub/${path}`, { cookie }),
        ),
        h.call("/api/c/hub/acts/send_request", {
          method: "POST",
          body: { kind: "ask", title: "Örnek son" },
          cookie,
        }),
      ]);
      return [...new Set(replies.map((r) => r.status))];
    };
    await move("Etc/GMT+12");
    expect(await every()).toEqual([200]);
    await move("Pacific/Kiritimati");
    expect(await every()).toEqual([403]);
  });
});

describe("two customers in one database", () => {
  it("each session reads its own, whatever the address, the body or a header says, and twenty at once on few connections", async () => {
    const a = await h.walkIn(uretim.short, personOf(uretim, 1));
    const other = await h.customer("Örnek Başka");
    const b = await h.walkIn(other.short, other.first);
    const nameOf = async (cookie: string, path?: string, headers?: Record<string, string>) =>
      hubFrame.parse((await frameOf(cookie, path, headers)).json).company.name;
    expect(await nameOf(a, `/api/c/hub/frame?customer=${other.id}&short=${other.short}`)).toBe(
      "Örnek Üretim",
    );
    expect(await nameOf(a, undefined, { "x-customer": other.id, "hq.session": other.id })).toBe(
      "Örnek Üretim",
    );
    const missing = await frameOf(a, `/api/c/hub/${other.short}/frame`);
    expect([missing.status, missing.json]).toEqual([404, { error: "not_found" }]);
    const names = await Promise.all(
      Array.from({ length: 20 }, (_, i) => nameOf(i % 2 === 0 ? a : b)),
    );
    expect(names).toEqual(
      Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? "Örnek Üretim" : "Örnek Başka")),
    );
  });
});
