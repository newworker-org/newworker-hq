// Beyinler (frame round 3, renderBrains): our own Brain wide on top with its small cloud, then
// every other Brain by phase, P0 to P5, each as a block with its small cloud. The phase counts are
// the picker: press one to show only that phase, press it again to show all. Archived Brains
// (no phase, not ours) sit behind their own pick and are not in "Hepsi".

import type { BrainCard, Phase } from "@hq/contracts";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { brainsQuery, useAsked } from "../api/queries.js";
import { LiveSquare, PhaseSquares } from "../frame/BrainBar.js";
import { PHASE_FILL, PHASE_LIST, PHASE_TEXT, PHASE_WORD } from "../frame/kind.js";
import { MiniCloud } from "../map/MiniCloud.js";
import { Page } from "../ui/bits.js";
import { Empty, Unready } from "../ui/states.js";
import { NewBrain } from "./NewBrain.js";

const fmt = (n: number) => n.toLocaleString("tr-TR");

/** "12 bilgi · 3 boşluk", or one honest line when the Brain holds nothing yet. */
export function counts(b: Pick<BrainCard, "claims" | "gaps">): string {
  // The small cloud says "Henüz bilgi yok." itself, so the line stays empty.
  if (b.claims === 0) return "";
  return b.gaps > 0 ? `${fmt(b.claims)} bilgi · ${fmt(b.gaps)} boşluk` : `${fmt(b.claims)} bilgi`;
}

const TOP: Record<Phase, string> = {
  P0: "border-grey-5",
  P1: "border-data-1",
  P2: "border-data-3",
  P3: "border-data-2",
  P4: "border-data-4",
  P5: "border-data-5",
};

/** The pick: a phase, "arşiv", or null for all. */
type Chosen = Phase | "archive" | null;

function OwnWide({ brain }: { brain: BrainCard }) {
  return (
    <Link
      to="/"
      aria-label={brain.name}
      className="grid h-[220px] grid-cols-[320px_minmax(0,1fr)] border border-grey-3 outline-none hover:bg-grey-1 focus-visible:outline-2 focus-visible:outline-paper max-desk:h-auto max-desk:grid-cols-1"
    >
      <MiniCloud slug={brain.slug} turning className="h-full max-desk:h-[180px]" />
      <div className="p-5">
        <h2 className="flex items-center gap-2.5 text-[20px] font-medium">
          {brain.name}
          <LiveSquare />
        </h2>
        <p className="mt-1 text-grey-5">{counts(brain)}</p>
      </div>
    </Link>
  );
}

function Block({ brain }: { brain: BrainCard }) {
  // Brains that are being loaded, tested or running turn; the early ones stand still.
  const turning = brain.phase === "P3" || brain.phase === "P4" || brain.phase === "P5";
  return (
    <Link
      to="/brains/$slug"
      params={{ slug: brain.slug }}
      className="flex h-[250px] flex-col border border-grey-2 outline-none hover:border-grey-3 hover:bg-grey-1 focus-visible:outline-2 focus-visible:outline-paper max-desk:h-[200px]"
    >
      <MiniCloud slug={brain.slug} turning={turning} className="flex-1" />
      <span className="truncate px-2.5 pt-2 font-medium">{brain.name}</span>
      {brain.phase && (
        <span className="px-2.5 pt-1">
          <PhaseSquares phase={brain.phase} their={false} />
        </span>
      )}
      <span className="px-2.5 pt-0.5 pb-2 text-[12px] text-grey-5">{counts(brain)}</span>
    </Link>
  );
}

function Filter({
  on,
  label,
  n,
  square,
  onPress,
}: {
  on: boolean;
  label: string;
  n: number;
  square?: string;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onPress}
      className={`flex cursor-pointer items-center gap-1.5 border-b py-1 outline-none focus-visible:outline-2 focus-visible:outline-paper ${on ? "border-paper text-paper" : "border-transparent text-grey-5 hover:text-paper"}`}
    >
      {square && <i aria-hidden="true" className={`block size-2 border ${square}`} />}
      {label} <span className="num">{n}</span>
    </button>
  );
}

export function Brains() {
  const asked = useAsked(brainsQuery);
  const [pick, setPick] = useState<Chosen>(null);
  const all = asked.data?.brains;
  const own = all?.find((b) => b.kind === "own");
  const others = all?.filter((b) => b.kind !== "own");
  const live = others?.filter((b) => b.phase !== null);
  const archived = others?.filter((b) => b.phase === null) ?? [];
  const press = (next: Chosen) => setPick(pick === next ? null : next);
  const shown = (phase: Phase) => (pick === null || pick === phase ? phase : null);

  return (
    <Page title="Beyinler" quiet>
      {all === undefined || others === undefined || live === undefined ? (
        <Unready asked={asked} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-[18px] gap-y-1.5">
            <Filter
              on={pick === null}
              label="Hepsi"
              n={live.length}
              onPress={() => setPick(null)}
            />
            {PHASE_LIST.map((p) => (
              <Filter
                key={p}
                on={pick === p}
                label={`${p} ${PHASE_WORD[p]}`}
                n={live.filter((b) => b.phase === p).length}
                square={PHASE_FILL[p]}
                onPress={() => press(p)}
              />
            ))}
            {archived.length > 0 && (
              <Filter
                on={pick === "archive"}
                label="Arşiv"
                n={archived.length}
                onPress={() => press("archive")}
              />
            )}
            <span className="ml-auto">
              <NewBrain />
            </span>
          </div>
          {pick !== "archive" && own && <OwnWide brain={own} />}
          {others.length === 0 && (
            <Empty what="Henüz başka Beyin yok. Eklediğiniz Beyinler burada görünür." />
          )}
          {pick === "archive" ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
              {archived.map((b) => (
                <Block key={b.id} brain={b} />
              ))}
            </div>
          ) : (
            PHASE_LIST.map((p) => {
              const rows = shown(p) ? live.filter((b) => b.phase === p) : [];
              if (rows.length === 0) return null;
              return (
                <section key={p} aria-label={`${p} ${PHASE_WORD[p]}`} className="grid gap-3">
                  <h2
                    className={`flex items-baseline gap-1.5 border-t-2 pt-1.5 text-[12px] text-grey-5 ${TOP[p]}`}
                  >
                    <b className={`font-medium ${PHASE_TEXT[p]}`}>{p}</b>
                    {PHASE_WORD[p]}
                    <span className="num ml-auto">{rows.length}</span>
                  </h2>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
                    {rows.map((b) => (
                      <Block key={b.id} brain={b} />
                    ))}
                  </div>
                </section>
              );
            })
          )}
          {pick !== null && pick !== "archive" && live.every((b) => b.phase !== pick) && (
            <Empty what="Bu aşamada Beyin yok." />
          )}
        </>
      )}
    </Page>
  );
}
