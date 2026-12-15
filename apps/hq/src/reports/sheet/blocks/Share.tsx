// One bar split into parts; what is not named is grey.

import { areaColour, BG, PLAIN } from "../areas.js";
import { grow } from "../grow.js";
import type { Line, ShareData } from "../types.js";
import { WORDS } from "../words.js";
import { BlockFrame } from "./Frame.js";

export function Share({ title, data }: { title: Line; data: ShareData }) {
  const sum = data.parts.reduce((all, part) => all + part.pct, 0);
  const rest = Math.max(0, 100 - sum);
  const parts = data.parts.map((part, i) => ({
    ...part,
    bg: BG[part.area ? areaColour(part.area) : (PLAIN[i % PLAIN.length] ?? 3)],
  }));
  return (
    <BlockFrame title={title} what={WORDS.what.share(data.of)}>
      <div aria-hidden="true" className="flex h-7 bg-grey-3">
        {parts.map((part) => (
          <div
            key={part.label}
            className={`basis-0 ${grow(part.pct)} flex items-center ps-2 num font-medium text-night ${part.bg}`}
          >
            {part.pct >= 7 ? `%${part.pct}` : ""}
          </div>
        ))}
        {rest > 0 && (
          <div
            className={`basis-0 ${grow(rest)} flex items-center ps-2 num font-medium text-grey-6`}
          >
            {rest >= 7 ? `%${rest}` : ""}
          </div>
        )}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-grey-6">
        {parts.map((part) => (
          <li key={part.label} className="flex items-center gap-1.5">
            <i aria-hidden="true" className={`block size-square ${part.bg}`} />
            {part.label} <span className="num text-grey-5">%{part.pct}</span>
          </li>
        ))}
        {rest > 0 && (
          <li className="flex items-center gap-1.5">
            <i aria-hidden="true" className="block size-square bg-grey-3" />
            {WORDS.rest} <span className="num text-grey-5">%{rest}</span>
          </li>
        )}
      </ul>
    </BlockFrame>
  );
}
