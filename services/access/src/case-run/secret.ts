// Whom a customer looks at is their secret. A search service, and a site we put words into, see what an agent types: so the
// customer's own name never stands in it, however it is written. Pure.

import { endsAs } from "../customer/ending.js";
import { nameWords } from "../work/name-fold.js";

/** Whether words an agent wants to send out name the customer. The brand's own name may hold a word of theirs. */
export function namesCustomer(
  text: string,
  customer: { names: readonly string[]; site: string | null },
  brand: readonly string[],
): boolean {
  const words = without(nameWords(text), brand.map(nameWords));
  const theirs = [...customer.names, ...(customer.site ? [customer.site.split(".")[0] ?? ""] : [])];
  return theirs.map(nameWords).some((name) => {
    if (name.length === 0) return false;
    const last = name.length - 1;
    return words.some(
      (word, i) =>
        endsAs(name.join(""), word) !== null ||
        name.every((w, j) => {
          const there = words[i + j] ?? "";
          return j === last ? endsAs(w, there) !== null : w === there;
        }),
    );
  });
}

/** The words without each place where one of these names stands whole. */
function without(words: readonly string[], names: readonly (readonly string[])[]): string[] {
  const left: string[] = [];
  for (let i = 0; i < words.length; ) {
    const name = names
      .filter((n) => n.length > 0 && n.every((w, j) => words[i + j] === w))
      .toSorted((a, b) => b.length - a.length)[0];
    if (name) {
      // A gap stays: what stood on both sides of the brand's name are no two words of one name.
      left.push("");
      i += name.length;
    } else left.push(words[i++] ?? "");
  }
  return left;
}
