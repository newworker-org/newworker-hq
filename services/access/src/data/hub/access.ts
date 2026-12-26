// Who of a customer may sign in to the hub (migration 0108): a founder's invitation, its first use, its end.
//
// The rules are the database's: an invitation is a founder's own press in an open session, it goes to the address on the
// person's card, one address belongs to one company, and an access that ends shuts its sessions in the same statement.

import type { HUB_INVITE_REFUSALS } from "@hq/contracts";
import type { DbPool } from "../../platform/types.js";
import { writeAudit } from "../audit.js";
import { type CustomerTx, customerIds, inCustomer, insideCustomer } from "../customer/tx.js";
import type { Tx } from "../tx.js";

export type HubInviteRefusal = (typeof HUB_INVITE_REFUSALS)[number];

/** The database's refusals of an invitation, by the rule's name (0108). */
const INVITE_RULES: Readonly<Record<string, HubInviteRefusal>> = {
  hub_invitation_open: "already_invited",
  hub_invitation_not_customer: "not_a_customer",
  hub_invitation_one_company: "signs_in_already",
};

/** Of a person of the customer "c": a day begins and ends where the customer is. */
const HERE_TODAY = `erased_at is null and active_from <= customer_day(c.time_zone)
                    and coalesce(active_until >= customer_day(c.time_zone), true)`;

/** An invitation to one of a customer's people. The first one also gives the customer its hub settings. */
export async function inviteToHub(
  pool: DbPool,
  customerId: string,
  input: {
    theirPerson: string;
    hub: boolean;
    panel: boolean;
    tokenSha256: string;
    by: string;
    sessionId: string;
  },
): Promise<
  { id: string; expires_at: Date; email: string; company: string } | { refused: HubInviteRefusal }
> {
  try {
    return await inCustomer(pool, customerId, `ours:${input.by}`, async (tx) => {
      const who = (
        await tx.query<{ email: string | null; company: string }>(
          `select p.email, c.name as company from customer_person p join customer c on c.id = p.customer_id
            where p.id = $1 and ${HERE_TODAY}`,
          [input.theirPerson],
        )
      )[0];
      if (!who) return { refused: "not_found" as const };
      if (who.email === null) return { refused: "no_address" as const };
      await tx.query(
        "insert into hub_settings (customer_id) values ($1) on conflict (customer_id) do nothing",
        [customerId],
      );
      const made = (
        await tx.query<{ id: string; expires_at: Date }>(
          `insert into hub_invitation (customer_id, their_person, email, hub, panel, token_sha256, session_id)
           values ($1, $2, $3, $4, $5, $6, $7) returning id::text, expires_at`,
          [
            customerId,
            input.theirPerson,
            who.email,
            input.hub,
            input.panel,
            input.tokenSha256,
            input.sessionId,
          ],
        )
      )[0];
      if (!made) throw new Error("the invitation to the hub was not written");
      await writeAudit(tx, input.by, "hub.invite", `hub_invitation:${made.id}`, {
        customer_id: customerId,
        hub: input.hub,
        panel: input.panel,
      });
      return { ...made, email: who.email, company: who.company };
    });
  } catch (cause) {
    const { code, constraint } = (cause ?? {}) as { code?: string; constraint?: string };
    const refused = INVITE_RULES[constraint ?? ""] ?? (code === "42501" ? "not_allowed" : null);
    if (refused === null) throw cause;
    return { refused };
  }
}

/** Takes back a person's open invitation. False: there is none. */
export async function takeBackIn(tx: CustomerTx, theirPerson: string, by: string) {
  const rows = await tx.query<{ id: string }>(
    `update hub_invitation set revoked_at = clock_timestamp()
      where their_person = $1 and used_at is null and revoked_at is null and expires_at > clock_timestamp()
      returning id::text`,
    [theirPerson],
  );
  if (!rows[0]) return false;
  await writeAudit(tx, by, "hub.take_back", `hub_invitation:${rows[0].id}`, {
    customer_id: tx.customerId,
  });
  return true;
}
export const takeBackInvitation = (
  pool: DbPool,
  customerId: string,
  theirPerson: string,
  by: string,
): Promise<boolean> =>
  inCustomer(pool, customerId, `ours:${by}`, (tx) => takeBackIn(tx, theirPerson, by));

/** Ends a person's access, and with it every session they have. False: they have none open. */
export async function endAccessIn(tx: CustomerTx, theirPerson: string, by: string) {
  const rows = await tx.query<{ id: string }>(
    `update customer_access set until = clock_timestamp() where their_person = $1 and until is null
      returning id::text`,
    [theirPerson],
  );
  if (!rows[0]) return false;
  await writeAudit(tx, by, "hub.end_access", `customer_access:${rows[0].id}`, {
    customer_id: tx.customerId,
  });
  return true;
}
export const endAccess = (
  pool: DbPool,
  customerId: string,
  theirPerson: string,
  by: string,
): Promise<boolean> =>
  inCustomer(pool, customerId, `ours:${by}`, (tx) => endAccessIn(tx, theirPerson, by));

/**
 * The first use of an invitation, inside the sign-in that brought its code: the person (never one of us, never switched
 * back on), their access, the invitation marked used, and the day the hub first opened. The code names only the
 * invitation's id and the seal lets nobody look across customers, so each customer is asked in turn. A refusal leaves the
 * code used and the count of wrong ones as they are.
 */
export async function useHubInvitation(
  tx: Tx,
  invitationId: string,
  email: string,
): Promise<"used" | "invitation_closed" | "no_access"> {
  for (const customerId of await customerIds(tx)) {
    const answer = await insideCustomer(tx, customerId, "rule:sign_in", () =>
      useHere(tx, customerId, invitationId, email),
    );
    if (answer !== null) return answer;
  }
  return "invitation_closed";
}

async function useHere(tx: Tx, customerId: string, invitationId: string, email: string) {
  const inv = (
    await tx.query<{
      their_person: string;
      hub: boolean;
      panel: boolean;
      work_role: string | null;
    }>("select their_person::text, hub, panel, work_role from hub_invitation where id = $1", [
      invitationId,
    ])
  )[0];
  if (!inv) return null;
  await tx.query(
    `insert into person (email, name, role)
     select $1, coalesce(p.name, $1), 'customer' from customer_person p where p.id = $2
     on conflict (email) do nothing`,
    [email, inv.their_person],
  );
  const person = (
    await tx.query<{ id: string }>(
      "select id::text from person where email = $1 and role = 'customer' and disabled_at is null",
      [email],
    )
  )[0];
  if (!person) return "no_access";
  await tx.query("savepoint hub_access");
  try {
    const access = (
      await tx.query<{ id: string }>(
        `insert into customer_access (customer_id, person_id, their_person, hub, panel, work_role) values ($1, $2, $3, $4, $5, $6)
         returning id::text`,
        [customerId, person.id, inv.their_person, inv.hub, inv.panel, inv.work_role],
      )
    )[0];
    await tx.query(
      "update hub_invitation set used_at = clock_timestamp(), access_id = $2 where id = $1",
      [invitationId, access?.id],
    );
    await tx.query("release savepoint hub_access");
  } catch (cause) {
    const code = (cause as { code?: string }).code;
    if (code !== "23505" && code !== "23514") throw cause;
    await tx.query("rollback to savepoint hub_access");
    await tx.query("release savepoint hub_access");
    return code === "23505" ? "no_access" : "invitation_closed";
  }
  if (inv.hub) {
    await tx.query(
      `update hub_settings s set opened_on = (clock_timestamp() at time zone c.time_zone)::date
         from customer c where c.id = s.customer_id and s.customer_id = $1 and s.opened_on is null`,
      [customerId],
    );
  }
  await writeAudit(tx, person.id, "hub.join", `hub_invitation:${invitationId}`, {
    customer_id: customerId,
    hub: inv.hub,
    panel: inv.panel,
    work: inv.work_role,
  });
  return "used";
}
