// A research round on the Brain's Map while it runs (design 1, parts 10.2, 10.3, 10.6, 10.7): "Okunan siteler" on the
// left, in place of Gruplar, with the top line beside it; why it waits, or that the first fact is coming, in the
// middle; the live foot at the bottom, in place of Büyüklük. The Map's own view (map/BrainMapView.tsx) mounts it and gives
// it the left column's box, so the Map keeps its room. A press on a site lights that site's topics on the Map.

import { type Ref, useEffect, useState } from "react";
import { Foot, Middle } from "./Foot.js";
import { Pops, type Target } from "./Pops.js";
import { Sites } from "./Sites.js";
import { TopLine } from "./TopLine.js";
import { type LiveState, useLiveRound } from "./useLiveRound.js";
import { words } from "./words.js";

/** How long the top line says what Denetle threw out. */
export const THROWN_MS = 4_000;

/** The topics a site's facts are about, from the round's events (ids only). */
export function topicsOf(events: LiveState["events"], host: string): string[] {
  const out = new Set<string>();
  for (const e of events)
    if (e.host === host && (e.kind === "fact" || e.kind === "link") && e.topic_id)
      out.add(e.topic_id);
  return [...out];
}

/** The time now, moved on once a minute: "Takıldı · 12 dk" counts up while nothing else comes. */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function LiveRound({
  state,
  left,
  lit,
  onLight,
  target,
}: {
  state: LiveState;
  /** The left column's box: the Map keeps this much room free on its left. */
  left: Ref<HTMLDivElement>;
  /** The site pressed, whose topics the Map lights (the Map's view holds it). */
  lit: string | null;
  /** A site pressed, or null to let go. */
  onLight: (host: string | null) => void;
  /** Where a topic stands on the Map now (the Map's view reads it from the drawing); none draws no pops. */
  target?: Target;
}) {
  const now = useMinute();
  // "Denetçi N bilgiyi attı" stands in the top line for 4 s after Denetle throws facts out.
  const [thrown, setThrown] = useState<{ n: number; at: number } | null>(null);
  // New facts still in the air: the foot counts each one as it lands (10.5).
  const [unlanded, setUnlanded] = useState(0);
  useEffect(() => {
    if (!thrown) return;
    const t = setTimeout(() => setThrown(null), THROWN_MS);
    return () => clearTimeout(t);
  }, [thrown]);
  const reply = state.reply;
  if (!reply) return null;
  const { round, sites } = reply;
  return (
    <>
      {target && (
        <Pops
          events={state.events}
          target={target}
          onThrown={(n) => setThrown((was) => ({ n: (was?.n ?? 0) + n, at: Date.now() }))}
          onUnlanded={setUnlanded}
        />
      )}
      <div className="pointer-events-none absolute top-4 right-gutter bottom-[100px] left-gutter z-10 flex items-start gap-2">
        <div
          ref={left}
          data-live-left=""
          className="pointer-events-none flex h-full w-[264px] flex-none flex-col"
        >
          {sites.length > 0 && <Sites sites={sites} lit={lit} onLight={onLight} />}
        </div>
        <div className="pointer-events-auto min-w-0">
          <TopLine
            round={round}
            note={thrown ? words.thrown(thrown.n) : null}
            halt={state.halt}
            answer={state.answer ?? null}
          />
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-0 top-1/2 z-10 flex -translate-y-1/2 justify-center [&>*]:pointer-events-auto">
        <Middle round={round} now={now} halt={state.halt} />
      </div>
      <div className="absolute inset-x-0 bottom-0 z-10">
        <Foot
          round={
            unlanded > 0
              ? {
                  ...round,
                  counts: { ...round.counts, facts: Math.max(0, round.counts.facts - unlanded) },
                }
              : round
          }
          halt={state.halt}
          now={now}
        />
      </div>
    </>
  );
}

export { useLiveRound };
