// What a link says of the place it leads to, and what a file is called on the page of a case. Pure.
//
// A report is often made out of an older one and keeps its title inside: one of September calls itself "30.06.2022", the
// next "PowerPoint Presentation". Whoever put the link to it on a page wrote for readers. So the link's words come first,
// where they say more than that there is something to load, and before them what stands beside a link that is an icon.

import type { Link } from "./types.js";

/** Words that only say what a click does, in which form the file comes, and that a picture of it stands there. Every "ı" is an "i" here. */
const CLICK =
  /^(pdf|excel|xlsx?|docx?|mb|kb|icon|ikon\p{L}*|simge\p{L}*|indir\p{L}*|yükle\p{L}*|görüntüle\p{L}*|incele\p{L}*|aç\p{L}*|oku\p{L}*|tikla\p{L}*|buradan|burada|için|lütfen|dosya\p{L}*|belge\p{L}*|rapor\p{L}{0,3}|detay\p{L}*|devam\p{L}*|download|click|here|view|open|read|more|file|the|to)$/u;

export const says = (words: string) =>
  words
    .toLocaleLowerCase("tr")
    .replaceAll("ı", "i")
    .split(/[^\p{L}]+/u)
    .some((w) => w.length > 1 && !CLICK.test(w));

export const fileTitle = (link: Omit<Link, "address"> | null, own: string): string =>
  [link?.row, link?.words].find((words) => words !== undefined && says(words)) ?? own;
