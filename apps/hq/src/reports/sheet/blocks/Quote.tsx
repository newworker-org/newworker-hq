// The words as written, who said them and when.

import { Chips } from "../Chips.js";
import type { Line, QuoteData } from "../types.js";
import { WORDS } from "../words.js";
import { BlockFrame } from "./Frame.js";

export function Quote({ title, data }: { title: Line; data: QuoteData }) {
  return (
    <BlockFrame title={title} what={WORDS.what.quote}>
      <blockquote className="max-w-[40ch] border-l-2 border-grey-4 py-0.5 ps-4 text-head leading-snug">
        “{data.text}”
      </blockquote>
      <p className="mt-3.5 ps-[18px] text-grey-5">
        {data.who} · <span className="num">{data.date}</span>
        <Chips claims={data.claims} />
      </p>
    </BlockFrame>
  );
}
