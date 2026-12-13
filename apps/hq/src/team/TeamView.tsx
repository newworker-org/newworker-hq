// A team's window, the parts that only draw (sitting 1, B5): the road at the left, the job in hand at the right,
// and Yaptıkları. The window gives them what the reads gave; the bench gives them samples. Nothing here asks.

import { Check, User } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "../shell/icons.js";
import { Button } from "../ui/parts/Button.js";
import { look } from "../ui/parts/state.js";
import { NeedsMark } from "../waiting/Item.js";
import type { NowCard, Road } from "./derive.js";
import { tw } from "./words.js";

export type StartButton = { id: string; label: string; meta: string | null; press: () => void };
export type OutputRow = {
  key: string;
  id: string;
  name: string;
  who: string;
  fate: string;
  /** The fate is "Bekliyor": yellow. */
  hot: boolean;
  when: string;
  cost: string | null;
  open: () => void;
};

/** The road: a node for each step in file order, then the gate. */
function RoadView({ road, paused }: { road: Road; paused: boolean }) {
  const rows = road.nodes.length + (road.gate ? 1 : 0);
  return (
    <ol
      data-road=""
      data-paused={paused ? "" : undefined}
      aria-label="Yol"
      className="flex flex-col"
    >
      {road.nodes.map((n, k) => {
        const state = paused ? "todo" : n.state;
        const last = k === rows - 1;
        return (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: a step's name may repeat on a loop; its place is its identity
            key={`${k}-${n.name}`}
            data-node={state}
            className={`relative grid grid-cols-[24px_minmax(0,1fr)] gap-3 ${last ? "" : "pb-6"} ${
              state === "todo" ? "text-grey-5" : state === "done" ? "text-grey-6" : "text-paper"
            } ${state === "on" || state === "wait" ? "-mx-6 -mt-2 bg-grey-2 px-6 pt-2" : ""}`}
          >
            {!last && (
              <i
                aria-hidden="true"
                className={`absolute top-7 bottom-1 w-px ${state === "on" || state === "wait" ? "left-9" : "left-3"} ${state === "done" ? "bg-grey-5" : "bg-grey-3"}`}
              />
            )}
            <span
              className={`relative flex size-6 items-center justify-center border text-lbl font-medium ${
                state === "done"
                  ? "border-grey-3 bg-grey-3 text-paper"
                  : state === "todo"
                    ? "border-grey-4 bg-night text-grey-5"
                    : "border-paper bg-grey-2 text-grey-5"
              }`}
            >
              {state === "done" ? (
                <Check aria-hidden="true" className="size-3" />
              ) : state === "on" ? (
                <i aria-hidden="true" className="live-blink block size-2 bg-yellow" />
              ) : state === "wait" ? (
                <i aria-hidden="true" className="block size-2 bg-yellow" />
              ) : (
                k + 1
              )}
            </span>
            <span className="min-w-0 pt-0.5">
              <span className="block leading-5 font-medium">{n.name}</span>
              {n.sub && !paused && (
                <span className={`mt-1 block ${state === "wait" ? "text-yellow" : "text-grey-6"}`}>
                  {n.sub}
                </span>
              )}
            </span>
          </li>
        );
      })}
      {road.gate && (
        <li
          data-node="gate"
          className="mt-2 grid grid-cols-[24px_minmax(0,1fr)] gap-3 border-t border-grey-3 pt-4"
        >
          <span className="flex size-6 items-center justify-center border border-grey-5 text-paper">
            <User aria-hidden="true" className="size-4" />
          </span>
          <span className="min-w-0 pt-0.5">
            <span className="block leading-5 font-medium text-grey-6">{tw.gate}</span>
            <span className="mt-1 block text-lbl text-grey-5">{tw.gateLine}</span>
          </span>
        </li>
      )}
    </ol>
  );
}

/** The job in hand. A job that waits for me carries its decision under it, the app's own (`decision`). */
function CardView({
  card,
  onOpen,
  decision,
}: {
  card: NowCard;
  onOpen: () => void;
  decision?: ReactNode;
}) {
  return (
    <>
      <div
        data-job-card={card.id}
        className={`flex flex-col gap-1 border p-4 pl-6 ${card.waiting ? "border-yellow" : "border-grey-3"}`}
      >
        <p className="truncate text-head leading-[1.2] font-medium tracking-[-0.01em]">
          {card.name}
        </p>
        {card.who && <p className="truncate text-grey-6">{card.who}</p>}
        {card.bar !== null && (
          <div aria-hidden="true" data-bar={card.bar.at} className="mt-4 flex gap-px">
            {Array.from({ length: card.bar.of }, (_, k) => (
              <i
                // biome-ignore lint/suspicious/noArrayIndexKey: equal segments, their place is their identity
                key={k}
                className={`block h-0.5 flex-1 ${k < (card.bar?.at ?? 0) ? "bg-paper" : "bg-grey-2"}`}
              />
            ))}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-grey-5">
          {card.step && <span>{card.step}</span>}
          {card.cost && <span className="num">{card.cost}</span>}
        </div>
        <div className="mt-3 flex justify-end">
          <Button label={tw.openJob} icon="go" onPress={onOpen} />
        </div>
      </div>
      {decision}
    </>
  );
}

function RowView({ row, compact = false }: { row: OutputRow; compact?: boolean }) {
  return (
    <li className="border-b border-grey-2">
      <button
        type="button"
        data-output={row.key}
        onClick={row.open}
        className={`grid h-12 w-full items-center px-3 ${compact ? "grid-cols-[56px_minmax(0,1fr)_minmax(0,100px)_52px] gap-3" : "grid-cols-[64px_minmax(0,1fr)_minmax(0,152px)_88px_64px] gap-4"} text-left text-grey-6 hov:bg-grey-2 hov:text-paper prs:bg-grey-3 ${look.motion} ${look.focus} -outline-offset-2`}
      >
        <span className="truncate text-lbl font-medium tracking-[0.04em] text-grey-5">
          {row.id}
        </span>
        <span className="flex min-w-0 items-baseline gap-2">
          <b className="flex-none font-medium text-paper">{row.name}</b>
          {!compact && <span className="truncate text-grey-5">{row.who}</span>}
        </span>
        <span className={`truncate ${row.hot ? "text-yellow" : ""}`}>{row.fate}</span>
        <span className="num truncate text-grey-5">{row.when}</span>
        {!compact && <span className="num truncate text-right text-grey-5">{row.cost ?? ""}</span>}
      </button>
    </li>
  );
}

/** The last three, as in Yaptıkları; "Hepsi · N" goes to that tab. */
function LastView({
  rows,
  total,
  onAll,
}: {
  rows: OutputRow[];
  total: number | null;
  onAll: () => void;
}) {
  if (rows.length === 0) return null;
  return (
    <section aria-label={tw.last} data-last="" className="flex flex-col gap-2">
      <h3 className="lbl text-grey-5">{tw.last}</h3>
      <ul className="border-t border-grey-2">
        {rows.slice(0, 3).map((r) => (
          <RowView key={r.key} row={r} compact />
        ))}
        {total !== null && (
          <li>
            <button
              type="button"
              onClick={onAll}
              className={`flex h-10 w-full items-center justify-between px-3 text-grey-6 hov:bg-grey-2 hov:text-paper ${look.motion} ${look.focus} -outline-offset-2`}
            >
              <span>{tw.all(total)}</span>
              <Icon name="go" />
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}

function StartsView({ starts }: { starts: StartButton[] }) {
  return (
    <div data-starts="" className="flex flex-col gap-2">
      {starts.map((s) => (
        <button
          key={s.id}
          type="button"
          data-start={s.id}
          onClick={s.press}
          className={`flex min-h-12 items-center justify-between gap-4 border border-grey-3 px-4 text-left hov:border-grey-4 hov:bg-grey-2 prs:bg-grey-3 ${look.motion} ${look.focus}`}
        >
          <span className="text-lead font-medium">{s.label}</span>
          {s.meta && <span className="whitespace-nowrap text-grey-5">{s.meta}</span>}
        </button>
      ))}
    </div>
  );
}

export type NowData = {
  line: string | null;
  road: Road;
  paused: { reason: string; by: string } | null;
  card: NowCard | null;
  decision?: ReactNode;
  /** Beyin ekibi works by itself: said once above its one button. */
  auto?: boolean;
  starts: StartButton[];
  last: OutputRow[];
  lastTotal: number | null;
};

/** Şimdi. */
export function NowView({
  data,
  onOpenJob,
  onAll,
}: {
  data: NowData;
  onOpenJob: (id: string) => void;
  onAll: () => void;
}) {
  const { card, paused } = data;
  return (
    <div data-now="" className="grid h-full min-h-0 grid-cols-[288px_minmax(0,1fr)]">
      <div className="min-h-0 overflow-auto border-r border-grey-2 bg-night p-6">
        {data.line && <p className="mb-6 text-lead leading-[1.45] text-grey-6">{data.line}</p>}
        {data.road.nodes.length > 0 && <RoadView road={data.road} paused={paused !== null} />}
      </div>
      <div className="flex min-h-0 flex-col gap-6 overflow-auto px-8 pt-6 pb-8">
        {paused ? (
          <div className="border-b border-grey-2 pb-4">
            <p className="text-title leading-[1.15] font-medium tracking-[-0.01em] text-grey-6">
              {tw.paused}
            </p>
            <p className="mt-2 text-grey-5">
              {paused.reason} · {tw.pausedBy(paused.by)}
            </p>
          </div>
        ) : card === null ? (
          <div className="border-b border-grey-2 pb-4">
            <p className="text-title leading-[1.15] font-medium tracking-[-0.01em] text-grey-6">
              {tw.noJob}
            </p>
          </div>
        ) : null}
        {card && (
          <>
            {card.waiting && (
              <p className="flex items-center gap-2 font-medium text-yellow">
                <NeedsMark />
                {tw.asking}
              </p>
            )}
            <CardView card={card} onOpen={() => onOpenJob(card.id)} decision={data.decision} />
          </>
        )}
        {card === null && !paused && (
          <>
            {data.auto && <p className="text-grey-6">Kendiliğinden çalışır.</p>}
            <StartsView starts={data.starts} />
            <LastView rows={data.last} total={data.lastTotal} onAll={onAll} />
          </>
        )}
      </div>
    </div>
  );
}

export type DoneData = {
  /** The counts of the last thirty days; null while the first page is not here. */
  counts: { jobs: number; approved: number; rejected: number } | null;
  rows: OutputRow[];
  more: { loading: boolean; press: () => void } | null;
};

/** Yaptıkları: head figures, then one row of 48 for each output. */
export function DoneView({ data }: { data: DoneData }) {
  const { counts } = data;
  return (
    <div data-done="" className="h-full min-h-0 overflow-auto px-8 pt-6 pb-8">
      {data.rows.length === 0 ? (
        <p className="py-6 text-lead text-grey-5">{tw.none}</p>
      ) : (
        <>
          {counts && (
            <div
              data-figs=""
              className="mb-6 grid grid-cols-3 gap-px border border-grey-2 bg-grey-2"
            >
              <p className="col-span-3 bg-grey-1 px-4 pt-3 lbl text-grey-5">{tw.last30}</p>
              {(
                [
                  [counts.jobs, tw.jobs],
                  [counts.approved, tw.approved],
                  [counts.rejected, tw.rejected],
                ] as const
              ).map(([n, word]) => (
                <p
                  key={word}
                  className="flex items-baseline gap-2 whitespace-nowrap bg-grey-1 px-4 pt-2 pb-4"
                >
                  <b className="text-title leading-none font-medium tracking-[-0.01em]">
                    {n.toLocaleString("tr-TR")}
                  </b>
                  <span className="truncate text-grey-6">{word}</span>
                </p>
              ))}
            </div>
          )}
          <ul className="border-t border-grey-2">
            {data.rows.map((r) => (
              <RowView key={r.key} row={r} />
            ))}
          </ul>
          {data.more && (
            <div className="mt-4">
              <Button label={tw.more} loading={data.more.loading} onPress={data.more.press} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
