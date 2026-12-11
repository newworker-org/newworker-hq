// Task C2.3: the seats of a package (0038) hold at the door, not only on the screen. A Sahip and a founder invite
// against the same count: the Brain's open members and its open invitations. Past the seats both are refused with
// one line, and the refusal comes before the address is looked at: the same for any address. Örnek data only.

import { customerSignInReply, inviteReply, newBrainReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FakeMail } from "../../src/mail/index.js";
import { devSettings, TestClock } from "../support/platform.js";
import { addPerson, asOwner, cookieFrom, harness, unique } from "./support.js";

const founderEmail = `${unique("ornek-kurucu")}@example.com`;
const mail = new FakeMail();
let h: ReturnType<typeof harness>;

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
});

afterAll(async () => {
  await h.end();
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
