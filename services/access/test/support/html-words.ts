// Reads the words out of a page of ours, as somebody who looks at it does.

import { expect } from "vitest";

/** The words between the tags, one line for each piece. */
export const words = (html: string) =>
  html
    .replace(/<head>.*?<\/head>/s, "")
    .replace(/<[^>]*>/g, "\n")
    .replace(
      /&(amp|lt|gt|quot|#39);/g,
      (_, c) => ({ amp: "&", lt: "<", gt: ">", quot: '"' })[c as string] ?? "'",
    )
    .replace(/\s*\n\s*/g, "\n")
    .trim();
/** Each of these stands after the one before it. */
export const inOrder = (text: string, ...parts: string[]) => {
  let at = 0;
  for (const p of parts) {
    const found = text.indexOf(p, at);
    expect(found, `"${p}" after:\n${text.slice(0, at)}`).toBeGreaterThan(-1);
    at = found + p.length;
  }
};
