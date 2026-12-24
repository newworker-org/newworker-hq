// What Turkish hangs on a name, for the places that look for one in a text: "Teneke" in "Tenekecilik", "Tenekeleri" and
// "Tenekenin", "Kitap" in "Kitabı". Words come in plain small letters (nameText). Pure.

const ENDING =
  /^(l[ae]r|c[iu]|l[iu][kg]?|s[iu]z?|[iu]?m([iu]z)?|[iu]?n([iu]z)?|n?[iu]n?|[yn]?[ae]|[dt][ae]n?|y?l[ae])+$/;
/** Longer than this is no ending, and the pattern is not tried on it: a long word could keep it busy for hours. */
const LONGEST_ENDING = 12;
/** A name's last letter may soften before its ending: "Kitap", "Kitabı". */
const SOFT: Record<string, string> = { p: "b", t: "d", k: "g" };

/** Whether the word is the name's word, or that word with an ending. Two letters are too few for one. */
export function endsAs(name: string, word: string): "same" | "ending" | null {
  if (name === word) return "same";
  const soft = name.slice(0, -1) + (SOFT[name.slice(-1)] ?? name.slice(-1));
  if (name.length < 3 || !(word.startsWith(name) || word.startsWith(soft))) return null;
  const rest = word.slice(name.length);
  return rest.length <= LONGEST_ENDING && ENDING.test(rest) ? "ending" : null;
}
