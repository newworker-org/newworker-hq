// The answer as in the approved preview (ask-look-2, scene "Cevap"): Archivo 18 px / 1.62, at most
// 62 characters a line, Paper on Night. After each sourced claim a dot per source in its document's
// colour. On a wide page the margin names each document level with its first claim; pointing at a
// claim or a dot draws the 1 px line (the Çizgi) from the claim to its note. A click opens the paper.

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { readDates } from "../../ui/read-dates.js";
import { KIND_WORDS } from "../format.js";
import type { Answer } from "../types.js";
import { inkOf } from "./colours.js";

export type Claim = { n: number; sentence: string; sources: number[] };

/** A 7 px dot drawn as a circle, in a 24 px hit area. */
export function Dot({ fill, className = "" }: { fill: string; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 8 8" className={`size-[7px] flex-none ${className}`}>
      <circle cx="4" cy="4" r="3.5" className={fill} />
    </svg>
  );
}

type Note = { record: string; n: number; top: number };

export function AnswerText({
  answer,
  claims,
  open,
  children,
}: {
  answer: Answer;
  claims: Claim[];
  /** Opens the paper of a source. */
  open: (n: number) => void;
  /** What follows the claims inside the answer face (Yorum). */
  children?: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const margin = useRef<HTMLDivElement>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [lit, setLit] = useState<number | null>(null);
  const [path, setPath] = useState<{ d: string; stroke: string } | null>(null);

  // One note per document, level with the first dot of that document; notes never overlap.
  const place = useCallback(() => {
    const root = box.current;
    const side = margin.current;
    if (root === null || side === null || side.offsetParent === null) {
      setNotes((was) => (was.length === 0 ? was : []));
      return;
    }
    const top0 = side.getBoundingClientRect().top;
    const seen = new Set<string>();
    const out: Note[] = [];
    let last = -1e9;
    for (const dot of root.querySelectorAll<HTMLElement>("[data-dot]")) {
      const n = Number(dot.dataset.dot);
      const record = answer.sources.find((s) => s.n === n)?.record_id;
      if (record === undefined || seen.has(record)) continue;
      seen.add(record);
      const top = Math.max(dot.getBoundingClientRect().top - top0 - 6, last + 10);
      out.push({ record, n, top });
      last = top + 40;
    }
    setNotes((was) => (JSON.stringify(was) === JSON.stringify(out) ? was : out));
  }, [answer.sources]);

  useLayoutEffect(() => {
    place();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => place());
    if (box.current) watch.observe(box.current);
    return () => watch.disconnect();
  }, [place]);

  // The line: from the right of the claim column to the note of the claim's document.
  useLayoutEffect(() => {
    const root = box.current;
    if (lit === null || root === null) {
      setPath(null);
      return;
    }
    const record = answer.sources.find((s) => s.n === lit)?.record_id;
    const dot = root.querySelector<HTMLElement>(`[data-dot="${lit}"]`);
    const note = root.querySelector<HTMLElement>(`[data-note="${record}"]`);
    const col = root.querySelector<HTMLElement>("[data-claims]");
    if (dot === null || note === null || col === null || note.getClientRects().length === 0) {
      setPath(null);
      return;
    }
    const o = root.getBoundingClientRect();
    const a = dot.getBoundingClientRect();
    const b = note.getBoundingClientRect();
    const x1 = col.getBoundingClientRect().right - o.left + 12;
    const y1 = a.top + a.height / 2 - o.top;
    const x2 = b.left - o.left - 10;
    const y2 = b.top - o.top + 11;
    const mid = Math.round(x1 + (x2 - x1) / 2);
    setPath({ d: `M${x1} ${y1}H${mid}V${y2}H${x2}`, stroke: inkOf(answer, lit).stroke });
  }, [lit, answer]);

  const litRecord =
    lit === null ? null : (answer.sources.find((s) => s.n === lit)?.record_id ?? null);

  return (
    <div ref={box} className="relative">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: leaving only takes the line away */}
      <div
        data-claims=""
        className="max-w-[62ch] font-sans text-[18px] leading-[1.62] text-paper"
        onMouseLeave={() => setLit(null)}
      >
        <span className="sr-only">Bilinen</span>
        <p>
          {claims.map((k, i) => {
            const first = k.sources[0];
            const on = first !== undefined && lit !== null && k.sources.includes(lit);
            return (
              <span key={k.n}>
                {i > 0 && " "}
                {/* biome-ignore lint/a11y/useKeyWithClickEvents: each dot after it is the button */}
                {/* biome-ignore lint/a11y/noStaticElementInteractions: same */}
                <span
                  data-claim={k.n}
                  onMouseEnter={() => first !== undefined && setLit(first)}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (first !== undefined) open(first);
                  }}
                  className={`${first === undefined ? "" : "cursor-pointer"} underline-offset-[5px] ${on ? `underline decoration-1 ${inkOf(answer, lit).line}` : ""}`}
                >
                  {readDates(k.sentence)}
                </span>
                {k.sources.map((n) => {
                  const source = answer.sources.find((s) => s.n === n);
                  return (
                    <button
                      key={n}
                      type="button"
                      data-dot={n}
                      aria-label={`Kaynak ${n}`}
                      title={source?.title}
                      onMouseEnter={() => setLit(n)}
                      onFocus={() => setLit(n)}
                      onBlur={() => setLit(null)}
                      onClick={(event) => {
                        event.stopPropagation();
                        open(n);
                      }}
                      className="relative mx-px inline-grid h-[7px] w-[11px] cursor-pointer place-items-center align-[0.32em] after:absolute after:-inset-[9px] after:content-['']"
                    >
                      <Dot fill={inkOf(answer, n).fill} />
                    </button>
                  );
                })}
              </span>
            );
          })}
        </p>
        {children}
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: leaving only takes the line away */}
      <div
        ref={margin}
        className="absolute top-0 bottom-0 left-full ml-10 hidden w-[min(300px,calc((100cqw-728px)/2-56px))] @min-[1160px]:block"
        onMouseLeave={() => setLit(null)}
      >
        {/* Each note sits at its claim's height: a foreignObject's y, so no style is set. */}
        <svg className="absolute inset-0 size-full overflow-visible">
          <title>Kaynaklar</title>
          {notes.map((note) => {
            const source = answer.sources.find((s) => s.n === note.n);
            if (source === undefined) return null;
            const dim = litRecord !== null && litRecord !== note.record;
            return (
              <foreignObject key={note.record} x="0" y={note.top} width="100%" height="48">
                <button
                  type="button"
                  data-note={note.record}
                  onMouseEnter={() => setLit(note.n)}
                  onClick={() => open(note.n)}
                  className={`flex w-full cursor-pointer items-baseline gap-2.5 py-0.5 text-left text-name leading-[1.45] ${dim ? "text-grey-5" : "text-grey-6"}`}
                >
                  <Dot fill={inkOf(answer, note.n).fill} className="translate-y-[-1px]" />
                  <span className="min-w-0">
                    <b
                      title={source.title}
                      className={`block truncate font-medium ${dim ? "text-grey-6" : "text-grey-7"}`}
                    >
                      {source.title}
                    </b>
                    {/* Under the name, so a narrow margin never cuts it at the "·" (C2.4 pictures). */}
                    <span className="block">{KIND_WORDS[source.kind]}</span>
                  </span>
                </button>
              </foreignObject>
            );
          })}
        </svg>
      </div>
      {path !== null && (
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
        >
          <path d={path.d} fill="none" strokeWidth="1" className={path.stroke} />
        </svg>
      )}
    </div>
  );
}
