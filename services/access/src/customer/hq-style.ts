// HQ's own fonts and --nw-* tokens for a page that is written here and not in apps/hq: taken from the built HQ page's
// style sheet, so no colour is written twice and a new build brings them along.

import type { Assets } from "../platform/types.js";

export async function hqStyle(assets: Assets): Promise<string> {
  const index = await (await assets.get("/index.html"))?.text();
  const sheet = /<link rel="stylesheet"[^>]*href="(\/[^"]+\.css)"/.exec(index ?? "")?.[1];
  const css = sheet && (await (await assets.get(sheet))?.text());
  const rules = css ? css.match(/@font-face\s*\{[^}]*\}|:root\s*\{[^}]*--nw-paper[^}]*\}/g) : null;
  // Not built (a laptop): the page still says what it has to say.
  return rules?.join("") ?? "";
}
