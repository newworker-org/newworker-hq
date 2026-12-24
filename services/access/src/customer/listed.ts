// A stop rule that code answers from one of the customer's own lists in the profile: whom never to contact, and whom they
// work for now (docs/contracts/customer-files.md, "A rule answered from a list"). No page can prove that a brand is not on
// a list, so no agent is asked.
//
// Two ways to be wrong, and both are dear: a wrong stop hides a good brand, a missed one embarrasses the customer. So only
// the same name or the same address is a yes. A name that is close is a question for a person. Pure.

import { keyOf, normalise } from "../search/address.js";
import { namePacked, nameText, nameWords } from "../work/name-fold.js";
import type { ProfileFile, StopRule } from "./forms.js";

type ListName = NonNullable<StopRule["list"]>;
/** What a case is called, and its own address. */
export type Brand = { names: readonly string[]; address: string | null };
/** The name on the list, and how it stands to the case's. */
export type Found = { how: "same" | "similar"; name: string } | null;

/** The form in which two addresses are compared: "http://www.ornek.example/" and "https://ornek.example" are one. */
export const addressKey = (address: string | null | undefined): string | null => {
  const url = address ? normalise(address) : null;
  return url && keyOf(url).replace(/^https?:\/\/(www\.)?/, "");
};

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

function isSimilar(a: string, b: string): boolean {
  const [short = [], long = []] = [nameWords(a), nameWords(b)].toSorted(
    (x, y) => x.length - y.length,
  );
  if (short.length === 0) return false;
  if (short.every((w) => long.includes(w))) return true;
  const [x, y] = [namePacked(a), namePacked(b)];
  return x === y || (Math.min(x.length, y.length) >= LONG_ENOUGH && oneOff(x, y));
}

export function findListed(list: ProfileFile[ListName], brand: Brand): Found {
  const names = brand.names.map(nameText).filter((n) => n !== "");
  const address = addressKey(brand.address);
  const same = list.find(
    (e) =>
      names.includes(nameText(e.name)) || (address !== null && addressKey(e.address) === address),
  );
  if (same) return { how: "same", name: same.name };
  const similar = list.find((e) => brand.names.some((n) => isSimilar(e.name, n)));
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
          ? `benzer bir ad var, “${name}”`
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
        ? `a similar name is on it, “${name}”`
        : size === 0
          ? "it is empty"
          : `${size} names, and this is none of them`;
  return `Looked at your list of ${which} (${day}): ${what}.`;
}
