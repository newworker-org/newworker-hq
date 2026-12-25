// A person and a company, small: a square with the letters of the name, blue for the customer's side, yellow for ours.

import type { HubPerson } from "@hq/contracts";
import { W } from "./words.js";

export type Person = Pick<HubPerson, "id" | "name" | "title" | "side">;

/** A name is empty only after the person was erased. */
export const nameOf = (person: Person) => person.name ?? W.nobody;

/** "Örnek Derya" → "ÖD". The names are written with their capitals, so nothing changes case here. */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0])
    .filter((_, i, all) => i === 0 || i === all.length - 1)
    .join("");

export function Face({
  person,
  small = false,
  quiet = false,
}: {
  person: Person;
  small?: boolean;
  /** The name stands beside it: the square says nothing to who hears the page. */
  quiet?: boolean;
}) {
  const name = nameOf(person);
  return (
    <span
      title={person.title ? `${name}, ${person.title}` : name}
      {...(quiet ? { "aria-hidden": true } : { role: "img", "aria-label": name })}
      className={`num grid flex-none place-items-center font-medium ${small ? "size-7" : "size-8"} ${
        person.side === "ours"
          ? "bg-yellow text-(--nw-on-yellow)"
          : "bg-(--nw-meet-soft) text-(--nw-meet-word)"
      }`}
    >
      {person.name ? initials(person.name) : null}
    </span>
  );
}

/** A square with the name beside it. `line`: what is said of them here ("Katılacak"). */
export function Named({ person, line }: { person: Person; line?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <Face person={person} small quiet />
      <span className="min-w-0 truncate">
        {nameOf(person)}
        {line && <span className="text-grey-5">, {line}</span>}
      </span>
    </span>
  );
}

/** The company's mark: one path on a 24 grid. Without one, the first letter of its name in a square. */
export function CompanyMark({ mark, name }: { mark: string | null; name: string }) {
  if (mark === null)
    return (
      <span
        aria-hidden="true"
        className="num grid size-6 flex-none place-items-center bg-paper font-medium text-night"
      >
        {name[0]}
      </span>
    );
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-6 flex-none" fill="currentColor">
      <path fillRule="evenodd" d={mark} />
    </svg>
  );
}
