// Task C2.3: the seats of a package (0038) hold at the door, not only on the screen. A Sahip and a founder invite
// against the same count: the Brain's open members and its open invitations. Past the seats both are refused with
// one line, and the refusal comes before the address is looked at: the same for any address. Örnek data only.

import { brainPeopleReply, customerSignInReply, inviteReply, newBrainReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FakeMail } from "../../src/mail/index.js";
import { devSettings, TestClock } from "../support/platform.js";
import { addPerson, asOwner, cookieFrom, harness, unique } from "./support.js";

const founderEmail = `${unique("ornek-kurucu")}@example.com`;
const mail = new FakeMail();
const engineerEmail = `${unique("ornek-muhendis")}@example.com`;
let h: ReturnType<typeof harness>;
let eng: ReturnType<typeof harness>;

const sentTo = (to: string) => mail.sent.filter((m) => m.to === to);
const tokenIn = (text: string) => /\/c\/davet\/([A-Za-z0-9_-]{43})/.exec(text)?.[1] ?? "";
const codeIn = (text: string) => /Giriş kodunuz: (\d{6})/.exec(text)?.[1] ?? "";

async function brain(name: string, seats: number | null) {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name, kind: "company", state: "customer" },
  });
  expect(reply.status).toBe(201);
  const made = newBrainReply.parse(reply.json).brain;
  const put = await h.call(`/api/brains/${made.slug}/package`, {
    method: "PUT",
    body: { month_usd: 10, storage_bytes: 1024 ** 3, seats },
  });
  expect(put.status, put.text).toBe(200);
  return { id: made.id, slug: made.slug };
}

const founderInvites = (slug: string, email: string, role: "owner" | "member" = "member") =>
  h.call(`/api/brains/${slug}/invitations`, { method: "POST", body: { email, role } });

const sahipInvites = (cookie: string, email: string) =>
  h.call("/api/c/invitations", { method: "POST", body: { email }, cookie });

/** Waits for the mail that goes after the reply. */
async function mailTo(to: string) {
  for (let i = 0; i < 100 && sentTo(to).length === 0; i++) {
    await new Promise((r) => setTimeout(r, 20));
  }
  expect(sentTo(to).length, `a mail to ${to}`).toBeGreaterThan(0);
}

/** The founder's invitation as Sahip, the code, the sign-in: the Sahip's cookie. */
async function sahipOf(slug: string) {
  const email = `${unique("ornek-sahip")}@ornek.example`;
  const reply = await founderInvites(slug, email, "owner");
  expect(reply.status, reply.text).toBe(201);
  const token = tokenIn(sentTo(email).at(-1)?.text ?? "");
  expect(
    (await h.call("/api/c/code", { method: "POST", body: { email, invitation: token } })).status,
  ).toBe(200);
  const signed = await h.call("/api/c/sign-in", {
    method: "POST",
    body: { email, code: codeIn(sentTo(email).at(-1)?.text ?? "") },
  });
  expect(customerSignInReply.parse(signed.json).role).toBe("owner");
  return cookieFrom(signed.setCookie) as string;
}

const invitationsOf = (brainId: string) =>
  asOwner<{ email: string }>(
    "select email from invitation where brain_id = $1 order by created_at",
    [brainId],
  );

beforeAll(async () => {
  h = harness(devSettings(founderEmail), { clock: new TestClock(Date.now()), mail });
  await addPerson(h.data, { email: founderEmail, name: "Örnek Kurucu", role: "founder" });
  eng = harness(devSettings(engineerEmail), { mail });
  await addPerson(h.data, { email: engineerEmail, name: "Örnek Mühendis", role: "engineer" });
});

afterAll(async () => {
  await Promise.all([h.end(), eng.end()]);
});

describe("the seats of the package", () => {
  it("let the Sahip fill them, then refuse the next person with one line, at both doors", async () => {
    const b = await brain(`Örnek Koltuk ${unique("a")}`, 3);
    const cookie = await sahipOf(b.slug);
    // The Sahip is one seat; two colleagues take the other two.
    const first = `${unique("ornek-bir")}@ornek.example`;
    const second = `${unique("ornek-iki")}@ornek.example`;
    expect((await sahipInvites(cookie, first)).status).toBe(201);
    expect((await sahipInvites(cookie, second)).status).toBe(201);
    await mailTo(second);

    // The fourth person: refused by the service, at the Sahip's door and at ours.
    const third = `${unique("ornek-uc")}@ornek.example`;
    const refused = await sahipInvites(cookie, third);
    expect([refused.status, refused.json]).toEqual([409, { error: "no_seat", seats: 3 }]);
    const ours = await founderInvites(b.slug, third);
    expect([ours.status, ours.json]).toEqual([409, { error: "no_seat", seats: 3 }]);
    expect((await invitationsOf(b.id)).map((r) => r.email)).not.toContain(third);
    expect(sentTo(third)).toEqual([]);
  });

  it("refuse before the address is looked at: one of us, a guest and nobody get the same answer", async () => {
    const b = await brain(`Örnek Dolu ${unique("b")}`, 1);
    const cookie = await sahipOf(b.slug);
    const guest = `${unique("ornek-misafir")}@ornek.example`;
    await addPerson(h.data, { email: guest, name: "Örnek Misafir", role: "guest" });
    const replies = [];
    for (const email of [founderEmail, guest, `${unique("ornek-hic")}@ornek.example`]) {
      replies.push(await sahipInvites(cookie, email));
    }
    for (const r of replies)
      expect([r.status, r.text]).toEqual([409, '{"error":"no_seat","seats":1}']);
  });

  it("count open invitations, not used, revoked or run out ones: a revoked one frees its seat", async () => {
    const b = await brain(`Örnek Geri ${unique("c")}`, 2);
    const cookie = await sahipOf(b.slug);
    const first = `${unique("ornek-bir")}@ornek.example`;
    expect((await sahipInvites(cookie, first)).status).toBe(201);
    const next = `${unique("ornek-sonra")}@ornek.example`;
    expect((await sahipInvites(cookie, next)).status).toBe(409);
    const founder = await asOwner<{ id: string }>("select id::text from person where email = $1", [
      founderEmail,
    ]);
    await asOwner(
      "update invitation set revoked_at = now(), revoked_by = $2 where brain_id = $1 and email = $3",
      [b.id, founder[0]?.id, first],
    );
    expect((await sahipInvites(cookie, next)).status).toBe(201);
  });

  it("set no limit when the package names no seats", async () => {
    const b = await brain(`Örnek Sınırsız ${unique("d")}`, null);
    const cookie = await sahipOf(b.slug);
    for (let i = 0; i < 6; i++) {
      expect((await sahipInvites(cookie, `${unique(`ornek-${i}`)}@ornek.example`)).status).toBe(
        201,
      );
    }
  });

  it("hold when two invitations come at the same moment: the last seat is taken once", async () => {
    const b = await brain(`Örnek Aynı An ${unique("e")}`, 2);
    await sahipOf(b.slug);
    const replies = await Promise.all(
      [0, 1, 2, 3].map((i) => founderInvites(b.slug, `${unique(`ornek-an-${i}`)}@ornek.example`)),
    );
    const made = replies.filter((r) => r.status === 201);
    expect(made.length).toBe(1);
    for (const r of made) inviteReply.parse(r.json);
    expect(replies.filter((r) => r.status === 409).length).toBe(3);
  });
});

describe("an Üye", () => {
  it("has no invitation to give, whatever the seats", async () => {
    const b = await brain(`Örnek Üye ${unique("f")}`, 5);
    const cookie = await sahipOf(b.slug);
    const colleague = `${unique("ornek-uye")}@ornek.example`;
    expect((await sahipInvites(cookie, colleague)).status).toBe(201);
    await mailTo(colleague);
    const token = tokenIn(sentTo(colleague).at(-1)?.text ?? "");
    await h.call("/api/c/code", { method: "POST", body: { email: colleague, invitation: token } });
    const signed = await h.call("/api/c/sign-in", {
      method: "POST",
      body: { email: colleague, code: codeIn(sentTo(colleague).at(-1)?.text ?? "") },
    });
    expect(customerSignInReply.parse(signed.json).role).toBe("member");
    const uye = cookieFrom(signed.setCookie) as string;
    const tried = await sahipInvites(uye, `${unique("ornek-yok")}@ornek.example`);
    expect([tried.status, tried.json]).toEqual([403, { error: "not_allowed" }]);
  });
});

describe("a held invitation (0066)", () => {
  it("takes a seat and looks to the Sahip exactly as a real one: the reply, the list, the count, the refusal", async () => {
    // Another Brain's member, a guest, one of us: each is held. A colleague who is nobody yet is real.
    const other = await brain(`Örnek Başka ${unique("h")}`, 5);
    const elsewhere = `${unique("ornek-baska")}@ornek.example`;
    expect((await founderInvites(other.slug, elsewhere)).status).toBe(201);
    const token = tokenIn(sentTo(elsewhere).at(-1)?.text ?? "");
    await h.call("/api/c/code", { method: "POST", body: { email: elsewhere, invitation: token } });
    await h.call("/api/c/sign-in", {
      method: "POST",
      body: { email: elsewhere, code: codeIn(sentTo(elsewhere).at(-1)?.text ?? "") },
    });
    const guest = `${unique("ornek-misafir")}@ornek.example`;
    await addPerson(h.data, { email: guest, name: "Örnek Misafir", role: "guest" });
    const colleague = `${unique("ornek-yeni")}@ornek.example`;

    const b = await brain(`Örnek Tutulan ${unique("h")}`, 4);
    const cookie = await sahipOf(b.slug);
    const before = new Map([elsewhere, guest, founderEmail].map((e) => [e, sentTo(e).length]));
    const replies = [];
    for (const email of [elsewhere, colleague]) replies.push(await sahipInvites(cookie, email));
    expect(replies.map((r) => [r.status, r.text])).toEqual([
      [201, '{"ok":true}'],
      [201, '{"ok":true}'],
    ]);
    await mailTo(colleague);

    // The list: both lines the same shape, nothing that tells them apart.
    const list = await h.call("/api/c/people", { cookie });
    expect(list.status, list.text).toBe(200);
    const people = brainPeopleReply.parse(list.json);
    expect(people.seats).toBe(4);
    const invited = people.people.filter((p) => p.state === "invited");
    expect(invited.map((p) => p.email)).toEqual([elsewhere, colleague]);
    const shape = (p: (typeof invited)[number]) =>
      JSON.stringify({ ...p, email: "", expires_at: typeof p.expires_at });
    expect(shape(invited[0] as (typeof invited)[number])).toBe(
      shape(invited[1] as (typeof invited)[number]),
    );
    expect(list.text).not.toContain("held");

    // Sahip + 2 invited = 3 of 4. A guest fills the last seat (held); then everyone is refused alike.
    expect((await sahipInvites(cookie, guest)).text).toBe('{"ok":true}');
    for (const email of [founderEmail, `${unique("ornek-son")}@ornek.example`]) {
      const r = await sahipInvites(cookie, email);
      expect([r.status, r.text]).toEqual([409, '{"error":"no_seat","seats":4}']);
    }
    // No mail went to a held address, and none of them can get a code.
    for (const email of [elsewhere, guest, founderEmail])
      expect(sentTo(email).length).toBe(before.get(email));
    const held = await asOwner<{ email: string; held: boolean }>(
      "select email, held from invitation where brain_id = $1 and used_at is null order by created_at",
      [b.id],
    );
    expect(held.map((r) => r.held)).toEqual([true, false, true]);
    const guestCode = await asOwner<{ made: boolean }>(
      `select sign_in_code_new($1, encode(sha256('h'::bytea), 'hex'),
              (select token_sha256 from invitation where brain_id = $2 and email = $1)) is not null as made`,
      [guest, b.id],
    );
    expect(guestCode[0]?.made).toBe(false);
  });

  it("can never be used, nor made by hand", async () => {
    const b = await brain(`Örnek Elle ${unique("h")}`, 5);
    const cookie = await sahipOf(b.slug);
    const guest = `${unique("ornek-misafir")}@ornek.example`;
    await addPerson(h.data, { email: guest, name: "Örnek Misafir", role: "guest" });
    await sahipInvites(cookie, guest);
    const ids = await asOwner<{ id: string }>(
      "select id from invitation where brain_id = $1 and email = $2",
      [b.id, guest],
    );
    await expect(
      asOwner(
        "update invitation set used_at = now(), member_id = (select id from member where brain_id = $2 limit 1) where id = $1",
        [ids[0]?.id, b.id],
      ),
    ).rejects.toThrow(/held invitation is never used|makes the membership/);
    await expect(
      asOwner("update invitation set held = false where id = $1", [ids[0]?.id]),
    ).rejects.toThrow(/keeps what it was sent with/);
  });
});

describe("one open invitation per address in a Brain", () => {
  it("a second one is nothing for the Sahip (the same reply, no seat) and already_invited for a founder", async () => {
    const b = await brain(`Örnek Bir Kez ${unique("o")}`, 5);
    const cookie = await sahipOf(b.slug);
    const colleague = `${unique("ornek-iki")}@ornek.example`;
    expect((await sahipInvites(cookie, colleague)).status).toBe(201);
    const again = await sahipInvites(cookie, colleague);
    expect([again.status, again.text]).toEqual([201, '{"ok":true}']);
    const ours = await founderInvites(b.slug, colleague);
    expect([ours.status, ours.json]).toEqual([409, { error: "already_invited" }]);
    expect((await invitationsOf(b.id)).filter((r) => r.email === colleague)).toHaveLength(1);
    const people = brainPeopleReply.parse((await h.call("/api/c/people", { cookie })).json);
    expect(people.people).toHaveLength(2);
  });

  it("an invitation that only ran out is closed by the next one of its address", async () => {
    const b = await brain(`Örnek Süre ${unique("o")}`, 5);
    const email = `${unique("ornek-gec")}@ornek.example`;
    // Written 8 days ago by the founder's own open session, so it ran out yesterday.
    expect((await founderInvites(b.slug, `${unique("ornek-once")}@ornek.example`)).status).toBe(
      201,
    );
    await asOwner(
      `insert into invitation (brain_id, email, role, token_sha256, invited_by, session_id, created_at, expires_at)
       select $1, $2::text, 'member', encode(sha256(convert_to($2::text, 'UTF8')), 'hex'), i.invited_by, i.session_id,
              now() - interval '8 days', now() - interval '1 day'
         from invitation i where i.brain_id = $1 limit 1`,
      [b.id, email],
    );
    expect((await founderInvites(b.slug, email)).status).toBe(201);
    const open = await asOwner<{ open: number }>(
      "select count(*)::int as open from invitation where brain_id = $1 and email = $2 and revoked_at is null",
      [b.id, email],
    );
    expect(open[0]?.open).toBe(1);
  });
});

describe("a joined person", () => {
  it("is one seat, once: their used invitation counts no more", async () => {
    const b = await brain(`Örnek Katılan ${unique("j")}`, 2);
    const cookie = await sahipOf(b.slug);
    const people = brainPeopleReply.parse((await h.call("/api/c/people", { cookie })).json);
    expect(people.people.map((p) => p.state)).toEqual(["joined"]);
    expect(people.people[0]?.role).toBe("owner");
    expect((await sahipInvites(cookie, `${unique("ornek-iki")}@ornek.example`)).status).toBe(201);
    const third = await sahipInvites(cookie, `${unique("ornek-uc")}@ornek.example`);
    expect([third.status, third.json]).toEqual([409, { error: "no_seat", seats: 2 }]);
  });
});

describe("Kişiler on our side", () => {
  it("lists a Brain's people for a founder, and is not for an engineer", async () => {
    const b = await brain(`Örnek Kişiler ${unique("k")}`, 3);
    await sahipOf(b.slug);
    const list = await h.call(`/api/brains/${b.slug}/people`);
    expect(list.status, list.text).toBe(200);
    expect(brainPeopleReply.parse(list.json).seats).toBe(3);
    const theirs = await eng.call(`/api/brains/${b.slug}/people`);
    expect([theirs.status, theirs.json]).toEqual([403, { error: "not_allowed" }]);
    const invite = await eng.call(`/api/brains/${b.slug}/invitations`, {
      method: "POST",
      body: { email: `${unique("ornek-x")}@ornek.example`, role: "member" },
    });
    expect(invite.status).toBe(403);
  });

  it("sending again that is refused answers the 409 and leaves the old invitation open", async () => {
    const b = await brain(`Örnek Ret ${unique("k")}`, 3);
    const email = `${unique("ornek-sonra")}@ornek.example`;
    const first = inviteReply.parse((await founderInvites(b.slug, email)).json);
    // Since the invitation, the address became a guest's.
    await addPerson(h.data, { email, name: "Örnek Misafir", role: "guest" });
    const again = await h.call(`/api/brains/${b.slug}/invitations/${first.invitation.id}/again`, {
      method: "POST",
    });
    expect([again.status, again.json]).toEqual([409, { error: "not_a_customer" }]);
    const rows = await asOwner<{ open: boolean }>(
      "select revoked_at is null as open from invitation where brain_id = $1",
      [b.id],
    );
    expect(rows.map((r) => r.open)).toEqual([true]);
  });

  it("sends an invitation again: the old one is revoked, a new one goes, the seat is the same", async () => {
    const b = await brain(`Örnek Yeniden ${unique("k")}`, 1);
    const email = `${unique("ornek-yeniden")}@ornek.example`;
    const first = inviteReply.parse((await founderInvites(b.slug, email)).json);
    const again = await h.call(`/api/brains/${b.slug}/invitations/${first.invitation.id}/again`, {
      method: "POST",
    });
    expect(again.status, again.text).toBe(201);
    const second = inviteReply.parse(again.json);
    expect(second.invitation.id).not.toBe(first.invitation.id);
    expect(second.invitation.email).toBe(email);
    expect(sentTo(email)).toHaveLength(2);
    const rows = await asOwner<{ open: boolean }>(
      "select revoked_at is null as open from invitation where brain_id = $1 order by created_at",
      [b.id],
    );
    expect(rows.map((r) => r.open)).toEqual([false, true]);
    const gone = await h.call(`/api/brains/${b.slug}/invitations/${first.invitation.id}/again`, {
      method: "POST",
    });
    expect(gone.status).toBe(404);
  });
});
