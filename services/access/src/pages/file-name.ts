// What a file is called on the page of a case. Pure.
//
// A report is often made out of an older one and keeps its title inside: one of September calls itself "30.06.2022", the
// next "PowerPoint Presentation". Whoever put the link to it on a page wrote for readers. So the link's words come first,
// where they say more than that there is something to load.

/** Words that only say what a click does, and in which form the file comes. Every "ı" is an "i" here. */
const CLICK =
  /^(pdf|mb|kb|indir\p{L}*|yükle\p{L}*|görüntüle\p{L}*|incele\p{L}*|aç\p{L}*|oku\p{L}*|tikla\p{L}*|buradan|burada|için|lütfen|dosya\p{L}*|belge\p{L}*|rapor\p{L}{0,3}|detay\p{L}*|devam\p{L}*|download|click|here|view|open|read|more|file|the|to)$/u;

const says = (words: string) =>
  words
    .toLocaleLowerCase("tr")
    .replaceAll("ı", "i")
    .split(/[^\p{L}]+/u)
    .some((w) => w.length > 1 && !CLICK.test(w));

export const fileTitle = (link: string | null, own: string): string =>
  link !== null && says(link) ? link : own;
