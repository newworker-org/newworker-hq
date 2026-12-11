// C2.3: a Brain's people as its Sahip (places/Invite.tsx) and our founders (settings/People.tsx) see them: who is in,
// who is invited and for how long, and the seats. A held invitation (0066) is a line like any other, and no line says
// whether a mail went: "Davet edildi" is true of every invitation.

import type { BrainPeopleReply } from "@hq/contracts";

export const PEOPLE_WORDS = {
  list: "Kişi listesi",
  count: (n: number, seats: number) => `${n} / ${seats} kişi`,
  countNoLimit: (n: number) => `${n} kişi`,
  joined: "Katıldı",
  invited: (days: number) => `Davet edildi · ${days} gün geçerli`,
  owner: "Sahip",
  member: "Üye",
} as const;

const DAY_MS = 86_400_000;

/** Whole days an invitation still holds, at least 1 while it is open. */
export const daysLeft = (expiresAt: string, now: Date): number =>
  Math.max(1, Math.ceil((Date.parse(expiresAt) - now.getTime()) / DAY_MS));

/** Seats still free, or null when the package names none. */
export const seatsLeft = (reply: BrainPeopleReply): number | null =>
  reply.seats === null ? null : Math.max(0, reply.seats - reply.people.length);

export function PeopleList({ reply, now = new Date() }: { reply: BrainPeopleReply; now?: Date }) {
  return (
    <section aria-label={PEOPLE_WORDS.list} className="grid gap-2">
      <p data-seats="" className="text-name text-grey-5">
        {reply.seats === null
          ? PEOPLE_WORDS.countNoLimit(reply.people.length)
          : PEOPLE_WORDS.count(reply.people.length, reply.seats)}
      </p>
      <ul className="border-t border-grey-2">
        {reply.people.map((p) => (
          <li
            key={`${p.state}:${p.email}`}
            className="grid grid-cols-[1fr_auto] items-center gap-3 border-b border-grey-2 py-2 text-name"
          >
            <span className="min-w-0 truncate text-paper">
              {p.name ?? p.email}
              <span className="text-grey-5">
                {" · "}
                {p.role === "owner" ? PEOPLE_WORDS.owner : PEOPLE_WORDS.member}
              </span>
            </span>
            <span className="text-grey-5">
              {p.state === "joined" || p.expires_at === null
                ? PEOPLE_WORDS.joined
                : PEOPLE_WORDS.invited(daysLeft(p.expires_at, now))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
