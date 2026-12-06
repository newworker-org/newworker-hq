// "Ne anladı": the sentences of the batch summary (the lead, then the rest). At rest three lines at most,
// "Devamı" opens the rest. A sentence's facts open on a click: one fact in the side panel, several as a short list.

import type { ReportView } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { claimQuery } from "../api/queries.js";
import { overflows } from "../sheets/parts.js";
import { usePanel } from "../shell/panel.js";
import { W } from "./words.js";

const LIST_MAX = 5;

type Line = ReportView["body"]["lead"];

function FactButton({ slug, id }: { slug: string; id: string }) {
  const panel = usePanel();
  const read = useQuery(claimQuery(slug, id));
  const claim = read.data?.claim;
  return (
    <li>
      <button
        type="button"
        className="w-full cursor-pointer truncate text-left text-grey-6 hover:text-paper"
        onClick={() => panel.open("fact", { slug, id })}
      >
        {claim ? claim.short || claim.body.split("\n")[0] : "…"}
      </button>
    </li>
  );
}

export function Understood({ slug, summary }: { slug: string; summary: ReportView }) {
  const panel = usePanel();
  const lines: Line[] = [summary.body.lead, ...summary.body.notable];
  const [all, setAll] = useState(false);
  const [over, setOver] = useState(false);
  const [opened, setOpened] = useState<number | null>(null);
  const box = useRef<HTMLParagraphElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new summary is measured again
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null || all) return;
    const measure = () => setOver(overflows(el));
    measure();
    const watch = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    watch?.observe(el);
    return () => watch?.disconnect();
  }, [summary.id, summary.edition, all]);
  const pick = (i: number, line: Line) => {
    if (line.claims.length === 1) {
      panel.open("fact", { slug, id: line.claims[0] as string });
      return;
    }
    if (line.claims.length > 1) setOpened(opened === i ? null : i);
  };
  const chosen = opened === null ? null : (lines[opened] ?? null);
  return (
    <section aria-label={W.understood} className="grid gap-2">
      <h2 className="lbl text-grey-5">{W.understood}</h2>
      <p
        ref={box}
        className={`max-w-[62ch] text-[15px] leading-[1.55] ${all ? "" : "line-clamp-3"}`}
      >
        {lines.map((line, i) => (
          <span key={`${line.claims.join("+")}${line.text}`}>
            {line.claims.length > 0 ? (
              <button
                type="button"
                aria-expanded={line.claims.length > 1 ? opened === i : undefined}
                title={W.facts(line.claims.length)}
                className="cursor-pointer text-left underline decoration-grey-4 underline-offset-4 hover:decoration-paper"
                onClick={() => pick(i, line)}
              >
                {line.text}
              </button>
            ) : (
              line.text
            )}{" "}
          </span>
        ))}
      </p>
      {(over || all) && (
        <div>
          <button
            type="button"
            aria-expanded={all}
            className="cursor-pointer text-grey-6 hover:text-paper"
            onClick={() => setAll(!all)}
          >
            {all ? W.less : W.more}
          </button>
        </div>
      )}
      {chosen && (
        <div className="grid max-w-[62ch] gap-1 border-l border-grey-3 pl-3">
          <p className="num text-grey-5">{W.sentenceFacts}</p>
          <ul className="grid gap-1">
            {chosen.claims.slice(0, LIST_MAX).map((id) => (
              <FactButton key={id} slug={slug} id={id} />
            ))}
          </ul>
          {chosen.claims.length > LIST_MAX && (
            <p className="text-grey-5">{W.factsMore(chosen.claims.length - LIST_MAX)}</p>
          )}
        </div>
      )}
    </section>
  );
}
