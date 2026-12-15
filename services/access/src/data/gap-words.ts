// B-S6 (esad, 15 Dec 2026, 1:43 PM UTC, card "Hide the words, keep the gap"): a gap an Ask left stays a gap, and
// research still takes it up, but no person reads the question that made it. Its words are the asker's own, and a
// chat is its starter's only (B-S4); the starter has them in the chat. Everyone, the starter included, reads the same
// neutral line, which names the area only: "Açık soru: ‹alan›", and as its body "‹alan› alanında yanıtsız bir soru."
//
// A gap the Answerer wrote (claim.worker 'answerer') is masked wherever a person reads it, old rows too: before B-S6
// the Answerer wrote the question into short and body, and no migration rewrites them. Since B-S6 it writes the
// neutral line itself (data/answer.ts, writeAnswer). The research worker, a machine, still reads the question from
// the answer row (data/rounds.ts), between DATA lines and never into a step.
//
// Fixed SQL only: the alias is code's, never a value.

/** True when claim alias `c` is a gap an Ask left. */
export const askGap = (c: string) => `(${c}.kind = 'gap' and ${c}.worker = 'answerer')`;

/** The name the Brain of claim alias `c` gives its area (its own name, else the kind's), else the area's code. */
export const areaName = (c: string) =>
  `coalesce((select coalesce(bs.name, s.name)
               from brain b
               join section s on s.brain_kind = b.kind and s.code = ${c}.section_code
               left join brain_section bs on bs.brain_id = b.id and bs.code = s.code
              where b.id = ${c}.brain_id), ${c}.section_code)`;

/** The neutral short line of a gap an Ask left, at most 48 characters (claim.short). */
export const askGapShort = (c: string) => `left('Açık soru: ' || ${areaName(c)}, 48)`;

/** The neutral body of a gap an Ask left. */
export const askGapBody = (c: string) => `(${areaName(c)} || ' alanında yanıtsız bir soru.')`;

/** A claim's short line as a person may read it: the neutral line for a gap an Ask left. */
export const shownShort = (c: string) =>
  `(case when ${askGap(c)} then ${askGapShort(c)} else ${c}.short end)`;

/** A claim's body as a person may read it: the neutral body for a gap an Ask left. */
export const shownBody = (c: string) =>
  `(case when ${askGap(c)} then ${askGapBody(c)} else ${c}.body end)`;
