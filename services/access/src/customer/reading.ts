// What the writer says about a case (docs/contracts/customer-files.md, "The reading"): the opening lines of its page and one
// line for a part of the file. It is saved as a guess that rests on claims, so it brings no fact of its own, gives no point
// and falls with the claims it names. Pure.

import { isSeen } from "./current.js";
import { type ReadingFile, type VersionFile, workFaults } from "./forms.js";
import { hasName, namesIn } from "./person-name.js";

/** A line of the writer is a claim about this question and the key it is about. No question of a team may begin so. */
export const READING = "reading_";
export const isReading = (question: string) => question.startsWith(READING);
/** A second line for a part of the file: what the part means for the customer. */
export const MEANS = "means_";

/** A claim, as far as a line that rests on it needs to know. */
export type Carrier = {
  no: number;
  question: string;
  mark: "sourced" | "guess" | "unknown";
  who: string;
  /** The newest check. */
  verdict: string | null;
  erased: boolean;
  /** Not replaced by a later claim (current.ts). */
  current: boolean;
  /** Everything it rests on stands too, all the way down (current.ts). */
  grounded: boolean;
  value: string | null;
  aboutPerson: string | null;
  /** Every word of it that holds a number a line may repeat: its text, value, quote and days. */
  words: string;
};

/** The whole numbers in a text. "1.500" is 1500, and a day gives its three parts. */
const numbers = (text: string) =>
  (text.replace(/(\d)\.(?=\d{3}(?!\d))/g, "$1").match(/\d+/g) ?? []).map(Number);

/** Why a line cannot rest on this claim, or null when it can. */
export function whyNot(c: Omit<Carrier, "no" | "value" | "aboutPerson" | "words">): string | null {
  if (c.erased) return "it was erased";
  if (isReading(c.question)) return "it is the writer's own";
  if (!c.current) return "a later claim took its place";
  if (c.verdict === "does_not_hold") return "it fell in its check";
  if (!c.grounded) return "something it rests on doesn't stand";
  if (isSeen(c)) return null;
  return c.verdict === "cannot_open"
    ? "the checker could not open its page"
    : "nobody has checked it";
}

/** Whom a claim names stands on the page once, in the claim itself, where an erase finds it. */
export function peopleNamed(
  claims: readonly Pick<Carrier, "no" | "question" | "value" | "aboutPerson">[],
  team: VersionFile["team"],
): { no: number; name: string }[] {
  const asked = team.questions.filter((q) => q.about === "person" && q.answer === "name");
  return claims.flatMap((c) => {
    if (c.aboutPerson === null || c.value === null) return [];
    const isAsked = asked.some((q) => q.key === c.question);
    return namesIn(c.value, isAsked).map((name) => ({ no: c.no, name }));
  });
}
/** The name of a person that stands in one of these texts, and the claim that says it. */
export const nameWithin = (texts: readonly string[], named: ReturnType<typeof peopleNamed>) =>
  named.find((n) => texts.some((t) => hasName(t, n.name)));

/** Who does a step, and by when: "Müşteri direktörü; bu hafta". */
export function stepOf(because: string | null): { who: string; when: string } | null {
  const [who, when, ...more] = (because ?? "").split(";").map((t) => t.trim());
  return who && when && more.length === 0 ? { who, when: when.replace(/\.$/, "") } : null;
}

/** What must hold between a writer's file, the team's version and the claims of the case. */
export function readingFaults(
  file: ReadingFile,
  { team, profile }: VersionFile,
  claims: readonly Carrier[],
): string[] {
  const faults = workFaults(file.work);
  const say = (text: string) => faults.push(text);
  if (!team.agents.some((a) => a.key === file.by.agent))
    say(`by: the team has no agent "${file.by.agent}"`);
  const opening = (team.front?.opening ?? []).map((o) => o.key);
  const parts = new Map(team.file_parts.map((p) => [p.key, p.name]));
  const partOf = new Map(team.questions.map((q) => [q.key, q.part]));
  const means = new Set([...parts.keys()].map((k) => MEANS + k));
  const named = peopleNamed(claims, team);
  const steps = new Set(team.front?.brief?.steps ?? []);

  const seen = new Set<string>();
  for (const l of file.lines) {
    if (seen.has(l.about)) say(`lines: "${l.about}" stands twice`);
    seen.add(l.about);
    if (!opening.includes(l.about) && !parts.has(l.about) && !means.has(l.about))
      say(`lines: "${l.about}" is no opening line and no part of the file`);
    const mine = l.claims.flatMap((no) => {
      const c = claims.find((x) => x.no === no);
      if (!c) say(`${l.about}: there is no claim ${no} in this case`);
      return c ?? [];
    });
    for (const c of mine) {
      const why = whyNot(c);
      if (why) say(`${l.about}: claim ${c.no} does not stand: ${why}`);
    }
    if (mine.length > 0 && mine.every((c) => c.mark === "guess"))
      say(`${l.about}: it rests on guesses alone`);
    if (steps.has(l.about) && stepOf(l.because) === null)
      say(`${l.about}: "because" of a step is who does it, a semicolon, and by when`);
    if (parts.has(l.about) && !mine.some((c) => partOf.get(c.question) === l.about))
      say(`${l.about}: none of its claims belongs to this part`);
    const known = l.profile.flatMap((k) => {
      const there = profile.lines.find((x) => x.key === k);
      if (!there) say(`${l.about}: profile.yaml has no line "${k}"`);
      return there?.says ?? [];
    });
    const said = new Set(numbers([...mine.map((c) => c.words), ...known].join(" ")));
    for (const n of new Set(numbers(`${l.text} ${l.because}`)))
      if (!said.has(n)) say(`${l.about}: ${n} stands in none of what it names`);
    for (const c of named)
      if ([l.text, l.because].some((t) => hasName(t, c.name)))
        say(
          `${l.about}: a person's name stands in it (claim ${c.no}). The page shows the claim itself`,
        );
  }
  return faults;
}
