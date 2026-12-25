// The round that deletes the words of pages a customer's team read some days ago (docs/page-reader.md).

import type { Data } from "../data/index.js";
import type { PagesConfig } from "../pages/config.js";
import { readPagesConfig } from "../pages/config.js";
import type { Clock } from "../platform/types.js";

const last = new WeakMap<object, number>();
export const PAGE_WORDS_EVERY_MS = 60 * 60_000;

/** Like the other rounds: at most once an hour, and a failure is logged and tried again on the next one. */
export async function pageWordsRound(deps: {
  data: Pick<Data, "forgetPages">;
  clock: Clock;
  log: (line: string) => void;
  config?: Pick<PagesConfig, "wordsDays">;
}): Promise<number> {
  const now = deps.clock.now();
  if (now.getTime() - (last.get(deps.data) ?? Number.NEGATIVE_INFINITY) < PAGE_WORDS_EVERY_MS)
    return 0;
  last.set(deps.data, now.getTime());
  try {
    const { wordsDays } = deps.config ?? readPagesConfig();
    const gone = await deps.data.forgetPages(wordsDays, now);
    if (gone > 0) deps.log(`pages read ${wordsDays} days ago: the words of ${gone} deleted`);
    return gone;
  } catch (cause) {
    deps.log(
      `the round of page words failed, the next one tries again: ${cause instanceof Error ? cause.name : "error"}`,
    );
    return 0;
  }
}
