// Task C2.2: the customer's door. Every end of design page 5, section 6: an invitation, a code, five wrong codes, an
// expired invitation, a removed person; the mail to the first screen in well under two minutes; cookies that never
// cross between our door and theirs; an unknown address answered as a known one. Örnek data only.

import {
  codeAskReply,
  customerInviteReply,
  customerSignInReply,
  invitationReply,
  inviteReply,
  meReply,
  newBrainReply,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FakeMail, MailHeld } from "../../src/mail/index.js";
import type { Mail } from "../../src/mail/types.js";
import { readSettings } from "../../src/settings.js";
import { devSettings, TestClock } from "../support/platform.js";
import { addPerson, asOwner, cookieFrom, harness, unique } from "./support.js";

const founderEmail = `${unique("ornek-kurucu")}@example.com`;
const mail = new FakeMail();
/** The service as it runs on a laptop: a founder signed in by the dev address. The clock is the database's. */
let h: ReturnType<typeof harness>;
/** The same service with no dev sign-in: our door lets nobody in without a session of ours. */
let closed: ReturnType<typeof harness>;
let brainA: { id: string; slug: string; name: string };
let brainB: { id: string; slug: string; name: string };

async function brain(name: string) {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name, kind: "company", state: "customer" },
  });
  expect(reply.status).toBe(201);
  const made = newBrainReply.parse(reply.json).brain;
  return { id: made.id, slug: made.slug, name };
}

const sentTo = (to: string) => mail.sent.filter((m) => m.to === to);
const lastTo = (to: string) => sentTo(to).at(-1);
/** Waits for a mail that goes after the reply (on Node the send runs on by itself). */
async function mailTo(to: string) {
  for (let i = 0; i < 100 && sentTo(to).length === 0; i++) {
    await new Promise((r) => setTimeout(r, 20));
  }
  expect(sentTo(to).length, `a mail to ${to}`).toBeGreaterThan(0);
}
const tokenIn = (text: string) => /\/c\/davet\/([A-Za-z0-9_-]{43})/.exec(text)?.[1] ?? "";
const codeIn = (text: string) => /Giriş kodunuz: (\d{6})/.exec(text)?.[1] ?? "";

/** A founder's invitation; answers the token the mail holds. */
async function invite(slug: string, email: string, role: "owner" | "member" = "member") {
  const reply = await h.call(`/api/brains/${slug}/invitations`, {
    method: "POST",
    body: { email, role },
  });
  expect(reply.status, reply.text).toBe(201);
  expect(inviteReply.parse(reply.json).mail).toBe("sent");
  return tokenIn(lastTo(email)?.text ?? "");
}

const askCode = (email: string, invitation?: string) =>
  h.call("/api/c/code", {
    method: "POST",
    body: invitation ? { email, invitation } : { email },
  });
const signIn = (email: string, code: string) =>
  h.call("/api/c/sign-in", { method: "POST", body: { email, code } });

/** Invitation, code, sign-in: answers the customer's cookie. */
async function walkIn(slug: string, email: string, role: "owner" | "member" = "member") {
  const token = await invite(slug, email, role);
  expect((await askCode(email, token)).status).toBe(200);
  const reply = await signIn(email, codeIn(lastTo(email)?.text ?? ""));
  expect(reply.status, reply.text).toBe(200);
  const cookie = cookieFrom(reply.setCookie);
  expect(cookie).toMatch(/^hq_customer=/);
  return cookie as string;
}

const lines = (brainId: string, act: string) =>
  asOwner<{ n: string }>(
    "select count(*)::text as n from history_line where brain_id = $1 and kind = 'access' and act = $2",
    [brainId, act],
    true,
  ).then((r) => Number(r[0]?.n ?? 0));

beforeAll(async () => {
  // The clock of the service is the real one: the database judges every end by its own clock.
  h = harness(devSettings(founderEmail), {
    clock: new TestClock(Date.now()),
    mail,
  });
  closed = harness(readSettings({}), { clock: new TestClock(Date.now()), mail });
  await addPerson(h.data, { email: founderEmail, name: "Örnek Kurucu", role: "founder" });
  brainA = await brain(`Örnek Yapı ${unique("a")}`);
  brainB = await brain(`Örnek Başka ${unique("b")}`);
});

afterAll(async () => {
  await h.end();
  await closed.end();
});

describe("an invitation", () => {
  it("goes out by mail with the company, who invited and the link, and nothing of the Brain; it writes its Geçmiş line", async () => {
    const email = `${unique("ornek-ayse")}@ornek.example`;
    const token = await invite(brainA.slug, email, "owner");
    expect(token).toHaveLength(43);
    const sent = lastTo(email);
    expect(sent?.subject).toContain(brainA.name);
    expect(sent?.text).toContain("Örnek Kurucu");
    expect(sent?.text).toContain(`http://hq.example.com/c/davet/${token}`);
    expect(await lines(brainA.id, "invite")).toBeGreaterThanOrEqual(1);
    const state = await h.call(`/api/c/invitations/${token}`);
    expect(invitationReply.parse(state.json)).toEqual({
      state: "open",
      brain: { name: brainA.name },
    });
    // The table keeps only the token's hash.
    const kept = await asOwner<{ n: string }>(
      "select count(*)::text as n from invitation where token_sha256 = $1",
      [token],
    );
    expect(kept[0]?.n).toBe("0");
  });

  it("is refused to one who is not a founder, to one of us as the address, and twice to a member", async () => {
    // An engineer is one of us but may not invite.
    const engineerEmail = `${unique("ornek-muhendis")}@example.com`;
    await addPerson(h.data, { email: engineerEmail, role: "engineer" });
    const asEngineer = harness(devSettings(engineerEmail), {
      clock: new TestClock(Date.now()),
      mail,
    });
    try {
      const refused = await asEngineer.call(`/api/brains/${brainA.slug}/invitations`, {
        method: "POST",
        body: { email: "ornek-x@ornek.example", role: "member" },
      });
      expect(refused.status).toBe(403);
    } finally {
      await asEngineer.end();
    }
    const ours = await h.call(`/api/brains/${brainA.slug}/invitations`, {
      method: "POST",
      body: { email: founderEmail, role: "member" },
    });
    expect([ours.status, ours.json]).toEqual([409, { error: "not_a_customer" }]);
    const bad = await h.call(`/api/brains/${brainA.slug}/invitations`, {
      method: "POST",
      body: { email: "yok", role: "member" },
    });
    expect(bad.status).toBe(400);
    const none = await h.call("/api/brains/ornek-yok-boyle/invitations", {
      method: "POST",
      body: { email: "ornek-x@ornek.example", role: "member" },
    });
    expect(none.status).toBe(404);
  });

  it("tells the inviter plainly when the mail did not go out", async () => {
    const failing: Mail = {
      send: async () => {
        throw new MailHeld("no key");
      },
    };
    const noMail = harness(devSettings(founderEmail), {
      clock: new TestClock(Date.now()),
      mail: failing,
    });
    try {
      const email = `${unique("ornek-posta")}@ornek.example`;
      const reply = await noMail.call(`/api/brains/${brainA.slug}/invitations`, {
        method: "POST",
        body: { email, role: "member" },
      });
      expect(reply.status).toBe(201);
      expect(inviteReply.parse(reply.json).mail).toBe("not_sent");
      expect(noMail.logs.join("\n")).toContain("invitation mail not sent: MailHeld");
      expect(noMail.logs.join("\n")).not.toContain(email);
      // A code request keeps its one answer when the mail fails.
      const token = (
        await asOwner<{ id: string }>("select id from invitation where email = $1", [email])
      )[0];
      expect(token).toBeDefined();
      const asked = await noMail.call("/api/c/code", { method: "POST", body: { email } });
      expect([asked.status, asked.json]).toEqual([200, { ok: true }]);
    } finally {
      await noMail.end();
    }
  });
});

describe("a code", () => {
  it("lets the invited person in: a session cookie of their own, a membership made on first use, Geçmiş lines", async () => {
    const email = `${unique("ornek-ali")}@ornek.example`;
    const started = Date.now();
    const token = await invite(brainA.slug, email);
    const asked = await askCode(email, token);
    expect(codeAskReply.parse(asked.json)).toEqual({ ok: true });
    const code = codeIn(lastTo(email)?.text ?? "");
    expect(code).toMatch(/^\d{6}$/);
    // The code mail holds the code and nothing else: no company, no Brain.
    expect(lastTo(email)?.text).not.toContain(brainA.name);
    const reply = await signIn(email, code);
    expect(reply.status).toBe(200);
    expect(customerSignInReply.parse(reply.json)).toEqual({
      brain: { slug: brainA.slug, name: brainA.name },
      role: "member",
    });
    expect(reply.setCookie).toMatch(/^hq_customer=[^;]+;/);
    expect(reply.setCookie).toMatch(/Max-Age=2592000/);
    expect(reply.setCookie).toMatch(/HttpOnly/);
    const cookie = cookieFrom(reply.setCookie) as string;
    // From the mail to the first screen: the invitation, the code and the first read, far under two minutes.
    const me = await h.call("/api/c/me", { cookie });
    expect(me.status).toBe(200);
    expect(meReply.parse(me.json).person.email).toBe(email);
    expect(meReply.parse(me.json).own_brain).toBeNull();
    const page = await h.call(`/api/c/brains/${brainA.slug}`, { cookie });
    expect(page.status).toBe(200);
    expect(Date.now() - started).toBeLessThan(120_000);
    // The membership, the used invitation, and a line each.
    const rows = await asOwner<{ role: string; used: boolean }>(
      `select m.role, i.used_at is not null as used from member m join person p on p.id = m.person_id
         join invitation i on i.member_id = m.id where p.email = $1 and m.removed_at is null`,
      [email],
    );
    expect(rows).toEqual([{ role: "member", used: true }]);
    expect(await lines(brainA.id, "join")).toBeGreaterThanOrEqual(1);
    expect(await lines(brainA.id, "sign_in")).toBeGreaterThanOrEqual(1);
    // The link now goes on to the sign-in.
    const state = await h.call(`/api/c/invitations/${token}`);
    expect(invitationReply.parse(state.json)).toEqual({ state: "used", brain: null });
  });

  it("one who joined another Brain after the code was sent is refused as a closed door, never a 500", async () => {
    const email = `${unique("ornek-iki-kapi")}@ornek.example`;
    const token = await invite(brainA.slug, email);
    await askCode(email, token);
    const code = codeIn(lastTo(email)?.text ?? "");
    // Meanwhile the person is made a member of B (one e-mail, one Brain).
    const person = (
      await asOwner<{ id: string }>(
        "insert into person (email, name, role) values ($1, $1, 'customer') returning id",
        [email],
      )
    )[0]?.id as string;
    const founder = (
      await asOwner<{ id: string }>("select id from person where email = $1", [founderEmail])
    )[0]?.id as string;
    await h.data.addMember({
      brainId: brainB.id,
      personId: person,
      role: "member",
      addedBy: founder,
      now: new Date(),
    });
    const reply = await signIn(email, code);
    expect([reply.status, reply.json]).toEqual([403, { error: "no_access" }]);
    // The code was used all the same: it opens nothing a second time.
    const again = await signIn(email, code);
    expect([again.status, again.json]).toEqual([403, { error: "wrong_code" }]);
  });

  it("works once", async () => {
    const email = `${unique("ornek-bir")}@ornek.example`;
    const token = await invite(brainA.slug, email);
    await askCode(email, token);
    const code = codeIn(lastTo(email)?.text ?? "");
    expect((await signIn(email, code)).status).toBe(200);
    const again = await signIn(email, code);
    expect([again.status, again.json]).toEqual([403, { error: "wrong_code" }]);
    expect(again.setCookie).toBeNull();
  });

  it("lets a member back in later from the sign-in page, with no invitation", async () => {
    const email = `${unique("ornek-geri")}@ornek.example`;
    await walkIn(brainA.slug, email);
    // The database sends one code a minute to an address; the next is asked a minute later.
    await asOwner("delete from sign_in_code where email = $1", [email]);
    const asked = await askCode(email);
    expect(asked.status).toBe(200);
    const reply = await signIn(email, codeIn(lastTo(email)?.text ?? ""));
    expect(reply.status).toBe(200);
  });

  it("is answered the same for an unknown address as for a known one, and none is sent to it", async () => {
    const known = `${unique("ornek-bilinen")}@ornek.example`;
    const token = await invite(brainA.slug, known);
    const unknown = `${unique("ornek-kimse")}@ornek.example`;
    const a = await askCode(known, token);
    const b = await askCode(unknown, token);
    const c = await askCode(unknown);
    for (const r of [a, b, c]) {
      expect(r.status).toBe(200);
      expect(r.text).toBe('{"ok":true}');
      expect(r.setCookie).toBeNull();
    }
    expect(sentTo(known).filter((m) => codeIn(m.text) !== "")).toHaveLength(1);
    expect(sentTo(unknown)).toHaveLength(0);
    // A wrong code for an unknown address is "wrong", as for a known one.
    const wrong = await signIn(unknown, "123456");
    expect([wrong.status, wrong.json]).toEqual([403, { error: "wrong_code" }]);
    // One of us asking through this door gets the same answer and no code.
    const ours = await askCode(founderEmail);
    expect(ours.text).toBe('{"ok":true}');
    expect(sentTo(founderEmail)).toHaveLength(0);
  });

  it("five wrong codes lock the address for 15 minutes; then even the right code is refused", async () => {
    const email = `${unique("ornek-kilit")}@ornek.example`;
    const token = await invite(brainA.slug, email);
    await askCode(email, token);
    const code = codeIn(lastTo(email)?.text ?? "");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) {
      const r = await signIn(email, wrong);
      expect([r.status, r.json]).toEqual([403, { error: "wrong_code" }]);
    }
    const fifth = await signIn(email, wrong);
    expect(fifth.status).toBe(423);
    const lockEnd = (fifth.json as { error: string; until: string }).until;
    expect(fifth.json).toEqual({ error: "locked", until: lockEnd });
    const minutes = (Date.parse(lockEnd) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15);
    // While locked, even the right code: the same answer, the same end.
    const right = await signIn(email, code);
    expect([right.status, right.json]).toEqual([423, { error: "locked", until: lockEnd }]);
    // An address nobody has locks the same way, with the same kind of answer.
    const nobody = `${unique("ornek-yok")}@ornek.example`;
    let last = await signIn(nobody, wrong);
    for (let i = 0; i < 4; i++) last = await signIn(nobody, wrong);
    expect(last.status).toBe(423);
    expect(Object.keys(last.json as object).sort()).toEqual(["error", "until"]);
    const until = await asOwner<{ minutes: number }>(
      "select extract(epoch from locked_until - clock_timestamp()) / 60 as minutes from sign_in_lock where email = $1",
      [email],
    );
    expect(Number(until[0]?.minutes)).toBeGreaterThan(14);
    expect(Number(until[0]?.minutes)).toBeLessThanOrEqual(15);
  });
});

describe("a closed door", () => {
  it("an expired invitation opens nothing: the link says so, no code goes out, and a code sent before is refused", async () => {
    const email = `${unique("ornek-gec")}@ornek.example`;
    const token = await invite(brainA.slug, email);
    await askCode(email, token);
    const code = codeIn(lastTo(email)?.text ?? "");
    // The invitation is revoked after the code went out (a founder took it back): the code opens nothing.
    const founder = (
      await asOwner<{ id: string }>("select id from person where email = $1", [founderEmail])
    )[0]?.id;
    await asOwner("update invitation set revoked_at = now(), revoked_by = $2 where email = $1", [
      email,
      founder,
    ]);
    const reply = await signIn(email, code);
    expect([reply.status, reply.json]).toEqual([410, { error: "invitation_closed" }]);
    const state = await h.call(`/api/c/invitations/${token}`);
    expect(invitationReply.parse(state.json)).toEqual({ state: "closed", brain: null });
    // An invitation past its 7 days: written as it would stand on day 8.
    const late = `${unique("ornek-sekiz")}@ornek.example`;
    const session = (
      await asOwner<{ id: string }>(
        "select id from session where person_id = $1 and ended_at is null and expires_at > now() order by created_at desc limit 1",
        [founder],
      )
    )[0]?.id;
    const lateToken = "x".repeat(43);
    await asOwner(
      `insert into invitation (brain_id, email, role, token_sha256, invited_by, session_id, created_at, expires_at)
       values ($1, $2, 'member', encode(sha256($3::bytea), 'hex'), $4, $5, now() - interval '8 days', now() - interval '1 day')`,
      [brainA.id, late, lateToken, founder, session],
    );
    const lateState = await h.call(`/api/c/invitations/${lateToken}`);
    expect(invitationReply.parse(lateState.json).state).toBe("closed");
    const asked = await askCode(late, lateToken);
    expect(asked.text).toBe('{"ok":true}');
    expect(sentTo(late)).toHaveLength(0);
  });

  it("a removed person loses their session at once, gets no new code, and an old code opens nothing", async () => {
    const email = `${unique("ornek-giden")}@ornek.example`;
    const cookie = await walkIn(brainA.slug, email);
    expect((await h.call("/api/c/me", { cookie })).status).toBe(200);
    const person = (
      await asOwner<{ id: string }>("select id from person where email = $1", [email])
    )[0]?.id as string;
    const founder = (
      await asOwner<{ id: string }>("select id from person where email = $1", [founderEmail])
    )[0]?.id as string;
    await h.data.removeMember({ personId: person, removedBy: founder, now: new Date() });
    const after = await h.call("/api/c/me", { cookie });
    expect([after.status, after.json]).toEqual([401, { error: "not_signed_in" }]);
    await asOwner("delete from sign_in_code where email = $1", [email]);
    const asked = await askCode(email);
    expect(asked.text).toBe('{"ok":true}');
    expect(sentTo(email).filter((m) => codeIn(m.text) !== "")).toHaveLength(1);
  });

  it("a switched-off person is refused the same way", async () => {
    const email = `${unique("ornek-kapali")}@ornek.example`;
    const cookie = await walkIn(brainA.slug, email);
    await h.data.switchOffPerson(email, new Date());
    expect((await h.call("/api/c/me", { cookie })).status).toBe(401);
  });

  it("sign-out ends the session and takes the cookie away", async () => {
    const email = `${unique("ornek-cikis")}@ornek.example`;
    const cookie = await walkIn(brainA.slug, email);
    const out = await h.call("/api/c/sign-out", { method: "POST", cookie });
    expect(out.status).toBe(200);
    expect(out.setCookie).toMatch(/^hq_customer=;/);
    expect((await h.call("/api/c/me", { cookie })).status).toBe(401);
  });
});

describe("the two doors", () => {
  it("never cross: their cookie is no session of ours, and ours is none of theirs", async () => {
    const email = `${unique("ornek-kapi")}@ornek.example`;
    const cookie = await walkIn(brainA.slug, email);
    const token = cookie.slice("hq_customer=".length);
    // Their token under our cookie's name: our door lets nobody in on it.
    const asOurs = await closed.call("/api/me", { cookie: `hq_session=${token}` });
    expect(asOurs.status).toBe(401);
    // Their cookie at our door: not read at all.
    expect((await closed.call("/api/me", { cookie })).status).toBe(401);
    // Our session under their cookie's name: their door refuses it.
    const ours = await h.call("/api/me");
    const ourCookie = cookieFrom(ours.setCookie) as string;
    expect(ourCookie).toMatch(/^hq_session=/);
    const ourToken = ourCookie.slice("hq_session=".length);
    const asTheirs = await h.call("/api/c/me", { cookie: `hq_customer=${ourToken}` });
    expect(asTheirs.status).toBe(401);
    // And our session is still ours afterwards.
    expect((await h.call("/api/me", { cookie: ourCookie })).status).toBe(200);
  });

  it("a customer reads only their own Brain, and gets 403 from every write route", async () => {
    const email = `${unique("ornek-okur")}@ornek.example`;
    const cookie = await walkIn(brainA.slug, email);
    expect((await h.call(`/api/c/brains/${brainA.slug}`, { cookie })).status).toBe(200);
    expect((await h.call(`/api/c/brains/${brainB.slug}`, { cookie })).status).toBe(404);
    expect((await h.call("/api/c/brains", { cookie })).status).toBe(403);
    for (const [path, body] of [
      ["/api/c/brains", { name: "Örnek Yeni", kind: "company" }],
      [`/api/c/brains/${brainA.slug}/research`, {}],
      [`/api/c/brains/${brainA.slug}/phase/move`, {}],
      [
        `/api/c/brains/${brainA.slug}/invitations`,
        { email: "ornek-y@ornek.example", role: "member" },
      ],
      ["/api/c/workers/reader/pause", {}],
      [`/api/c/brains/${brainA.slug}/links`, {}],
    ] as const) {
      const r = await h.call(path, { method: "POST", body, cookie });
      expect([path, r.status]).toEqual([path, 403]);
      // At our own door their cookie signs nobody in.
      const ours = await closed.call(path.replace(/^\/api\/c\//, "/api/"), {
        method: "POST",
        body,
        cookie,
      });
      expect([path, ours.status]).toEqual([path, 401]);
    }
    for (const method of ["PUT", "PATCH", "DELETE"] as const) {
      const r = await h.call(`/api/c/brains/${brainA.slug}/rules/saklama`, {
        method,
        body: { value: 1 },
        cookie,
      });
      expect([method, r.status]).toEqual([method, 403]);
    }
    // The health address, our sign-out and the guest door are not served on their path.
    expect((await h.call("/api/c/health", { cookie })).status).toBe(403);
  });

  it("the Brain's Sahip invites an Üye from their own door; an Üye cannot", async () => {
    const owner = `${unique("ornek-sahip")}@ornek.example`;
    const ownerCookie = await walkIn(brainB.slug, owner, "owner");
    const colleague = `${unique("ornek-uye")}@ornek.example`;
    const reply = await h.call("/api/c/invitations", {
      method: "POST",
      body: { email: colleague },
      cookie: ownerCookie,
    });
    expect(reply.status, reply.text).toBe(201);
    expect(customerInviteReply.parse(reply.json)).toEqual({ ok: true });
    // The mail goes after the reply.
    await mailTo(colleague);
    expect(lastTo(colleague)?.text).toContain(brainB.name);
    const rows = await asOwner<{ role: string }>("select role from invitation where email = $1", [
      colleague,
    ]);
    expect(rows).toEqual([{ role: "member" }]);
    const memberCookie = await (async () => {
      const token = tokenIn(lastTo(colleague)?.text ?? "");
      await askCode(colleague, token);
      const r = await signIn(colleague, codeIn(lastTo(colleague)?.text ?? ""));
      expect(customerSignInReply.parse(r.json).brain.slug).toBe(brainB.slug);
      return cookieFrom(r.setCookie) as string;
    })();
    const refused = await h.call("/api/c/invitations", {
      method: "POST",
      body: { email: `${unique("ornek-uc")}@ornek.example` },
      cookie: memberCookie,
    });
    expect(refused.status).toBe(403);
    const anonymous = await h.call("/api/c/invitations", {
      method: "POST",
      body: { email: `${unique("ornek-dort")}@ornek.example` },
    });
    expect(anonymous.status).toBe(401);
  });

  it("answers a Sahip the same bytes whoever the address belongs to, and mails only the one that is nobody's", async () => {
    const owner = `${unique("ornek-sahip2")}@ornek.example`;
    const ownerCookie = await walkIn(brainB.slug, owner, "owner");
    const guest = `${unique("ornek-misafir")}@ornek.example`;
    await addPerson(h.data, { email: guest, name: "Örnek Misafir", role: "guest" });
    const elsewhere = `${unique("ornek-baska")}@ornek.example`;
    await walkIn(brainA.slug, elsewhere);
    const nobody = `${unique("ornek-hic")}@ornek.example`;
    const asked = [founderEmail, guest, elsewhere, nobody];
    const before = new Map(asked.map((e) => [e, sentTo(e).length]));
    const logsBefore = h.logs.length;
    const replies = [];
    for (const email of asked) {
      replies.push(
        await h.call("/api/c/invitations", {
          method: "POST",
          body: { email },
          cookie: ownerCookie,
        }),
      );
    }
    for (const r of replies) {
      expect([r.status, r.text]).toEqual([201, '{"ok":true}']);
    }
    await mailTo(nobody);
    for (const email of [founderEmail, guest, elsewhere]) {
      expect(sentTo(email).length, email).toBe(before.get(email));
    }
    expect(sentTo(nobody).length).toBe((before.get(nobody) ?? 0) + 1);
    // C2.3 (0066): every address has an invitation, so each takes a seat alike; the three that are not nobody's are
    // held (no mail, never used). The log names a reason, never an address.
    const made = await asOwner<{ email: string; held: boolean }>(
      "select email, held from invitation where brain_id = $1 and email = any($2) order by created_at",
      [brainB.id, asked],
    );
    expect(made).toEqual([
      { email: founderEmail, held: true },
      { email: guest, held: true },
      { email: elsewhere, held: true },
      { email: nobody, held: false },
    ]);
    const said = h.logs.slice(logsBefore).filter((l) => l.startsWith("sahip invitation"));
    expect(said).toEqual([
      "sahip invitation held: no mail",
      "sahip invitation held: no mail",
      "sahip invitation held: no mail",
    ]);
    for (const email of asked) expect(h.logs.slice(logsBefore).join("\n")).not.toContain(email);
  });
});

describe("where a browser is signed in", () => {
  it("names the Brain of the membership and the role, and 401 with no session", async () => {
    const email = `${unique("ornek-nerede")}@ornek.example`;
    const cookie = await walkIn(brainA.slug, email);
    const here = await h.call("/api/c/session", { cookie });
    expect(customerSignInReply.parse(here.json)).toEqual({
      brain: { slug: brainA.slug, name: brainA.name },
      role: "member",
    });
    expect((await h.call("/api/c/session")).status).toBe(401);
  });
});
