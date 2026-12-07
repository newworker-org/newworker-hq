// Bilmediklerimiz: the open gaps, then the questions no fact answers. Always drawn.

import { Fold } from "../sheets/parts.js";
import { Lines } from "./Lines.js";
import { LINES_FIRST, WORDS } from "./words.js";

/** A question no fact answers. Its key is its area and its code: one label may stand in two areas. */
export type Hole = { section_code: string; question_code: string; label: string };

export function Unknowns({
  slug,
  gaps,
  holes,
}: {
  slug: string;
  gaps: readonly { text: string; claims: readonly string[] }[];
  /** Null while the Map that holds them is still being read: no sentence yet. */
  holes: readonly Hole[] | null;
}) {
  return (
    <section aria-label={WORDS.unknowns} className="grid gap-2 border-t border-grey-2 pt-4">
      <h2 className="lbl text-grey-5">{WORDS.unknowns}</h2>
      {gaps.length > 0 && <Lines slug={slug} lines={gaps} />}
      {holes !== null && holes.length > 0 && (
        <div className="grid gap-1">
          <h3 className="text-num text-grey-5">{WORDS.holes}</h3>
          <Fold
            items={holes}
            first={LINES_FIRST}
            row={(h) => (
              <li
                key={`${h.section_code}:${h.question_code}`}
                className="max-w-[62ch] py-1 text-name leading-normal text-grey-6"
              >
                {h.label}
              </li>
            )}
          />
        </div>
      )}
      {gaps.length === 0 && holes !== null && holes.length === 0 && (
        <p className="text-name text-grey-6">{WORDS.noUnknowns}</p>
      )}
    </section>
  );
}
