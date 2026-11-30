// Gives each passages-only record its one title fact (data/title-facts.ts). No model call: code only.

import type { Data } from "../data/index.js";
import { titleLine } from "../data/title-facts.js";

export type TitleFactResult = { written: number; noTitle: number; section: string };

export async function loadTitleFacts(input: {
  data: Data;
  brainId: string;
  section?: string | undefined;
  say: (line: string) => void;
}): Promise<TitleFactResult> {
  const { data, brainId, say } = input;
  const sections = await data.sectionsOfBrain(brainId);
  const section = input.section ?? sections[0]?.code;
  if (!section || !sections.some((s) => s.code === section)) {
    throw new Error(`the Brain has no area "${input.section ?? ""}"`);
  }
  const sources = await data.recordsWithoutFact(brainId, 50_000);
  const facts: { recordId: string; passageId: string; title: string }[] = [];
  let noTitle = 0;
  for (const s of sources) {
    const title = titleLine(s.body);
    if (title === null) noTitle++;
    else facts.push({ recordId: s.recordId, passageId: s.passageId, title });
  }
  let written = 0;
  for (let i = 0; i < facts.length; i += 500) {
    written += await data.writeTitleFacts(brainId, section, facts.slice(i, i + 500));
    say(`facts: ${written} written`);
  }
  return { written, noTitle, section };
}
