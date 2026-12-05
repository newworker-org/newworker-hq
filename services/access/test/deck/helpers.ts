import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MAX, type Slots } from "../../src/deck/slots.js";

const here = dirname(fileURLToPath(import.meta.url));
export const DECK_DIR = join(here, "../../src/deck");
export const sample = (): Slots =>
  JSON.parse(readFileSync(join(DECK_DIR, "sample.ornek.json"), "utf8"));

/** Natural Turkish words cut to exactly n characters (never ending on a space). */
export function words(n: number, upper = false): string {
  const base = "örnek sözcük ve kısa bir cümle için yazılmış metin ";
  let s = "";
  while (s.length < n + 2) s += base;
  s = s.slice(0, n).trimEnd();
  while (s.length < n) s += "e";
  return upper ? s.toUpperCase() : s;
}

/** The sample with every text slot filled to its longest length. */
export function fullSlots(): Slots {
  const s = sample();
  const w = words;
  s.company.name = w(MAX.companyName);
  s.company.host = w(MAX.host).replace(/ /g, "-");
  for (const a of s.cover.areas) {
    a.label = w(MAX.areaLabel);
    a.short = w(MAX.areaShort);
  }
  s.world.tag = w(MAX.worldTag, true);
  s.world.line.text = w(MAX.worldText);
  s.moments = s.moments.map(() => ({
    name: w(MAX.momentName),
    without: w(MAX.momentWithout),
    with: w(MAX.momentWith),
  }));
  s.answer.question = w(MAX.question);
  s.answer.items = s.answer.items.map((i, k) => ({
    ...i,
    head: w(MAX.answerHead),
    text: w(k === 0 ? MAX.answerText : 70),
  }));
  s.answer.sources = s.answer.sources.map(() => ({
    name: w(MAX.sourceName),
    date: w(MAX.sourceDate, true),
  }));
  s.answer.unknown.text = w(MAX.unknownText);
  s.memory.goes = s.memory.goes.map(() => ({ name: w(MAX.memoryName), note: w(MAX.memoryNote) }));
  s.memory.stays = s.memory.stays.map(() => ({ name: w(MAX.memoryName), note: w(MAX.memoryNote) }));
  s.memory.stale = {
    claims: s.memory.stale.claims,
    question: w(MAX.staleQuestion),
    closedLabel: w(MAX.staleLabel, true),
    closedText: w(MAX.staleText),
    currentText: w(MAX.staleText),
  };
  s.teams = s.teams.map((t) => ({ ...t, name: w(MAX.teamName), text: w(MAX.teamText) }));
  s.firstTeam.name = w(MAX.firstTeamName);
  s.firstTeam.agents = s.firstTeam.agents.map(() => ({
    verb: w(MAX.agentVerb),
    text: w(MAX.agentText),
  }));
  s.firstTeam.person = { verb: w(MAX.agentVerb), text: w(MAX.agentText) };
  s.firstTeam.shifts = s.firstTeam.shifts.map((x) => ({
    ...x,
    label: w(MAX.shiftLabel, true),
    today: w(MAX.shiftToday),
    with: w(MAX.shiftWith),
  }));
  s.partners = s.partners.map((p) => ({ ...p, name: w(MAX.partner, true) }));
  return s;
}

/** An item of a list that must be there. */
export function at<T>(list: readonly T[], i: number): T {
  const v = list[i];
  if (v === undefined) throw new Error(`no item ${i}`);
  return v;
}
