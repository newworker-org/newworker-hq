// Whether two answers speak of the same event. Some points hold only while another question stays open, such as those for a
// new product while no film for it is out. The answer to that question takes them along when it is about the same event, and
// says nothing about another one (docs/contracts/customer-files.md, "The score"). Pure.

/** A claim an answer names. `on` is the day of its event, written 2026-12-25. */
export type Told = { id: string; event: string | null; on: string | null };

/**
 * The same claim, one that puts the other right, or one that tells the same kind of event on the same day, as a second page
 * does. `corrects`: the claims this one was handed in to correct.
 */
export function speakOfOneEvent(
  one: readonly Told[],
  other: readonly Told[],
  corrects: (id: string) => readonly string[],
): boolean {
  /** The claim, and all that it stands in for. */
  const chain = (id: string, seen = new Set<string>()): Set<string> => {
    if (seen.has(id)) return seen;
    seen.add(id);
    for (const before of corrects(id)) chain(before, seen);
    return seen;
  };
  const events = (claims: readonly Told[]) => claims.filter((c) => c.event !== null);
  const isSame = (a: Told, b: Told) => {
    if (a.event === b.event && a.on !== null && a.on === b.on) return true;
    const its = chain(b.id);
    return [...chain(a.id)].some((id) => its.has(id));
  };
  return events(one).some((a) => events(other).some((b) => isSame(a, b)));
}
