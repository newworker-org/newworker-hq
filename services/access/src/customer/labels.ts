// A claim that touches a person carries their label ("p1"), also when the name stands only in its quote or in the title or the
// address of its page. So an erase takes the whole claim, and not the name alone. Code knows a name as soon as one claim
// gives it with a label. A file without the label is refused, and in a run code writes it (case-run/claims.ts). Pure.

import { nameWords } from "../work/name-fold.js";
import type { HandedClaim, TeamFile } from "./forms.js";
import { blankAddress, hasName, namesIn } from "./person-name.js";

export type Person = { label: string; name: string };
/** The people the case named before, and what the company itself is called: its names, its address. */
export type Known = { people: readonly Person[]; company: readonly string[] };

const isIn = (name: string, texts: readonly (string | null | undefined)[]) =>
  texts.some((t) => t && hasName(t, name));
const sameName = (a: string, b: string) => nameWords(a).join(" ") === nameWords(b).join(" ");
const isInAddress = (name: string, address: string) => blankAddress(address, name) !== address;

/**
 * Whom these claims name. An answer to a question about people says it. For a label without one, the value of another
 * answer does, such as the face of a rival's film, when it is the only name under that label: it may also be an agency
 * that the person chose. And only a whole name of two words or more: many a surname is a brand too.
 */
export function peopleIn(
  claims: readonly {
    question: string;
    about_person?: string | null | undefined;
    value?: string | null | undefined;
  }[],
  team: Pick<TeamFile, "questions">,
  known: readonly Person[] = [],
): Person[] {
  const about = new Set(team.questions.filter((q) => q.about === "person").map((q) => q.key));
  const given = claims.flatMap((c) => {
    if (!c.about_person || !c.value) return [];
    const [name] = namesIn(c.value, false);
    if (!name || nameWords(name).length < 2) return [];
    return [{ label: c.about_person, name, asked: about.has(c.question) }];
  });
  const named = new Set([...known, ...given.filter((g) => g.asked)].map((p) => p.label));
  const isOnly = ({ label, name }: Person) =>
    given.every((g) => g.label !== label || sameName(g.name, name));
  return given
    .filter((g) => g.asked || (!named.has(g.label) && isOnly(g)))
    .map(({ label, name }) => ({ label, name }));
}

/**
 * Whose name stands in a claim that has no label, by the claim's key. Where the agent looked doesn't count: the page says
 * nothing about the claim, and an erase looks there by name. A brand called like its founder is the brand.
 */
export function unlabelled(
  claims: readonly HandedClaim[],
  team: Pick<TeamFile, "questions">,
  { people, company }: Known,
): Map<string, string> {
  const known = [...people, ...peopleIn(claims, team, people)].filter(
    ({ name }) => !isIn(name, company) && !company.some((own) => isInAddress(name, own)),
  );
  const found = new Map<string, string>();
  for (const c of claims) {
    if (c.about_person) continue;
    const { source } = c;
    const who = known.find(
      ({ name }) =>
        isIn(name, [c.text, c.value, c.quote, c.basis, source?.title]) ||
        (source && isInAddress(name, source.address)),
    );
    if (who) found.set(c.key, who.label);
  }
  return found;
}
