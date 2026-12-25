// Whether words stand on a page.

/** Spaces, line breaks and kinds of quotation marks and dashes don't count. Every letter does. */
export const even = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, "")
    .replace(/[“”„‟«»＂]/g, '"')
    .replace(/[‘’‚‛`´′]/g, "'")
    .replace(/[‐‑‒–—―−]/g, "-")
    .replaceAll("…", "...")
    .replace(/\s+/g, " ")
    .trim();
