// A made-up customer for a test of the hub, with people of its own, and the walk a person of it takes: a founder's
// invitation, the mail, the code, the cookie. Örnek data only.

import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { customers } from "../../src/data/customer/index.js";
import { inCustomer } from "../../src/data/customer/tx.js";
import { FakeMail } from "../../src/mail/index.js";
import type { Platform } from "../../src/platform/types.js";
import { devSettings, TestClock } from "../support/platform.js";
import { addPerson, asOwner, cookieFrom, harness, unique } from "./support.js";

export type HubPersonMade = { id: string; name: string; email: string };

/** The service with a founder of ours at the desk, and every mail kept. The clock is the database's: it judges. */
export async function hubHarness(parts: Partial<Platform> = {}) {
  const mail = new FakeMail();
  const email = `${unique("ornek-kurucu")}@example.com`;
  const h = harness(devSettings(email), { clock: new TestClock(Date.now()), mail, ...parts });
  const founder = await addPerson(h.data, { email, name: "Örnek Kurucu", role: "founder" });

  const press = (short: string, act: "invite" | "take-back" | "end-access", body: unknown) =>
    h.call(`/api/customers/${short}/hub/${act}`, { method: "POST", body });
  const lastTo = (to: string) => mail.sent.filter((m) => m.to === to).at(-1)?.text ?? "";
  const mailsTo = (to: string) => mail.sent.filter((m) => m.to === to).length;
  /** The token in the last link that went to this address. */
  const linkTo = (to: string) =>
    mail.sent
      .filter((m) => m.to === to)
      .map((m) => /\/c\/davet\/([A-Za-z0-9_-]{43})/.exec(m.text)?.[1])
      .findLast((token) => token !== undefined) ?? "";

  /** Asks for a code and reads it from the mail, which goes after the reply. Empty: no mail came. */
  async function codeFor(to: string, invitation?: string): Promise<string> {
    const before = mailsTo(to);
    const asked = await h.call("/api/c/code", { method: "POST", body: { email: to, invitation } });
    expect(asked.status, asked.text).toBe(200);
    for (let i = 0; i < 50 && mailsTo(to) === before; i++)
      await new Promise((r) => setTimeout(r, 20));
    if (mailsTo(to) === before) return "";
    return /Giriş kodunuz: (\d{6})/.exec(lastTo(to))?.[1] ?? "";
  }
  const signIn = (to: string, code: string) =>
    h.call("/api/c/sign-in", { method: "POST", body: { email: to, code } });

  /** A code goes to an address once a minute at most: forgets the ones it had. */
  const forgetCodes = (to: string) => asOwner("delete from sign_in_code where email = $1", [to]);

  /** The whole walk of a person: invited, the code, in. Answers their cookie. */
  async function walkIn(
    short: string,
    person: HubPersonMade,
    sides: { hub: boolean; panel: boolean } = { hub: true, panel: false },
  ): Promise<string> {
    const invited = await press(short, "invite", { person_id: person.id, ...sides });
    expect(invited.status, invited.text).toBe(201);
    const reply = await signIn(person.email, await codeFor(person.email, linkTo(person.email)));
    expect(reply.status, reply.text).toBe(200);
    return cookieFrom(reply.setCookie) as string;
  }

  /** The address on a person's card. */
  const setEmail = (customerId: string, personId: string, to: string | null) =>
    inCustomer(h.pool, customerId, `ours:${founder.id}`, (tx) =>
      tx.query("update customer_person set email = $2 where id = $1", [personId, to]),
    );

  /** This person is with the customer no more, since yesterday. */
  const gone = (customerId: string, personId: string) =>
    inCustomer(h.pool, customerId, `ours:${founder.id}`, (tx) =>
      tx.query("update customer_person set active_until = current_date - 1 where id = $1", [
        personId,
      ]),
    );

  /** A customer of its own, in the hub's eyes: a company, its people with an address, one of us and its products. */
  async function customer(name: string, count = 1, productCount = 1) {
    const short = unique();
    const people: HubPersonMade[] = Array.from({ length: count }, (_, i) => ({
      id: randomUUID(),
      name: `Örnek Kişi ${i + 1} ${name}`,
      email: `${unique("ornek-kisi")}@ornek.example`,
    }));
    const id = randomUUID();
    const productId = randomUUID();
    await customers(h.pool, h.clock).load(
      {
        format: "customer/1",
        id,
        name,
        short,
        state: "active",
        language: "tr",
        time_zone: "Europe/Istanbul",
        first_day: "2026-09-14",
        site: null,
        ours: [{ id: founder.id, name: founder.name, email }],
        people: people.map((p) => ({
          id: p.id,
          name: p.name,
          address_as: "Örnek Hanım",
          job_title: "Genel müdür",
          from: "2026-09-14",
          until: null,
        })),
        duties: [
          { side: "ours", topic: "daily", person: founder.id, deputy: null, from: "2026-09-14" },
        ],
        products: Array.from({ length: productCount }, (_, i) => ({
          id: i === 0 ? productId : randomUUID(),
          product: "newshift",
          line: `Örnek hat ${i + 1}`,
          state: "active" as const,
          since: "2026-09-14",
          until: null,
          month_usd: null,
        })),
      },
      `ours:${founder.id}`,
    );
    for (const p of people) await setEmail(id, p.id, p.email);
    return { id, short, name, productId, people, first: people[0] as HubPersonMade };
  }

  return {
    ...h,
    setEmail,
    gone,
    mail,
    founder,
    press,
    linkTo,
    mailsTo,
    codeFor,
    signIn,
    forgetCodes,
    walkIn,
    customer,
  };
}
