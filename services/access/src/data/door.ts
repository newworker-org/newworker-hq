// The customer's door (migration 0063; task C2.2): invitations, sign-in codes, a customer's session.
//
// A code and a lock are reached only through sign_in_code_new and sign_in_code_try (the database holds the rules: 10
// minutes, once, the newest only, five wrong in a row lock the address for 15 minutes). An invitation is a person's own
// press: it names the session it came through, and the database takes it only from a founder or that Brain's Sahip.
// Every act writes its Geçmiş line (kind 'access') and an audit line in the same piece of work.

import type { MemberRole } from "@hq/contracts";
import { writeAudit } from "./audit.js";
import { writeHistory } from "./history.js";
import { useHubInvitation } from "./hub/access.js";
import { openPackage } from "./package.js";
import { type Panel, panelOf } from "./panel.js";
import { endCustomerSession, startSession } from "./people.js";
import { doorOf, memberBrainOf, type Tx } from "./tx.js";

/** What an invitation's link opens: a Brain's invitation, or one to the customer's hub (0108), which names its company. */
export async function invitationState(
  tx: Tx,
  tokenSha256: string,
): Promise<{ state: "open" | "used" | "closed"; brainName: string | null }> {
  const rows = await tx.query<{ open: boolean; used: boolean; name: string }>(
    `select i.used_at is null and i.revoked_at is null and i.expires_at > clock_timestamp()
              and b.life in ('active', 'paused') as open,
            i.used_at is not null and b.life in ('active', 'paused') as used,
            b.name
       from invitation i join brain b on b.id = i.brain_id
      where i.token_sha256 = $1`,
    [tokenSha256],
  );
  const row = rows[0];
  if (row?.open) return { state: "open", brainName: row.name };
  if (row?.used) return { state: "used", brainName: null };
  if (row) return { state: "closed", brainName: null };
  const hub = (
    await tx.query<{ state: "open" | "used" | "closed"; customer: string }>(
      "select state, customer from hub_invitation_find($1)",
      [tokenSha256],
    )
  )[0];
  return { state: hub?.state ?? "closed", brainName: hub?.state === "open" ? hub.customer : null };
}

export type NewInvitation = {
  brainId: string;
  email: string;
  role: MemberRole;
  tokenSha256: string;
  invitedBy: string;
  sessionId: string;
  now: Date;
  days: number;
};

export type InviteRefusal = "already_member" | "not_a_customer";

/** Every seat of the Brain's package is taken: its open members and its open invitations. */
export type NoSeat = { full: true; seats: number };

/**
 * The seats of the Brain's open package (0038) against the people it holds: the addresses of its open members and of
 * its invitations that are still open (not used, not revoked, not run out), real or held (0066), each address once.
 * Null seats, or no package, set no limit. Two invitations at the same moment wait for each other here (the lock ends
 * with the transaction), so the last seat is taken once. It looks at no address: the answer is the same whoever is
 * invited.
 */
export async function seatsLeft(
  tx: Tx,
  brainId: string,
  now: Date,
): Promise<{ seats: number | null; taken: number }> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`seats:${brainId}`]);
  const seats = (await openPackage(tx, brainId))?.seats ?? null;
  const rows = await tx.query<{ taken: number }>(
    `select count(*)::int as taken from (
       select p.email from member m join person p on p.id = m.person_id
        where m.brain_id = $1 and m.removed_at is null
       union
       select i.email from invitation i
        where i.brain_id = $1 and i.used_at is null and i.revoked_at is null and i.expires_at > $2) as held`,
    [brainId, now],
  );
  return { seats, taken: rows[0]?.taken ?? 0 };
}

/** One person of a Brain as its Sahip and a founder see them: in it, or invited. A held invitation is any invitation. */
export type BrainPerson = {
  name: string | null;
  email: string;
  role: MemberRole;
  state: "joined" | "invited";
  expires_at: Date | null;
};

/**
 * The people of a Brain: its open members, then its open invitations (real and held alike, 0066), and the seats of its
 * package. Nothing in a line tells a held invitation from a real one, nor whether a mail went.
 */
export async function brainPeople(
  tx: Tx,
  brainId: string,
  now: Date,
): Promise<{ seats: number | null; people: BrainPerson[] }> {
  const seats = (await openPackage(tx, brainId))?.seats ?? null;
  const people = await tx.query<BrainPerson>(
    `select * from (
       select nullif(p.name, '') as name, p.email, m.role, 'joined' as state, null::timestamptz as expires_at,
              0 as rank, m.added_at as at
         from member m join person p on p.id = m.person_id
        where m.brain_id = $1 and m.removed_at is null
       union all
       select null, i.email, i.role, 'invited', i.expires_at, 1, i.created_at
         from invitation i
        where i.brain_id = $1 and i.used_at is null and i.revoked_at is null and i.expires_at > $2
          and not exists (select from member m join person p on p.id = m.person_id
                           where m.brain_id = $1 and m.removed_at is null and p.email = i.email)) as x
      order by rank, at, email`,
    [brainId, now],
  );
  return {
    seats,
    people: people.map(({ name, email, role, state, expires_at }) => ({
      name,
      email,
      role,
      state,
      expires_at,
    })),
  };
}

/**
 * Writes one invitation, its Geçmiş line and its audit line. Refuses past the package's seats first (seatsLeft: the
 * same for every address), then an address that is one of us or a guest, and one that already belongs to a Brain
 * (one e-mail, one Brain). The database refuses everything else it must (0063).
 */
export async function invite(
  tx: Tx,
  input: NewInvitation,
): Promise<{ id: string; expires_at: Date; held: boolean } | { refused: InviteRefusal } | NoSeat> {
  const room = await seatsLeft(tx, input.brainId, input.now);
  if (room.seats !== null && room.taken >= room.seats) return { full: true, seats: room.seats };
  const who = await tx.query<{ role: string; member: boolean }>(
    `select p.role, exists (select from member m where m.person_id = p.id and m.removed_at is null) as member
       from person p where p.email = $1`,
    [input.email],
  );
  // In a customer's session the person table shows only their own Brain's people: there the database itself holds an
  // invitation of one of us, a guest or another Brain's member (invitation_shape, 0066), and a founder is refused.
  if (who[0] && who[0].role !== "customer") return { refused: "not_a_customer" };
  if (who[0]?.member) return { refused: "already_member" };
  const expires = new Date(input.now.getTime() + input.days * 24 * 60 * 60 * 1000);
  const rows = await tx.query<{ id: string; expires_at: Date; held: boolean }>(
    `insert into invitation (brain_id, email, role, token_sha256, invited_by, session_id, created_at, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id::text, expires_at, held`,
    [
      input.brainId,
      input.email,
      input.role,
      input.tokenSha256,
      input.invitedBy,
      input.sessionId,
      input.now,
      expires,
    ],
  );
  const made = rows[0];
  if (!made) throw new Error("the invitation was not written");
  await writeHistory(tx, {
    brainId: input.brainId,
    kind: "access",
    act: "invite",
    personId: input.invitedBy,
    target: input.email,
    source: "invitation",
    sourceId: made.id,
    detail: { role: input.role },
  });
  await writeAudit(tx, input.invitedBy, "invitation.add", `invitation:${made.id}`, {
    brain_id: input.brainId,
    role: input.role,
  });
  return made;
}

/** The new invitation of "Yeniden gönder" was refused; thrown so the old one's revoke rolls back. */
export class InviteAgainRefused extends Error {
  override name = "InviteAgainRefused";
  constructor(readonly refusal: { refused: InviteRefusal } | NoSeat) {
    super("an invitation sent again was refused");
  }
}

/**
 * A founder sends an open invitation again (its mail did not go): the old one is revoked and a new one, with the same
 * address and role and a new token, takes its place in the same piece of work. Null: no such open invitation of ours
 * in this Brain (a held one is never sent).
 */
export async function inviteAgain(
  tx: Tx,
  brainId: string,
  id: string,
  input: Omit<NewInvitation, "brainId" | "email" | "role">,
): Promise<{
  id: string;
  expires_at: Date;
  held: boolean;
  email: string;
  role: MemberRole;
} | null> {
  const open = await tx.query<{ email: string; role: MemberRole }>(
    `update invitation set revoked_at = $3, revoked_by = $4
      where id = $1 and brain_id = $2 and not held and used_at is null and revoked_at is null and expires_at > $3
      returning email, role`,
    [id, brainId, input.now, input.invitedBy],
  );
  const was = open[0];
  if (!was) return null;
  const made = await invite(tx, { ...input, brainId, email: was.email, role: was.role });
  // Refused (every seat taken, or the address is no longer one to invite): the revoke is undone with the work.
  if (!("id" in made)) throw new InviteAgainRefused(made);
  return { ...made, email: was.email, role: was.role };
}

/** The Brain's Sahip, from their own session: their Brain (from the session, never the address) and its name. */
export async function ownerPlace(
  tx: Tx,
  personId: string,
): Promise<{ brainId: string; name: string } | null> {
  const brainId = memberBrainOf(tx);
  if (brainId === null) return null;
  const rows = await tx.query<{ name: string }>(
    `select b.name from member m join brain b on b.id = m.brain_id
      where m.person_id = $1 and m.brain_id = $2 and m.role = 'owner' and m.removed_at is null`,
    [personId, brainId],
  );
  return rows[0] ? { brainId, name: rows[0].name } : null;
}

/** A code for this address, or null. The caller answers the same either way. */
export async function askCode(
  tx: Tx,
  email: string,
  codeSha256: string,
  invitationSha256: string | null,
): Promise<string | null> {
  const rows = await tx.query<{ id: string | null }>(
    "select sign_in_code_new($1, $2, $3)::text as id",
    [email, codeSha256, invitationSha256],
  );
  return rows[0]?.id ?? null;
}

/** Where a customer's person is signed in: what the panel opens for them, or null, and whether the hub is theirs. */
export type CustomerPlace = { panel: Panel | null; hub: boolean };

/**
 * The place of this person's session. Null: nothing is open to them. A person without a row in customer_access is a
 * customer of before the hub: the panel is theirs as it was.
 */
export async function customerPlace(
  tx: Tx,
  sessionId: string,
  personId: string,
): Promise<CustomerPlace | null> {
  const door = await doorOf(tx, sessionId);
  const panel = (door?.panel ?? true) ? await panelOf(tx, personId) : null;
  const hub = door?.hub ?? false;
  return panel === null && !hub ? null : { panel, hub };
}

export type CodeTry =
  | { answer: "ok"; sessionId: string; place: CustomerPlace }
  | { answer: "locked"; until: Date }
  | { answer: "wrong" | "invitation_closed" | "no_access" };

/**
 * One try of a code. On "ok": a person and a membership on the first use of a Brain's invitation, a person and an
 * access on the first use of one to the hub, then a session; what touches a Brain writes its Geçmiş line. A code that
 * matches a door that closed since says which door (only its holder learns it).
 */
export async function tryCode(
  tx: Tx,
  input: {
    email: string;
    codeSha256: string;
    tokenSha256: string;
    now: Date;
    expiresAt: Date;
    ip: string | null;
    agent: string | null;
  },
): Promise<CodeTry> {
  const tried = await tx.query<{
    answer: "ok" | "wrong" | "locked" | "closed";
    invitation_id: string | null;
    member_id: string | null;
    locked_until: Date | null;
    hub_invitation_id: string | null;
  }>(
    `select answer, invitation_id::text, member_id::text, locked_until, hub_invitation_id::text
       from sign_in_code_try($1, $2)`,
    [input.email, input.codeSha256],
  );
  const one = tried[0];
  if (!one || one.answer === "wrong") return { answer: "wrong" };
  if (one.answer === "locked") {
    return {
      answer: "locked",
      until: one.locked_until ?? new Date(input.now.getTime() + 15 * 60_000),
    };
  }
  if (one.answer === "closed") {
    const invited = one.invitation_id !== null || one.hub_invitation_id !== null;
    return { answer: invited ? "invitation_closed" : "no_access" };
  }

  let memberId = one.member_id;
  let joined = false;
  if (one.invitation_id !== null) {
    // The first use of the invitation: the person (a customer; never one of us, never switched back on), the
    // membership, and the invitation marked used for it. The database refuses an invitation that closed meanwhile.
    const inv = (
      await tx.query<{ brain_id: string; role: MemberRole; invited_by: string }>(
        "select brain_id::text, role, invited_by::text from invitation where id = $1",
        [one.invitation_id],
      )
    )[0];
    if (!inv) return { answer: "invitation_closed" };
    await tx.query(
      `insert into person (email, name, role) values ($1, $1, 'customer') on conflict (email) do nothing`,
      [input.email],
    );
    const person = (
      await tx.query<{ id: string; role: string; disabled: boolean }>(
        "select id::text, role, disabled_at is not null as disabled from person where email = $1",
        [input.email],
      )
    )[0];
    if (person?.role !== "customer" || person.disabled) return { answer: "no_access" };
    // One e-mail, one Brain (member_one_open): a person who became a member elsewhere since the code was sent is
    // refused as a closed door, never a 500. The savepoint keeps the code's use and the lock's count.
    await tx.query("savepoint member_new");
    let made: { id: string }[];
    try {
      made = await tx.query<{ id: string }>(
        `insert into member (brain_id, person_id, role, added_by, added_at) values ($1, $2, $3, $4, $5)
         returning id::text`,
        [inv.brain_id, person.id, inv.role, inv.invited_by, input.now],
      );
      await tx.query("release savepoint member_new");
    } catch (cause) {
      if ((cause as { code?: string }).code !== "23505") throw cause;
      await tx.query("rollback to savepoint member_new");
      await tx.query("release savepoint member_new");
      return { answer: "no_access" };
    }
    memberId = made[0]?.id ?? null;
    await tx.query("update invitation set used_at = $2, member_id = $3 where id = $1", [
      one.invitation_id,
      input.now,
      memberId,
    ]);
    joined = true;
  }

  if (one.hub_invitation_id !== null) {
    const used = await useHubInvitation(tx, one.hub_invitation_id, input.email);
    if (used !== "used") return { answer: used };
  }

  // The person of the door the code was for: a membership, or an access to the hub (this address has one of them open).
  const person = (
    await tx.query<{ id: string }>(
      memberId !== null
        ? `select p.id::text from member m join person p on p.id = m.person_id join brain b on b.id = m.brain_id
            where m.id = $1 and m.removed_at is null and p.role = 'customer' and p.disabled_at is null
              and b.life in ('active', 'paused')`
        : "select id::text from person where email = $1 and role = 'customer' and disabled_at is null",
      [memberId ?? input.email],
    )
  )[0];
  if (!person) return { answer: "no_access" };

  // The sign-in writes the session, as ours does (data/people.ts is the one writer of the session table).
  const sessionId = await startSession(tx, {
    personId: person.id,
    tokenSha256: input.tokenSha256,
    now: input.now,
    expiresAt: input.expiresAt,
    ip: input.ip,
    agent: input.agent,
  });

  const place = await customerPlace(tx, sessionId, person.id);
  if (place === null) {
    // A right to the panel, and nothing in it yet: nobody is signed in to an empty page.
    await endCustomerSession(tx, input.tokenSha256, input.now);
    return { answer: "no_access" };
  }

  const { panel } = place;
  if (joined && panel) {
    await writeHistory(tx, {
      brainId: panel.brainId,
      kind: "access",
      act: "join",
      personId: person.id,
      source: "invitation",
      sourceId: one.invitation_id,
      detail: { role: panel.role },
    });
    await writeAudit(tx, person.id, "member.join", `invitation:${one.invitation_id}`, {
      brain_id: panel.brainId,
      role: panel.role,
    });
  }
  if (panel) {
    await writeHistory(tx, {
      brainId: panel.brainId,
      kind: "access",
      act: "sign_in",
      personId: person.id,
      source: "session",
      sourceId: sessionId,
    });
  }
  await writeAudit(tx, person.id, "session.start", `session:${sessionId}`, {
    ...(panel ? { brain_id: panel.brainId } : {}),
    ...(place.hub ? { hub: true } : {}),
  });
  return { answer: "ok", sessionId, place };
}
