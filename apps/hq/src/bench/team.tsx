// A team's window on the bench (sitting 1, B5): each state of the ruled preview's shots/book b5-01 to b5-07 in a
// small stand-in app with its own window store. The parts are the real ones (team/TeamView.tsx); the data is
// sample words, every name starts with "Örnek" (and newworker, our own Brain).

import { Users } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { dollars } from "../places/Job.js";
import type { JobLine } from "../shell/jobs.js";
import { cardOf, roadOf, stateOf, type TeamLine } from "../team/derive.js";
import {
  DoneView,
  type NowData,
  NowView,
  type OutputRow,
  type StartButton,
} from "../team/TeamView.js";
import { stateWord, TEAM_TABS } from "../team/TeamWindow.js";
import { tw } from "../team/words.js";
import { createWindows, type Win, WindowLayer, type Windows } from "../ui/parts/Window.js";

export const TEAM_STATES = [
  "work",
  "waiting",
  "idle",
  "paused",
  "beyin",
  "made",
  "made-empty",
  "two",
] as const;
export type TeamState = (typeof TEAM_STATES)[number];

const step = (worker: string, gate = false) =>
  ({
    id: worker,
    worker,
    planned: false,
    service: null,
    next: null,
    loop: null,
    branch: null,
    gate: gate ? { item: "approve", label: "Onay" } : null,
  }) as NonNullable<TeamLine["steps"]>[number];

const TEKLIF: TeamLine = {
  key: "teklif",
  mark: "TE",
  name: "Örnek teklif ekibi",
  starts: [],
  open_jobs: 1,
  line: "Gelen talebe teklif taslağı yazar; siz onaylamadan göndermez.",
  steps: [step("reader"), step("checker"), step("reporter", true)],
};
const BEYIN: TeamLine = {
  key: "beyin",
  mark: "BE",
  name: "Beyin ekibi",
  starts: ["upload"],
  open_jobs: 0,
  line: "Eklenen dosyaları okur, sıralar ve Beyni düzenli tutar.",
  steps: [step("parser"), step("reader"), step("sorter"), step("checker")],
};
const NOW = Date.now();

const job = (over: Partial<JobLine>, worker = "checker"): JobLine =>
  ({
    id: "00000000-0000-4000-8000-000000000001",
    worker: "reader",
    kind: "research",
    brain: { slug: "ornek-lojistik", name: "Örnek Lojistik" },
    started_by: null,
    state: "running",
    wait: null,
    at: {
      step_id: "s",
      worker,
      state: "running",
      since: new Date(Date.now() - 3 * 60_000).toISOString(),
      done: 3,
      total: 14,
    },
    stop_reason: null,
    ended_by: null,
    started_at: "2026-12-13T14:10:00+03:00",
    ended_at: null,
    cost_usd: 0.77,
    subject: { kind: "company", name: "Örnek Market" },
    ...over,
  }) as unknown as JobLine;

const row = (
  id: string,
  name: string,
  who: string,
  fate: string,
  when: string,
  cost: string,
  hot = false,
): OutputRow => ({
  key: id,
  id,
  name,
  who,
  fate,
  hot,
  when,
  cost,
  open: () => {},
});
const ROWS: OutputRow[] = [
  row("T-0006", "Teklif taslağı", "Örnek Market", "Bekliyor", "14:20", "0,77 $", true),
  row("T-0005", "Teklif taslağı", "Örnek Gıda", "Onaylandı", "dün 17:40", "0,64 $"),
  row("T-0004", "Teklif taslağı", "Örnek Lojistik", "Reddedildi", "10 Ara", "0,58 $"),
  row("T-0003", "Teklif taslağı", "Örnek Market", "Onaylandı", "8 Ara", "0,71 $"),
  row("T-0002", "Teklif taslağı", "Örnek Gıda", "Onaylandı", "5 Ara", "0,66 $"),
];
const STARTS: StartButton[] = [{ id: "add", label: "Dosya ekle", meta: null, press: () => {} }];

/** The stand-in for the app's own decision (places/Job.tsx WaitCard): one question, its choices. */
function Decision() {
  return (
    <div data-decision="" className="flex flex-col gap-2">
      <p className="text-lead leading-[1.45]">
        Araştırma 12 $ sınırına geldi. 14 sorunun 11&apos;i bitti. Kendiliğinden daha fazla
        harcamaz.
      </p>
      <span className="flex flex-col gap-1 border border-paper px-4 py-3">
        <b className="font-medium">Bitir, raporu yaz</b>
        <span className="text-grey-6">Kalan 3 soru açık kaynakta yok; bir tur daha bulmaz.</span>
      </span>
      <span className="flex flex-col gap-1 border border-grey-3 px-4 py-3">
        <b className="font-medium">3 $ ekle</b>
        <span className="text-grey-6">
          Bir tur daha döner, en çok 3 $ harcar, sonra yine durur.
        </span>
      </span>
    </div>
  );
}

function nowData(state: TeamState, team: TeamLine): NowData {
  const j =
    state === "work"
      ? job({})
      : state === "waiting"
        ? job({
            state: "person",
            wait: {
              step_id: "s",
              reason: "cap",
              since: "2026-12-13T14:25:00+03:00",
              until: "2026-12-14T14:25:00+03:00",
              item_id: null,
            },
          })
        : state === "paused"
          ? job({})
          : null;
  const paused = state === "paused" ? { reason: "Sınır doldu", by: "Örnek Kişi" } : null;
  return {
    line: team.line ?? null,
    road: roadOf(team, j, NOW),
    paused,
    card: j ? cardOf(team, j, "ornek-lojistik", dollars) : null,
    ...(state === "waiting" ? { decision: <Decision /> } : {}),
    ...(team.key === "beyin" ? { auto: true } : {}),
    starts: team.key === "beyin" ? STARTS : [],
    last: ROWS.slice(0, 3),
    lastTotal: ROWS.length,
  };
}

function seed(state: TeamState, store: Windows) {
  const team = state === "beyin" || state === "made-empty" ? BEYIN : TEKLIF;
  const id = (k: string) => `team-${k}`;
  const open = (t: TeamLine, s: TeamState, tab = "now", slug = "örnek") => {
    const jobs = s === "work" ? [job({})] : s === "waiting" ? [job({ state: "person" })] : [];
    const win: Win = {
      id: id(`${slug}-${t.key}`),
      mode: "serbest",
      icon: Users,
      title: t.name,
      sub: stateWord(stateOf({ paused: s === "paused" ? ({} as never) : null }, jobs)),
      brain: { name: "Örnek Lojistik", colour: 2 },
      tabs: [...TEAM_TABS],
      tab,
      size: { w: 760, h: 640, wl: 840, hl: 720 },
      body: (w) =>
        w.tab === "made" ? (
          <DoneView
            data={{
              counts: s === "made-empty" ? null : { jobs: 12, approved: 9, rejected: 1 },
              rows: s === "made-empty" ? [] : ROWS,
              more: null,
            }}
          />
        ) : (
          <NowView
            data={nowData(s, t)}
            onOpenJob={() => {}}
            onAll={() => store.tab(id(`${slug}-${t.key}`), "made")}
          />
        ),
    };
    store.open(win);
  };
  if (state === "two") {
    open(TEKLIF, "work", "now", "a");
    open({ ...BEYIN }, "idle", "now", "b");
    return;
  }
  open(team, state, state === "made" || state === "made-empty" ? "made" : "now");
}

/** A stand-in app: a bar of 48 and the page box; the windows are its own. */
export function TeamStage({ state, wide }: { state: TeamState; wide: boolean }) {
  const [store] = useState(createWindows);
  useLayoutEffect(() => {
    store.reset();
    seed(state, store);
  }, [state, store]);
  return (
    <div
      data-win-stage={state}
      className={`relative grid grid-rows-[48px_minmax(0,1fr)] overflow-hidden border border-grey-2 bg-night ${
        wide ? "h-[1120px] w-[2200px]" : "h-[740px] w-[1180px]"
      }`}
    >
      <div className="flex items-center gap-6 border-b border-grey-2 px-4">
        <span className="text-head font-medium text-grey-6">HQ</span>
        <span className="text-grey-5">/</span>
        <span className="text-head font-medium">Örnek Lojistik</span>
      </div>
      <main className="p-6">
        <h2 className="text-title font-medium">Harita</h2>
        <p className="mt-2 text-grey-5">{tw.noJob}</p>
      </main>
      <WindowLayer store={store} stage follow={false} />
    </div>
  );
}
