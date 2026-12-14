// İşler (SPEC A5): the serbest window that lists jobs. Benim | Hepsi, three tabs with counts, kind chips,
// rows of 48, pages of fifty. `IslerView` draws what it is given; `IslerBody` feeds it from GET /api/jobs;
// `islerWin` is the Win the left strip, "+N" and the bottom strip's İŞLER zone open.
//
// What GET /api/jobs gives: my open jobs and every open job that waits for a person. So "Biten" lists the
// finished jobs a reply carries (none today) and "Hepsi" is every open job the read lists, not every Brain's
// history. A finished-jobs read across Brains (the per-team ones need a Brain and a team) is a contract gap.

import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { List } from "lucide-react";
import { type KeyboardEvent, useId, useRef, useState } from "react";
import { meQuery } from "../api/queries.js";
import { openJob } from "../places/JobWindow.js";
import { Button } from "../ui/parts/Button.js";
import { colourOf, Swatch } from "../ui/parts/Swatch.js";
import type { Win } from "../ui/parts/Window.js";
import { windows } from "../ui/parts/Window.js";
import { Icon } from "./icons.js";
import { type JobLine, tileName, tileState, useOpenJobs } from "./jobs.js";
import {
  CHIP_WORD,
  type IslerQuery,
  islerRows,
  type KindChip,
  PAGE_ROWS,
  resultWord,
  rowCost,
  TAB_WORD,
  type Tab,
  tabOf,
  teamWord,
  tookWord,
  whenWord,
} from "./stripWords.js";

export const ISLER_ID = "isler";
const tr = (n: number) => n.toLocaleString("tr-TR");

function Mark({ job, now }: { job: JobLine; now: number }) {
  const s = tileState(job, now);
  if (s === "stuck")
    return <i data-mark="stuck" aria-hidden="true" className="block size-2 bg-risk" />;
  if (s === "person")
    return <i data-mark="person" aria-hidden="true" className="block size-2 bg-yellow" />;
  if (s === "done") return <Icon name="check" size={14} />;
  return (
    <i data-mark="running" aria-hidden="true" className="live-blink block size-1.5 bg-yellow" />
  );
}

export function IslerView({
  jobs,
  me,
  now,
  showBrain,
  nameOf,
  initial,
  onOpen,
}: {
  jobs: readonly JobLine[];
  me: string | undefined;
  now: number;
  showBrain: boolean;
  nameOf: (job: JobLine) => string;
  initial?: Partial<IslerQuery>;
  onOpen: (job: JobLine) => void;
}) {
  const [q, setQ] = useState<IslerQuery>({ all: false, tab: "sur", kind: "all", ...initial });
  const [page, setPage] = useState(0);
  const { rows, counts } = islerRows(jobs, q, me, now);
  // The list can shrink under the reader (a job ends); the page never points past its last.
  const pg = Math.min(page, Math.max(0, Math.ceil(rows.length / PAGE_ROWS) - 1));
  const shown = rows.slice(pg * PAGE_ROWS, (pg + 1) * PAGE_ROWS);
  const uid = useId();
  const tabs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const order: Tab[] = ["sur", "bek", "bit"];
  const tabKeys = (e: KeyboardEvent) => {
    const at = order.indexOf(q.tab);
    const to =
      e.key === "ArrowRight"
        ? order[(at + 1) % order.length]
        : e.key === "ArrowLeft"
          ? order[(at + order.length - 1) % order.length]
          : e.key === "Home"
            ? order[0]
            : e.key === "End"
              ? order[order.length - 1]
              : undefined;
    if (!to) return;
    e.preventDefault();
    set({ tab: to });
    tabs.current[to]?.focus();
  };
  const set = (change: Partial<IslerQuery>) => {
    setPage(0);
    setQ((was) => ({ ...was, ...change }));
  };
  const seg = (on: boolean) =>
    `h-6 cursor-pointer px-3 ${on ? "bg-grey-3 text-paper" : "text-grey-5 hover:text-paper"}`;
  return (
    <div data-isler="" className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 flex-none items-center gap-4 border-b border-grey-2 px-4">
        <div
          role="tablist"
          aria-label="Sekmeler"
          onKeyDown={tabKeys}
          className="flex items-center gap-6"
        >
          {order.map((t) => (
            <button
              key={t}
              ref={(el) => {
                tabs.current[t] = el;
              }}
              type="button"
              role="tab"
              id={`${uid}-tab-${t}`}
              aria-selected={q.tab === t}
              aria-controls={`${uid}-panel`}
              tabIndex={q.tab === t ? 0 : -1}
              onClick={() => set({ tab: t })}
              className={`flex h-12 cursor-pointer items-center gap-2 border-b-2 ${q.tab === t ? "border-paper text-paper" : "border-transparent text-grey-5 hover:text-paper"}`}
            >
              {TAB_WORD[t]}
              <span data-count={t} className="num text-grey-5">
                {tr(counts[t])}
              </span>
            </button>
          ))}
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: a switch of two buttons */}
        <div role="group" aria-label="Kimin işleri" className="ml-auto flex border border-grey-3">
          <button
            type="button"
            aria-pressed={!q.all}
            onClick={() => set({ all: false })}
            className={seg(!q.all)}
          >
            Benim
          </button>
          <button
            type="button"
            aria-pressed={q.all}
            onClick={() => set({ all: true })}
            className={seg(q.all)}
          >
            Hepsi
          </button>
        </div>
      </div>
      <div
        role="toolbar"
        aria-label="Tür"
        className="flex h-12 flex-none items-center gap-2 border-b border-grey-2 px-4"
      >
        {(Object.keys(CHIP_WORD) as KindChip[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={q.kind === k}
            onClick={() => set({ kind: k })}
            className={`lbl h-6 cursor-pointer border px-2 ${q.kind === k ? "border-paper text-paper" : "border-grey-2 text-grey-6 hover:border-grey-3"}`}
          >
            {CHIP_WORD[k]}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${uid}-panel`}
        aria-labelledby={`${uid}-tab-${q.tab}`}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {shown.length === 0 ? (
          <div
            data-empty=""
            className="flex h-full flex-col items-center justify-center gap-3 text-grey-5"
          >
            <p>Henüz iş yok</p>
          </div>
        ) : (
          <ul>
            {shown.map((job) => {
              const done = tabOf(job, now) === "bit";
              const cost = rowCost(job);
              return (
                <li key={job.id} data-row={job.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(job)}
                    className="grid h-12 w-full cursor-pointer grid-cols-[20px_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.4fr)_88px_56px_64px] items-center gap-4 border-b border-grey-2 px-4 text-left hover:bg-grey-2 active:bg-grey-3"
                  >
                    <span className="flex justify-center">
                      <Mark job={job} now={now} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-name font-medium">{nameOf(job)}</span>
                      {showBrain && job.brain && (
                        <span className="flex items-center gap-1.5 text-grey-5">
                          <Swatch colour={colourOf(job.brain.slug)} className="size-[7px]" />
                          <span className="num truncate">{job.brain.name}</span>
                        </span>
                      )}
                    </span>
                    <span className="num truncate text-grey-5">
                      {job.started_by?.name ?? teamWord(job) ?? "Kendiliğinden"}
                    </span>
                    <span className="num truncate text-grey-6">{resultWord(job, now)}</span>
                    <span className="num text-grey-5">
                      {done && job.ended_at
                        ? whenWord(job.ended_at, now)
                        : whenWord(job.started_at, now)}
                    </span>
                    <span className="num text-grey-5">{done ? tookWord(job) : ""}</span>
                    <span className="num text-right text-grey-5">{cost}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="flex h-12 flex-none items-center gap-3 border-t border-grey-2 px-4 text-grey-5">
        <span data-range="" className="num">
          {rows.length === 0 ? "0" : `${pg * PAGE_ROWS + 1}–${pg * PAGE_ROWS + shown.length}`} /{" "}
          {tr(rows.length)}
        </span>
        {rows.length > PAGE_ROWS && (
          <span className="ml-auto flex gap-2">
            <Button size="S" label="Önceki" onPress={() => pg > 0 && setPage(pg - 1)} />
            <Button
              size="S"
              label="Sonraki"
              onPress={() => (pg + 1) * PAGE_ROWS < rows.length && setPage(pg + 1)}
            />
          </span>
        )}
      </div>
    </div>
  );
}

/** The body in the app: the jobs read, the person, the route. */
export function IslerBody({ initial }: { initial?: Partial<IslerQuery> }) {
  // Mine, and every open job of our teams, so Hepsi lists what the bottom strip counts.
  const jobs = useOpenJobs();
  const me = useQuery(meQuery).data?.person.id;
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [now] = useState(() => Date.now());
  if (!jobs) return <p className="p-4 text-grey-5">Yükleniyor…</p>;
  return (
    <IslerView
      jobs={jobs}
      me={me}
      now={now}
      showBrain={!/^\/brains\//.test(path)}
      nameOf={(job) => tileName(job, null)}
      initial={initial}
      onOpen={(job) => openJob(job.id, { name: tileName(job, null) })}
    />
  );
}

/** The window: serbest, 920 × 640, and 1,040 × 760 from 2200 wide. */
export const islerWin = (body: Win["body"]): Win => ({
  id: ISLER_ID,
  mode: "serbest",
  icon: List,
  title: "İşler",
  size: { w: 920, h: 640, wl: 1040, hl: 760 },
  body,
});

/** Opens İşler (from the İŞLERİM label, "+N" and the bottom strip), on a tab, for me or for all. */
export function openIsler(initial?: Partial<IslerQuery>, from?: HTMLElement | null) {
  windows.open(
    islerWin(() => <IslerBody initial={initial} />),
    from,
  );
}
