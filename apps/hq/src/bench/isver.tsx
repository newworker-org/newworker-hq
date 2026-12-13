// İş ver on the bench (sitting 1, B3): each state of the ruled preview's shots/ekle (23, 28) in a small
// stand-in app with its own window store. Sample words only, every name starts with "Örnek" (and newworker).

import { LayoutGrid } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { type IsverTeam, IsverView, isver } from "../research/Isver.js";
import { createWindows, WindowLayer, type Windows, type WinPickBrain } from "../ui/parts/Window.js";

export const ISVER_STATES = ["brain", "brain-no-team", "hq", "hq-picker"] as const;
export type IsverState = (typeof ISVER_STATES)[number];

const PICK: WinPickBrain[] = [
  { id: "nw", name: "newworker", colour: 4, fill: "border-paper bg-paper" },
  { id: "ol", name: "Örnek Lojistik", colour: 2 },
  { id: "og", name: "Örnek Gıda", colour: 5 },
  { id: "om", name: "Örnek Market", colour: 3 },
];

const press = () => {};
const BEYIN: IsverTeam = {
  key: "beyin",
  name: "Beyin ekibi",
  line: "Dosyaları okur, bilgiyi düzenli tutar, gece bakımını yapar.",
  self: { add: press },
  jobs: [],
};
const job = (id: string, label: string, meta: string | null) => ({ id, label, meta, press });

const TEAMS: Record<IsverState, IsverTeam[]> = {
  brain: [
    BEYIN,
    {
      key: "teklif",
      name: "Örnek teklif ekibi",
      line: "Gelen talebe teklif taslağı yazar.",
      jobs: [job("t", "Örnek teklif taslağı", "en çok 2 $")],
    },
    {
      key: "sevkiyat",
      name: "Örnek sevkiyat ekibi",
      line: "Geciken teslimleri izler, rapor çıkarır.",
      jobs: [job("s", "Örnek gecikme raporu", "en çok 1 $")],
    },
  ],
  "brain-no-team": [BEYIN],
  hq: [
    BEYIN,
    {
      key: "arastirma",
      name: isver.researchTeam,
      line: isver.researchLine,
      jobs: [job("r", isver.research, isver.cap(12))],
    },
    { key: "toplanti", name: "Toplantı", line: "Toplantı notlarını bilgiye çevirir.", jobs: [] },
  ],
  "hq-picker": [],
};

function seed(state: IsverState, store: Windows) {
  const hq = state.startsWith("hq");
  const teams = state === "hq-picker" ? TEAMS.hq : TEAMS[state];
  store.open({
    id: "isver",
    mode: "odak",
    icon: LayoutGrid,
    title: isver.title,
    controls: [],
    size: { w: 720, h: "auto", wl: 800, hl: "auto" },
    brain: hq ? PICK[0] : { name: "Örnek Lojistik", colour: 2 },
    ...(hq ? { pick: PICK, picked: "nw", onPick: (id: string) => store.pick("isver", id) } : {}),
    body: <IsverView ours={hq} teams={teams} />,
  });
}

/** A stand-in app: a bar of 48 and the page box; the window is its own. */
export function IsverStage({ state, wide }: { state: IsverState; wide: boolean }) {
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
        {!state.startsWith("hq") && (
          <>
            <span className="text-grey-5">/</span>
            <span className="text-head font-medium">Örnek Lojistik</span>
          </>
        )}
      </div>
      <main className="p-6">
        <h2 className="text-title font-medium">{state.startsWith("hq") ? "Bugün" : "Harita"}</h2>
      </main>
      <WindowLayer store={store} stage follow={false} pickOpen={state === "hq-picker"} />
    </div>
  );
}
