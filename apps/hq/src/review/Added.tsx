// "Ne kattı": the eleven counts, a line with the sizes, the bars by area, and the one line on what went in
// without waiting. Everything is counted, nothing is listed: a count opens nothing (there is no read behind it).
// Every number is a kept row of the drop's tally: the total line's bilgi is `facts`, the line on what went in
// without waiting is `facts:live`, a bar is `area:<code>`. A drop keeps no boşluk count, so none is shown.

import { mapQuery, useAsked } from "../api/queries.js";
import { AREA_BG, pick } from "../map/colours.js";
import { areasOf, type Counts, eleven, n } from "./counts.js";
import { W } from "./words.js";

/** Bar widths in steps of 5% as fixed classes: the screen sets no inline style. */
const WIDTH = [
  "w-[0%]",
  "w-[5%]",
  "w-[10%]",
  "w-[15%]",
  "w-[20%]",
  "w-[25%]",
  "w-[30%]",
  "w-[35%]",
  "w-[40%]",
  "w-[45%]",
  "w-[50%]",
  "w-[55%]",
  "w-[60%]",
  "w-[65%]",
  "w-[70%]",
  "w-[75%]",
  "w-[80%]",
  "w-[85%]",
  "w-[90%]",
  "w-[95%]",
  "w-[100%]",
] as const;
const step = (n: number, widest: number) =>
  Math.max(1, Math.min(20, Math.round((n / widest) * 20)));

export function Added({ slug, counts }: { slug: string; counts: Counts }) {
  const map = useAsked(mapQuery(slug));
  const names = new Map((map.data?.sections ?? []).map((s) => [s.code, s]));
  const areas = areasOf(counts);
  const widest = Math.max(1, ...areas.map((a) => a.n));
  const pii = n(counts, "pii");
  return (
    <section aria-label={W.added} className="grid gap-3">
      <h2 className="lbl text-grey-5">{W.added}</h2>
      <ul
        aria-label="Değişiklik türleri"
        className="grid grid-cols-2 gap-x-gutter gap-y-3 desk:grid-cols-6"
      >
        {eleven(counts).map((k) => (
          <li key={k.key} data-kind={k.key} className="grid gap-0.5">
            <span
              className={`text-title leading-none font-medium tabular-nums ${k.n === 0 ? "text-grey-5" : ""}`}
            >
              {k.n.toLocaleString("tr-TR")}
            </span>
            <span className={k.n === 0 ? "text-grey-5" : "text-grey-6"}>{k.word}</span>
          </li>
        ))}
      </ul>
      <p className="text-grey-6">
        {W.totalLine(n(counts, "files"), n(counts, "pages"), n(counts, "facts"))}
      </p>
      {pii > 0 && <p className="text-grey-6">{W.pii(pii)}</p>}
      {areas.length > 0 && (
        <ul aria-label="Alanlara göre bilgi" className="grid gap-1.5">
          {areas.map((a) => {
            const section = names.get(a.code);
            return (
              <li
                key={a.code}
                className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-x-3"
              >
                <span className="truncate text-grey-6">{section?.name ?? a.code}</span>
                <span className="block h-2 bg-grey-2">
                  <i
                    className={`block h-full ${WIDTH[step(a.n, widest)]} ${pick(AREA_BG, section?.pos ?? 1)}`}
                  />
                </span>
                <span className="num text-grey-5">{a.n.toLocaleString("tr-TR")}</span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-grey-6">{W.liveNoWait(n(counts, "facts:live"))}</p>
      <p className="text-grey-5">{W.lookAtFiles}</p>
    </section>
  );
}
