// A list of report lines, each with its sources: one small square per fact, at most five, then "+N".
// The page reads no fact until a square or the list behind "+N" is pressed.

import { useEffect, useRef, useState } from "react";
import { claimQuery, useAsked } from "../api/queries.js";
import { Fold } from "../sheets/parts.js";
import { usePanel } from "../shell/panel.js";
import { LINES_FIRST, MORE_STEP, SQUARES, WORDS } from "./words.js";

type Line = { text: string; claims: readonly string[] };

/** One fact of the open list: it is read only once it has come into view. */
export function Source({ slug, id }: { slug: string; id: string }) {
  const panel = usePanel();
  const box = useRef<HTMLLIElement>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver !== "function");
  useEffect(() => {
    const el = box.current;
    if (seen || el === null) return;
    const watch = new IntersectionObserver((hit) => {
      if (hit.some((h) => h.isIntersecting)) setSeen(true);
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [seen]);
  const asked = useAsked({ ...claimQuery(slug, id), enabled: seen });
  const short = asked.data?.claim.short;
  return (
    <li ref={box} className="min-h-6 py-0.5">
      <button
        type="button"
        onClick={() => panel.open("fact", { slug, id })}
        className="cursor-pointer text-left text-num text-grey-6 hover:text-paper hover:underline"
      >
        {short ?? "…"}
      </button>
    </li>
  );
}

function Sources({ slug, claims }: { slug: string; claims: readonly string[] }) {
  const panel = usePanel();
  const [list, setList] = useState(0);
  const rest = claims.slice(SQUARES);
  return (
    <span className="ml-2 inline-flex flex-wrap items-center gap-1 align-middle">
      {claims.slice(0, SQUARES).map((id, i) => (
        <button
          key={id}
          type="button"
          aria-label={WORDS.source(i + 1)}
          onClick={() => panel.open("fact", { slug, id })}
          className="group grid size-4 cursor-pointer place-items-center"
        >
          <i
            aria-hidden="true"
            className="size-2 bg-grey-5 transition-colors duration-(--nw-fast) ease-(--nw-ease) group-hover:bg-paper group-focus-visible:bg-paper"
          />
        </button>
      ))}
      {rest.length > 0 && (
        <button
          type="button"
          aria-expanded={list > 0}
          aria-label={WORDS.moreSourcesLabel(rest.length)}
          onClick={() => setList(list > 0 ? 0 : MORE_STEP)}
          className="num cursor-pointer text-num text-grey-5 hover:text-paper"
        >
          {WORDS.moreSources(rest.length)}
        </button>
      )}
      {list > 0 && (
        <span className="basis-full">
          <ul>
            {rest.slice(0, list).map((id) => (
              <Source key={id} slug={slug} id={id} />
            ))}
          </ul>
          {rest.length > list && (
            <button
              type="button"
              onClick={() => setList(list + MORE_STEP)}
              className="cursor-pointer text-num text-grey-6 underline hover:text-paper"
            >
              {WORDS.next20}
            </button>
          )}
        </span>
      )}
    </span>
  );
}

export function Lines({ slug, lines }: { slug: string; lines: readonly Line[] }) {
  return (
    <Fold
      items={lines}
      first={LINES_FIRST}
      row={(l) => (
        <li
          key={`${l.text}:${l.claims.join(",")}`}
          className="max-w-[62ch] py-1.5 text-name leading-normal"
        >
          {l.text}
          <Sources slug={slug} claims={l.claims} />
        </li>
      )}
    />
  );
}
