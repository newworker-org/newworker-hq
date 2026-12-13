// The left strip and İşler on the bench (SPEC A4, A5): the strip slim and wide with each tile state, five
// tiles and "+7", no jobs, the card for each state, Sabit with two pins and the "+" list open, the first day;
// İşler in each tab, the Yükleme chip, Benim and Hepsi, empty. Örnek data only.

import type { ReactNode } from "react";
import { twoLetters } from "../shell/FrameRail.js";
import { IslerView } from "../shell/Isler.js";
import type { JobLine, Tile } from "../shell/jobs.js";
import { tileName } from "../shell/jobs.js";
import { type PinView, StripView } from "../shell/StripView.js";
import { type IslerQuery, tileView } from "../shell/stripWords.js";

export const STRIP_STATES = [
  "tiles",
  "five",
  "none",
  "card-running",
  "card-stuck",
  "card-person",
  "card-done",
  "sabit",
  "plus",
  "first-day",
] as const;
export const ISLER_STATES = ["sur", "bek", "bit", "yukleme", "benim", "hepsi", "bos"] as const;

const NOW = Date.parse("2026-12-13T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const hex = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const ME = "me";

function job(n: number, over: Partial<JobLine> = {}): JobLine {
  return {
    id: hex(n),
    worker: "reader",
    kind: "upload",
    brain: { slug: "ornek-lojistik", name: "Örnek Lojistik" },
    started_by: { id: ME, name: "Örnek Kişi" },
    state: "running",
    wait: null,
    at: {
      step_id: hex(900 + n),
      worker: "reader",
      state: "running",
      since: ago(1),
      done: 5,
      total: 40,
    },
    stop_reason: null,
    ended_by: null,
    started_at: ago(12),
    ended_at: null,
    cost_usd: 0.62,
    upload: { files: 40, at_rest: 5, needs_you: 0, problems: 0 },
    ...over,
  } as JobLine;
}
const stuck = job(1, {
  at: {
    step_id: hex(901),
    worker: "reader",
    state: "running",
    since: ago(20),
    done: 31,
    total: 40,
  } as never,
});
const person = job(2, {
  kind: "research",
  brain: { slug: "ornek-gida", name: "Örnek Gıda" },
  state: "person",
  wait: { step_id: hex(902), reason: "cap", since: ago(5), until: ago(0), item_id: null } as never,
  upload: undefined,
});
const running = job(3);
const done = job(4, {
  state: "done",
  at: null,
  started_at: ago(26 * 60),
  ended_at: ago(24 * 60),
  upload: {
    files: 110,
    at_rest: 96,
    needs_you: 3,
    problems: 14,
    facts_added: 96,
    facts_waiting: 3,
  },
});
const tile = (j: JobLine, state: Tile["state"], minutes: number | null = null): Tile => ({
  job: j,
  state,
  minutes,
});
const FOUR = [
  tile(stuck, "stuck", 20),
  tile(person, "person"),
  tile(running, "running"),
  tile(done, "done"),
];
const views = (t: Tile[]) => t.map((x) => tileView(x, tileName(x.job, null), NOW));
const MORE = Array.from({ length: 5 }, (_, i) =>
  tile(job(10 + i, { brain: { slug: `ornek-${i}`, name: `Örnek ${i}` } }), "running"),
);

const PINS: PinView[] = [
  {
    key: "brain:ornek-lojistik",
    name: "Örnek Lojistik",
    two: twoLetters("Örnek Lojistik"),
    team: false,
    colour: 2,
    sub: "228 bilgi",
    figs: [
      { n: "228", label: "Bilgi", tone: "" },
      { n: "3", label: "Bekleyen", tone: "y" },
      { n: "7", label: "Boşluk", tone: "" },
    ],
  },
  {
    key: "team:arastirma",
    name: "Araştırma",
    two: "",
    team: true,
    colour: null,
    sub: "2 çalışıyor · 34 sırada",
    figs: [
      { n: "2", label: "Çalışıyor", tone: "" },
      { n: "34", label: "Sırada", tone: "" },
      { n: "1", label: "Bekliyor", tone: "y" },
    ],
  },
];
const PLUS = [
  { key: "brain:ornek-lojistik", label: "Örnek Lojistik", sub: "Beyin", pinned: true },
  { key: "brain:ornek-gida", label: "Örnek Gıda", sub: "Beyin", pinned: false },
  { key: "team:arastirma", label: "Araştırma", sub: "Ekip", pinned: true },
  { key: "team:toplanti", label: "Toplantı", sub: "Ekip", pinned: false },
];
const STARTERS = (wide: boolean): ReactNode => (
  <ul data-starters="">
    {[
      ["Sor", ","],
      ["Ekle", "E"],
      ["İş ver", ""],
    ].map(([w, k]) => (
      <li key={w}>
        <button
          type="button"
          className={`flex w-full items-center ${wide ? "h-11 gap-3 px-4" : "h-14 flex-col justify-center gap-1 lbl text-grey-6"}`}
        >
          <span aria-hidden="true" className="size-5 border border-grey-5" />
          <span className={wide ? "flex-1 text-left" : ""}>{w}</span>
          {wide && k && <kbd className="lbl border border-grey-3 px-1 text-grey-5">{k}</kbd>}
        </button>
      </li>
    ))}
  </ul>
);

export function LeftStripSample({
  state,
  wide,
}: {
  state: (typeof STRIP_STATES)[number];
  wide: boolean;
}) {
  const tiles =
    state === "none" || state === "sabit" || state === "plus"
      ? []
      : state === "five"
        ? [...FOUR, MORE[0] as Tile]
        : FOUR;
  const first = state === "first-day";
  return (
    <div
      data-strip-sample={state}
      className={`relative flex h-[720px] border border-grey-2 bg-night ${wide ? "w-[264px]" : "w-[72px]"} ${state.startsWith("card-") ? "mr-[344px]" : state === "plus" ? "mr-[320px]" : ""}`}
    >
      <StripView
        wide={wide}
        onWiden={() => {}}
        starters={STARTERS(wide)}
        tiles={views(first ? [] : tiles)}
        count={state === "five" ? 12 : tiles.length}
        more={state === "five" ? 7 : 0}
        onIsler={() => {}}
        onTile={() => {}}
        onTileAct={() => {}}
        pins={state === "sabit" || state === "plus" ? PINS : []}
        onPin={() => {}}
        onUnpin={() => {}}
        plus={PLUS}
        onTogglePin={() => {}}
        plusOpen={state === "plus"}
        firstDay={
          first
            ? {
                done: 1,
                steps: ["Beyni tanıt", "Dosya ekle", "İlk soruyu sor", "Bir şirket araştır"].map(
                  (word) => ({ word }),
                ),
              }
            : undefined
        }
        forceCard={
          state.startsWith("card-")
            ? `job:${{ "card-running": running, "card-stuck": stuck, "card-person": person, "card-done": done }[state as "card-running"]?.id}`
            : undefined
        }
      />
    </div>
  );
}

const ALL_JOBS: JobLine[] = [
  stuck,
  person,
  running,
  done,
  job(5, { started_by: null, kind: "research", state: "running", upload: undefined }),
  job(6, {
    state: "done",
    at: null,
    ended_at: ago(300),
    started_at: ago(306),
    upload: { files: 31, at_rest: 31, needs_you: 0, problems: 0, facts_added: 31 },
  }),
];

export function IslerSample({
  state,
  wide,
}: {
  state: (typeof ISLER_STATES)[number];
  wide: boolean;
}) {
  const initial = {
    sur: {},
    bek: { tab: "bek" },
    bit: { tab: "bit" },
    yukleme: { tab: "bit", kind: "upload", all: true },
    benim: { all: false },
    hepsi: { all: true },
    bos: { tab: "bit" },
  }[state] as Partial<IslerQuery>;
  const jobs = state === "bos" ? [] : ALL_JOBS;
  return (
    <div
      data-isler-sample={state}
      className={`border border-grey-3 bg-grey-1 ${wide ? "h-[760px] w-[1040px]" : "h-[640px] w-[920px]"}`}
    >
      <IslerView
        jobs={jobs}
        me={ME}
        now={NOW}
        showBrain
        nameOf={(j) => tileName(j, null)}
        initial={initial}
        onOpen={() => {}}
      />
    </div>
  );
}
