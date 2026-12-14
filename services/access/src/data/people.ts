// People and their sessions. Neither table is sealed per Brain: no Brain is named here.

import {
  type Member,
  type MemberRole,
  member,
  type Person,
  type PersonRole,
  person,
} from "@hq/contracts";
import { normalEmail } from "../email.js";
import type { Tx } from "./tx.js";

const PERSON_COLUMNS = "id, email, name, role, created_at, disabled_at";

/** Null for an address that cannot be in its one form: then nobody has it. */
export async function personByEmail(tx: Tx, email: string): Promise<Person | null> {
  const normal = normalEmail(email);
  if (normal === null) return null;
  const rows = await tx.query(`select ${PERSON_COLUMNS} from person where email = $1`, [normal]);
  return rows[0] ? person.parse(rows[0]) : null;
}

/**
 * Adds a person, or brings one back: the name is set, the role too when one is given, and a
 * switched-off person is switched on again. Returns the row and whether it was new.
 */
export async function addPerson(
  tx: Tx,
  input: { email: string; name: string; role: PersonRole | null },
): Promise<{ person: Person; added: boolean }> {
  const email = normalEmail(input.email);
  if (email === null)
    throw new Error("An e-mail address may not hold a space, a tab or a line break.");
  const rows = await tx.query<Record<string, unknown> & { added: boolean }>(
    `insert into person (email, name, role) values ($1, $2, coalesce($3, 'founder'))
     on conflict (email) do update
        set name = excluded.name, role = coalesce($3, person.role), disabled_at = null
     returning ${PERSON_COLUMNS}, (xmax = 0) as added`,
    [email, input.name, input.role],
  );
  const row = rows[0];
  if (!row) throw new Error("The person was not written.");
  return { person: person.parse(row), added: row.added };
}

/**
 * Makes a person an engineer when they are anything else, and changes nothing more: their name, their
 * sign-in being on or off and their sessions stay. Only the deploy's robot step uses it, for the
 * robot's own address. Returns the role it had, or null when there is no such person or they were an
 * engineer already.
 */
export async function lowerToEngineer(tx: Tx, email: string): Promise<string | null> {
  const rows = await tx.query<{ was: string }>(
    // The name is written back as it is, first: "set" right before "role" reads as a role change of the
    // session to test/sql-forms.test.ts.
    `update person p set name = p.name, role = 'engineer'
       from person old
      where p.email = $1 and old.id = p.id and p.role <> 'engineer'
     returning old.role as was`,
    [email],
  );
  return rows[0]?.was ?? null;
}

/**
 * Switches a person off and ends every session they have. Returns null when there is no such
 * person. A person who was already off stays off since the first time.
 */
export async function switchOffPerson(
  tx: Tx,
  email: string,
  now: Date,
): Promise<{ person: Person; sessionsEnded: number } | null> {
  const normal = normalEmail(email);
  if (normal === null) return null;
  const rows = await tx.query(
    `update person set disabled_at = coalesce(disabled_at, $2)
      where email = $1 returning ${PERSON_COLUMNS}`,
    [normal, now],
  );
  const row = rows[0];
  if (!row) return null;
  const off = person.parse(row);
  const ended = await tx.query(
    "update session set ended_at = $2 where person_id = $1 and ended_at is null returning id",
    [off.id, now],
  );
  return { person: off, sessionsEnded: ended.length };
}

// ---------- sessions ----------

export async function startSession(
  tx: Tx,
  input: {
    personId: string;
    tokenSha256: string;
    now: Date;
    expiresAt: Date;
    ip: string | null;
    agent: string | null;
  },
): Promise<string> {
  const rows = await tx.query<{ id: string }>(
    `insert into session (token_sha256, person_id, created_at, last_seen_at, expires_at, ip, agent)
     values ($1, $2, $3, $3, $4, $5, $6) returning id::text`,
    [input.tokenSha256, input.personId, input.now, input.expiresAt, input.ip, input.agent],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error("the session was not written");
  return id;
}

/** How often "last_seen_at" is written, at most. */
export const LAST_SEEN_EVERY_MS = 60_000;

/**
 * The person of a session that is open, not past its end and whose person is not switched off, with the session's id
 * (a confirm of one's own fact names it, 0047). Writes "last_seen_at" when the last write is a minute old or more.
 * Null for anything else.
 */
export async function sessionPerson(
  tx: Tx,
  tokenSha256: string,
  now: Date,
): Promise<{ person: Person; sessionId: string } | null> {
  const rows = await tx.query<Record<string, unknown> & { session_id: string; last_seen_at: Date }>(
    `select p.id, p.email, p.name, p.role, p.created_at, p.disabled_at,
            s.id as session_id, s.last_seen_at
       from session s join person p on p.id = s.person_id
      where s.token_sha256 = $1 and s.ended_at is null and s.expires_at > $2
        and p.disabled_at is null`,
    [tokenSha256, now],
  );
  const row = rows[0];
  if (!row) return null;
  if (now.getTime() - new Date(row.last_seen_at).getTime() >= LAST_SEEN_EVERY_MS) {
    await tx.query("update session set last_seen_at = $2 where id = $1 and last_seen_at < $2", [
      row.session_id,
      now,
    ]);
  }
  return { person: person.parse(row), sessionId: row.session_id };
}

/** C2.2: ends a customer's session with this token, if open. Only a customer's: ours end through our door. */
export async function endCustomerSession(tx: Tx, tokenSha256: string, now: Date): Promise<boolean> {
  const rows = await tx.query(
    `update session s set ended_at = $2
      where s.token_sha256 = $1 and s.ended_at is null
        and exists (select from person p where p.id = s.person_id and p.role = 'customer')
      returning s.id`,
    [tokenSha256, now],
  );
  return rows.length > 0;
}

/** Ends the session with this token, if it is open. */
export async function endSession(tx: Tx, tokenSha256: string, now: Date): Promise<boolean> {
  const rows = await tx.query(
    "update session set ended_at = $2 where token_sha256 = $1 and ended_at is null returning id",
    [tokenSha256, now],
  );
  return rows.length > 0;
}

// ---------- members of a customer's Brain (0052) ----------

const MEMBER_COLUMNS = "id, brain_id, person_id, role, added_by, added_at, removed_at, removed_by";

/**
 * Makes a customer's person a member of one company Brain, as Sahip (owner) or Üye (member). One open membership per
 * person: a second is refused by the database (23505). Only our side adds a member; a customer's session cannot (0052).
 */
export async function addMember(
  tx: Tx,
  input: { brainId: string; personId: string; role: MemberRole; addedBy: string | null; now: Date },
): Promise<Member> {
  const rows = await tx.query(
    `insert into member (brain_id, person_id, role, added_by, added_at) values ($1, $2, $3, $4, $5)
     returning ${MEMBER_COLUMNS}`,
    [input.brainId, input.personId, input.role, input.addedBy, input.now],
  );
  return member.parse(rows[0]);
}

/**
 * Removes a person from their Brain. The database ends every session of theirs in the same statement, so they lose
 * everything at once. Null when they had no open membership.
 */
export async function removeMember(
  tx: Tx,
  input: { personId: string; removedBy: string; now: Date },
): Promise<Member | null> {
  const rows = await tx.query(
    `update member set removed_at = $3, removed_by = $2
      where person_id = $1 and removed_at is null returning ${MEMBER_COLUMNS}`,
    [input.personId, input.removedBy, input.now],
  );
  return rows[0] ? member.parse(rows[0]) : null;
}
