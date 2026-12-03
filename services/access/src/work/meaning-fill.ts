// Gives the facts and passages of one Brain their meaning (pnpm meaning:fill). Rows with no meaning only,
// unless "again". The texts are sorted by length inside each page, so a batch has little padding. Every batch
// is one call through the money wrapper's meaning door (a step at price 0), then one write in the Brain.
// A call that is refused or fails stops the fill and says why: nothing is skipped in silence. Run it again to go on.

import type { Data } from "../data/index.js";
import type { MeaningKind } from "../data/meaning.js";
import { LINE_BUILD, lineText, passageLine } from "../load/line.js";
import { MEANING_BATCH, type Meaning, vectorText } from "../model/meaning.js";

const PAGE = 128;

export type FillResult = {
  ok: boolean;
  done: { facts: number; passages: number };
  /** Why it stopped early, in plain words. Null when it ran to the end. */
  stopped: string | null;
};

export async function fillMeanings(input: {
  data: Data;
  meaning: Meaning;
  brainId: string;
  task: { id: string; worker: string };
  only?: MeaningKind | undefined;
  again?: boolean | undefined;
  /**
   * Task S3, a whole swap: every passage of the Brain (or of "recordIds", when not null) is given a meaning made
   * from its line of context and its body, whatever meaning it had. "after" goes on after a passage id.
   * Passages only. The stored text is not changed.
   */
  line?: { recordIds: string[] | null; after?: string | null } | undefined;
  say: (line: string) => void;
}): Promise<FillResult> {
  const { data, meaning, brainId, task, say } = input;
  const done = { facts: 0, passages: 0 };
  if (input.line)
    return fillWithLine(input as typeof input & { line: NonNullable<typeof input.line> });
  const kinds: MeaningKind[] = input.only ? [input.only] : ["facts", "passages"];
  for (const kind of kinds) {
    let after: string | null = null;
    for (;;) {
      const page = await data.rowsWithoutMeaning(brainId, kind, {
        after,
        limit: PAGE,
        again: input.again === true,
      });
      if (page.length === 0) break;
      after = page[page.length - 1]?.id ?? null;
      const byLength = [...page].sort((a, b) => a.text.length - b.text.length);
      for (let i = 0; i < byLength.length; i += MEANING_BATCH) {
        const batch = byLength.slice(i, i + MEANING_BATCH);
        const got = await meaning.embed({
          task: { id: task.id, brainId, worker: task.worker },
          target: `meaning:${kind}`,
          texts: batch.map((b) => b.text),
        });
        if (!got.ok) {
          return { ok: false, done, stopped: `${got.why}: ${got.reason}` };
        }
        await data.writeMeanings(
          brainId,
          kind,
          batch.map((b, n) => ({ id: b.id, vector: vectorText(got.vectors[n] ?? []) })),
        );
        done[kind] += batch.length;
      }
      say(`${kind}: ${done[kind]} done`);
    }
  }
  return { ok: true, done, stopped: null };
}

async function fillWithLine(input: {
  data: Data;
  meaning: Meaning;
  brainId: string;
  task: { id: string; worker: string };
  line: { recordIds: string[] | null; after?: string | null | undefined };
  say: (line: string) => void;
}): Promise<FillResult> {
  const { data, meaning, brainId, task, say } = input;
  const done = { facts: 0, passages: 0 };
  let after: string | null = input.line.after ?? null;
  let noLine = 0;
  for (;;) {
    const page = await data.passagesForLine(brainId, {
      after,
      limit: PAGE,
      recordIds: input.line.recordIds,
    });
    if (page.length === 0) break;
    after = page[page.length - 1]?.id ?? null;
    const made = page.map((p) => {
      const line = passageLine({
        title: p.title,
        context: p.context,
        firstBody: p.firstBody,
        docDate: p.docDate,
        dateBasis: p.dateBasis,
      });
      if (line === null) noLine++;
      return { id: p.id, text: lineText(line, p.body) };
    });
    const byLength = [...made].sort((a, b) => a.text.length - b.text.length);
    for (let i = 0; i < byLength.length; i += MEANING_BATCH) {
      const batch = byLength.slice(i, i + MEANING_BATCH);
      const got = await meaning.embed({
        task: { id: task.id, brainId, worker: task.worker },
        target: "meaning:passages",
        texts: batch.map((b) => b.text),
      });
      if (!got.ok) return { ok: false, done, stopped: `${got.why}: ${got.reason}` };
      await data.writeMeanings(
        brainId,
        "passages",
        batch.map((b, n) => ({ id: b.id, vector: vectorText(got.vectors[n] ?? []) })),
        LINE_BUILD,
      );
      done.passages += batch.length;
    }
    say(`passages with the line: ${done.passages} done (${noLine} had no line), last id ${after}`);
  }
  return { ok: true, done, stopped: null };
}
