// Bilmediklerimiz: the open gaps, then the questions no fact answers. Always drawn.

import { Lines } from "./Lines.js";
import { WORDS } from "./words.js";

export function Unknowns({
  slug,
  gaps,
  holes,
}: {
  slug: string;
  gaps: readonly { text: string; claims: readonly string[] }[];
  /** Null while the Map that holds them is still being read: no sentence yet. */
  holes: readonly string[] | null;
}) {
  return (
    <section aria-label={WORDS.unknowns} className="grid gap-2 border-t border-grey-2 pt-4">
      <h2 className="lbl text-grey-5">{WORDS.unknowns}</h2>
      {gaps.length > 0 && <Lines slug={slug} lines={gaps} />}
      {holes !== null && holes.length > 0 && (
        <div className="grid gap-1">
          <h3 className="text-num text-grey-5">{WORDS.holes}</h3>
          <ul>
            {holes.map((h) => (
              <li key={h} className="max-w-[62ch] py-1 text-name leading-normal text-grey-6">
                {h}
              </li>
            ))}
          </ul>
        </div>
      )}
      {gaps.length === 0 && holes !== null && holes.length === 0 && (
        <p className="text-name text-grey-6">{WORDS.noUnknowns}</p>
      )}
    </section>
  );
}
