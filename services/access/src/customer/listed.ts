// A stop rule that code answers from one of the customer's own lists in the profile: whom never to contact, and whom they
// work for now (docs/contracts/customer-files.md, "A rule answered from a list"). No page can prove that a brand is not on
// a list, so no agent is asked.
//
// Two ways to be wrong, and both are dear: a wrong stop hides a good brand, a missed one embarrasses the customer. So only
// the same name or the same site is a yes. One that is close is a question for a person. The same comparison finds a second
// case for a brand that has one. Pure.

import { namePacked, nameText } from "../work/name-fold.js";
import type { ProfileFile, StopRule } from "./forms.js";
import { compareSites, siteOf } from "./site.js";

type ListName = NonNullable<StopRule["list"]>;
/** What a case is called, and its own address. */
export type Brand = { names: readonly string[]; address: string | null };
/** The name on the list, and how it stands to the case's. */
export type Found = { how: "same" | "similar"; name: string } | null;

/** One letter more, less or other, or two neighbours that changed places. */
function oneOff(a: string, b: string): boolean {
  if (a.length < b.length) return oneOff(b, a);
  let i = 0;
  while (i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length + 1) return a.slice(i + 1) === b.slice(i);
  if (a.length !== b.length) return false;
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  );
}

/** From this many letters on, one letter off is more likely a slip than another name. */
const LONG_ENOUGH = 5;

/** What stands behind a company's name and names nobody: "Sanayi ve Ticaret A.Ş." */
const FORM =
  /( (a s|as|ltd|sti|limited|anonim|sirketi?|san|sanayi|tic|ticaret|ve|inc|llc|gmbh|plc))+$/;
const wordsOf = (name: string) =>
  nameText(name)
    .replace(FORM, "")
    .split(" ")
    .filter((w) => w !== "");

/** What Turkish hangs on a name, in plain letters: "Teneke" in "Tenekecilik", "Tenekeleri", "Tenekenin". */
const ENDING =
  /^(l[ae]r|c[iu]|l[iu][kg]?|s[iu]z?|[iu]?m([iu]z)?|[iu]?n([iu]z)?|n?[iu]n?|[yn]?[ae]|[dt][ae]n?|y?l[ae])+$/;
/** Longer than this is no ending, and the pattern is not tried on it: a long word could keep it busy for hours. */
const LONGEST_ENDING = 12;
/** A name's last letter may soften before its ending: "Kitap", "Kitabı". */
const SOFT: Record<string, string> = { p: "b", t: "d", k: "g" };

/** How a word stands to one of the other name: the same, the same with an ending, or its first letter alone. */
function wordIs(a: string, b: string): "same" | "ending" | "initial" | null {
  if (a.length > b.length) return wordIs(b, a);
  if (a === b) return "same";
  if (a.length === 1) return b.startsWith(a) ? "initial" : null;
  const soft = a.slice(0, -1) + (SOFT[a.slice(-1)] ?? a.slice(-1));
  if (a.length < 3 || !(b.startsWith(a) || b.startsWith(soft))) return null;
  const rest = b.slice(a.length);
  return rest.length <= LONGEST_ENDING && ENDING.test(rest) ? "ending" : null;
}

/** From this many letters on, a word with an ending is a name's own word also when it stands alone. */
const NAMES_ALONE = 4;

function isSimilar(a: string, b: string): boolean {
  const [short = [], long = []] = [wordsOf(a), wordsOf(b)].toSorted((x, y) => x.length - y.length);
  const how = short.map((w) => {
    const each = long.map((l) => wordIs(w, l));
    return (["same", "ending", "initial"] as const).find((h) => each.includes(h)) ?? null;
  });
  const carries = how.some(
    (h, i) => h === "same" || (h === "ending" && (short[i]?.length ?? 0) >= NAMES_ALONE),
  );
  if (carries && !how.includes(null)) return true;
  const [x, y] = [namePacked(a), namePacked(b)];
  return x !== "" && (x === y || (Math.min(x.length, y.length) >= LONG_ENOUGH && oneOff(x, y)));
}

/** How two brands stand to each other. The same site or the same name is the same brand. */
export function compareBrands(a: Brand, b: Brand): "same_site" | "same_name" | "similar" | null {
  const sites = compareSites(siteOf(a.address), siteOf(b.address));
  if (sites === "same") return "same_site";
  const names = b.names.map(nameText).filter((n) => n !== "");
  if (a.names.some((n) => names.includes(nameText(n)))) return "same_name";
  const close = a.names.some((x) => b.names.some((y) => isSimilar(x, y)));
  return close || sites === "similar" ? "similar" : null;
}

export function findListed(list: ProfileFile[ListName], brand: Brand): Found {
  const each = list.map((e) => ({
    name: e.name,
    is: compareBrands({ names: [e.name], address: e.address ?? null }, brand),
  }));
  const same = each.find((e) => e.is === "same_site" || e.is === "same_name");
  if (same) return { how: "same", name: same.name };
  const similar = each.find((e) => e.is === "similar");
  return similar ? { how: "similar", name: similar.name } : null;
}

type Looked = { list: ListName; day: string; language: string; size: number; found: Found };

/** What the look at the list gave, in the team's language: which list, of which day, and what stood there. */
export function saysOf({ list, day, language, size, found }: Looked): string {
  const { how, name } = found ?? {};
  if (language === "tr") {
    const which = { never_contact: "Aranmayacaklar", clients: "Müşteri" }[list];
    const what =
      how === "same"
        ? `“${name}” orada`
        : how === "similar"
          ? `“${name}” buna benziyor`
          : size === 0
            ? "liste boş"
            : `${size} ad var, bu ad yok`;
    return `${which} listenize bakıldı (${day.split("-").toReversed().join(".")}): ${what}.`;
  }
  const which = { never_contact: "brands never to contact", clients: "clients" }[list];
  const what =
    how === "same"
      ? `“${name}” is on it`
      : how === "similar"
        ? `“${name}” on it is close to this one`
        : size === 0
          ? "it is empty"
          : `${size} names, and this is none of them`;
  return `Looked at your list of ${which} (${day}): ${what}.`;
}
