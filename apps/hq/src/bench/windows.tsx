// The window part on the bench (screen book sitting 1, B1): each state of the ruled preview's
// shots/window drawn in a small stand-in app (a bar, the left strip, the page box, the bottom strip),
// each with its own store, so every state is live: drag it, size it, fold it, press Esc.
// Sample words only, every name starts with "Örnek" (and newworker, our own Brain).

import { Brain, FilePlus, FileText, LayoutGrid, MessageSquare } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../ui/parts/Button.js";
import { Field } from "../ui/parts/Field.js";
import { ToastLine, toasts } from "../ui/parts/Toast.js";
import {
  createWindows,
  type Win,
  WindowLayer,
  type Windows,
  type WinPickBrain,
} from "../ui/parts/Window.js";

export const WINDOW_STATES = [
  "odak-flow",
  "odak-tabs",
  "picker",
  "picked",
  "serbest",
  "two",
  "folded",
  "max",
  "fourth",
  "pinned",
] as const;
export type WindowState = (typeof WINDOW_STATES)[number];

const LOJISTIK = { name: "Örnek Lojistik", colour: 2 as const };
const PICK: WinPickBrain[] = [
  { id: "nw", name: "newworker", colour: 4 },
  { id: "ol", name: "Örnek Lojistik", colour: 2 },
  { id: "og", name: "Örnek Gıda", colour: 5 },
  { id: "om", name: "Örnek Market", colour: 3 },
];

const row = (left: ReactNode, right?: ReactNode, key?: string) => (
  <div
    key={key}
    className="flex h-10 items-center gap-3 border-b border-grey-2 px-3 whitespace-nowrap text-grey-6"
  >
    <span className="min-w-0 flex-1 truncate">{left}</span>
    {right && <span className="text-grey-5">{right}</span>}
  </div>
);

/** The sample body of a deciding window: steps, the one question, Ne olacak. */
function FlowBody() {
  const steps = ["Örnek seçim", "Örnek kontrol", "Örnek çalışma", "Örnek sonuç"];
  return (
    <div className="grid h-full min-h-0 grid-cols-[200px_minmax(0,1fr)_304px]">
      <ol className="border-r border-grey-2 py-6">
        {steps.map((name, i) => (
          <li
            key={name}
            className={`flex gap-3 px-4 py-2.5 ${i === 1 ? "bg-grey-2 text-paper" : i === 0 ? "text-grey-6" : "text-grey-5"}`}
          >
            <span
              className={`lbl-plain grid size-5 flex-none place-items-center border ${i === 1 ? "border-paper bg-paper text-night" : i === 0 ? "border-grey-3 bg-grey-3 text-paper" : "border-grey-4"}`}
            >
              {i === 0 ? "✓" : i + 1}
            </span>
            <div className="min-w-0">
              <div className="leading-5 font-medium">{name}</div>
              {i === 0 && <div className="num text-grey-5">38 örnek dosya</div>}
            </div>
          </li>
        ))}
      </ol>
      <div className="flex min-h-0 min-w-0 flex-col overflow-auto p-10">
        <h3 className="text-title font-medium">Örnek soru burada durur?</h3>
        <p className="text-lead mt-2 text-grey-6">
          Örnek cümle: sorunun altında tek bir açıklama satırı durur.
        </p>
        <div className="mt-8 grid grid-cols-2 gap-px border border-grey-2 bg-grey-2">
          {[
            ["31", "Örnek okunacak"],
            ["5", "Örnek beyinde"],
            ["2", "Örnek okunamaz"],
            ["12,4 MB", "Örnek toplam"],
          ].map(([n, label]) => (
            <div key={label} className="grid gap-2 bg-grey-1 px-4 py-5">
              <b className="text-figure leading-none font-medium tracking-[-0.02em] whitespace-nowrap">
                {n}
              </b>
              <span className="lbl truncate text-grey-5">{label}</span>
            </div>
          ))}
        </div>
        <Field label="Örnek alan" example="Örnek yazı" className="mt-8" />
        <div className="mt-6 border-t border-grey-2">
          {["Örnek Sözleşme 2025.pdf", "Örnek Fiyat Listesi.xlsx", "Örnek Teslim Raporu.docx"].map(
            (n) => row(n, "1,2 MB", n),
          )}
        </div>
      </div>
      <aside className="border-l border-grey-2 bg-night p-6">
        <div className="lbl mb-4 text-grey-5">Ne olacak</div>
        {[
          ["Geldi", "31"],
          ["Okundu", "22"],
          ["Ayrıldı", ""],
          ["Anlaşıldı", ""],
        ].map(([name, n], i) => (
          <div
            key={name}
            className={`mb-5 flex h-10 items-center justify-between border px-3 ${i === 1 ? "border-paper text-paper" : "border-grey-3 text-grey-6"}`}
          >
            {name}
            <span>{n}</span>
          </div>
        ))}
      </aside>
    </div>
  );
}

const tabsBody = (w: Win) =>
  w.tab === "b" ? (
    <div className="grid place-items-center gap-6 p-12 text-center">
      <p className="text-lead text-grey-5">Örnek boş sayfa cümlesi.</p>
      <Button kind="main" label="Örnek düğme" />
    </div>
  ) : w.tab === "c" ? (
    <div className="grid gap-3 px-8 pt-6 pb-8">
      <Field label="Örnek alan" example="Örnek yazı" />
      <p className="text-lead text-grey-6">Örnek açıklama.</p>
    </div>
  ) : (
    <div className="px-8 pt-6 pb-8">
      <h3 className="text-title font-medium">Örnek liste</h3>
      <p className="text-lead mt-2 text-grey-6">Örnek cümle.</p>
      <div className="mt-6 border-t border-grey-2">
        {[1, 2, 3, 4, 5].map((i) => row(`Örnek satır ${i}`, `${i * 3} bilgi`, `r${i}`))}
      </div>
    </div>
  );

/** The four sample windows of the preview's own test bar, and two more for the fourth. */
export const SAMPLES = {
  flow: (tile: () => Element | null): Win => ({
    id: "flow",
    mode: "odak",
    icon: FilePlus,
    title: "Örnek akış",
    brain: LOJISTIK,
    size: { w: 1080, h: 680, wl: 1160, hl: 740 },
    running: true,
    foldTo: tile,
    controls: ["fold"],
    body: <FlowBody />,
    foot: {
      sum: (
        <>
          <span>
            <b>31</b> örnek dosya
          </span>
          <span>
            yaklaşık <b>6 dk</b>
          </span>
          <span>
            en çok <b>0,80 $</b>
          </span>
        </>
      ),
      actions: (
        <>
          <Button label="Geri" />
          <Button kind="main" label="İleri" />
        </>
      ),
    },
  }),
  tabs: (tab = "a", picked?: string): Win => ({
    id: "tabs",
    mode: "odak",
    icon: Brain,
    title: "Örnek sekmeler",
    sub: "Örnek alt satır",
    brain: PICK.find((b) => b.id === picked) ?? null,
    pick: PICK,
    picked,
    size: { w: 720, h: "auto", wl: 800 },
    tabs: [
      { key: "a", label: "Örnek bir" },
      { key: "b", label: "Örnek iki", dot: true },
      { key: "c", label: "Örnek üç" },
    ],
    tab,
    body: tabsBody,
    foot: {
      sum: "Örnek sonuç satırı",
      actions: (
        <>
          <Button label="Vazgeç" />
          <Button label="Örnek kaydet" closed />
        </>
      ),
    },
  }),
  s1: (): Win => ({
    id: "s1",
    mode: "serbest",
    icon: MessageSquare,
    title: "Örnek serbest",
    sub: "Örnek alt satır",
    brain: LOJISTIK,
    size: { w: 720, h: 640, wl: 800, hl: 760 },
    body: (
      <div className="px-8 pt-6 pb-8">
        <Field label="Örnek alan" example="Örnek soru" className="mb-6" />
        <div className="lbl mb-2 text-grey-5">Örnek liste</div>
        <div className="border-t border-grey-2">
          {[1, 2, 3].map((i) => row(`Örnek soru ${i}`, undefined, `q${i}`))}
        </div>
      </div>
    ),
  }),
  s2: (): Win => ({
    id: "s2",
    mode: "serbest",
    icon: LayoutGrid,
    title: "Örnek ekip",
    sub: "Hazır",
    brain: LOJISTIK,
    size: { w: 760, h: 640, wl: 840, hl: 720 },
    tabs: [
      { key: "simdi", label: "Şimdi" },
      { key: "yap", label: "Yaptıkları" },
      { key: "mesaj", label: "Mesaj" },
    ],
    tab: "simdi",
    body: (w: Win) =>
      w.tab === "simdi" ? (
        <div className="grid h-full place-content-center justify-items-center gap-6">
          <p className="text-lead text-grey-5">Şu an iş yok.</p>
          <Button label="Örnek iş" />
        </div>
      ) : (
        <div>{[1, 2, 3, 4].map((i) => row(`Örnek iş ${i}`, "dün 18:40", `j${i}`))}</div>
      ),
  }),
  small: (id: string, title: string, w: number, h: number): Win => ({
    id,
    mode: "serbest",
    icon: id === "s3" ? MessageSquare : LayoutGrid,
    title,
    brain: LOJISTIK,
    size: { w, h },
    body: <p className="text-lead px-8 pt-8 text-grey-6">Örnek.</p>,
  }),
};

/** What each state does to its store once the stage is drawn. */
function seed(state: WindowState, store: Windows, tile: () => Element | null) {
  switch (state) {
    case "odak-flow":
      return store.open(SAMPLES.flow(tile));
    case "odak-tabs":
    case "picker":
      return store.open(SAMPLES.tabs());
    case "picked":
      return store.open(SAMPLES.tabs("c", "ol"));
    case "serbest":
      return store.open(SAMPLES.s1());
    case "two":
      store.open(SAMPLES.s1());
      return store.open(SAMPLES.s2());
    case "folded":
      store.open(SAMPLES.s1());
      store.open(SAMPLES.s2());
      return store.fold("s1");
    case "max":
      store.open(SAMPLES.s2());
      return store.toggle("s2", "max");
    case "fourth":
      store.open(SAMPLES.s1());
      store.open(SAMPLES.s2());
      store.open(SAMPLES.small("s3", "Örnek üçüncü", 600, 400));
      store.open(SAMPLES.small("s4", "Örnek dördüncü", 560, 380));
      // The stage draws this toast itself: the app's one toast stays free.
      return toasts.remove();
    case "pinned":
      store.open(SAMPLES.s1());
      store.open(SAMPLES.s2());
      store.toggle("s1", "pinned");
      return store.leavePage();
  }
}

/**
 * A stand-in app: a bar of 48, the left strip with a job tile, the page box, the strip of 32. Its
 * windows are its own. 1180 × 740 on the bench at 1536; 2200 × 1120 on the wide screen.
 */
export function WindowStage({ state, wide }: { state: WindowState; wide: boolean }) {
  const [store] = useState(createWindows);
  const tile = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(state === "pinned" ? "Bugün" : "Harita");
  useLayoutEffect(() => {
    store.reset();
    seed(state, store, () => tile.current);
  }, [state, store]);
  return (
    <div
      data-win-stage={state}
      className={`relative grid grid-rows-[48px_minmax(0,1fr)_32px] overflow-hidden border border-grey-2 bg-night ${
        wide ? "h-[1120px] w-[2200px]" : "h-[740px] w-[1180px]"
      }`}
    >
      <div className="flex items-center gap-6 border-b border-grey-2 px-4">
        <span className="text-head font-medium text-grey-6">HQ</span>
        <span className="text-grey-5">/</span>
        <span className="text-head font-medium">Örnek Lojistik</span>
        <span className="flex-1" />
        {["Bugün", "Harita"].map((p) => (
          <Button
            key={p}
            size="S"
            kind="quiet"
            pressed={page === p}
            label={p}
            onPress={() => {
              if (p !== page) store.leavePage();
              setPage(p);
            }}
          />
        ))}
        <span className="flex-1" />
        <Button size="S" label="Örnek serbest aç" onPress={() => store.open(SAMPLES.s1())} />
        <Button size="S" label="Örnek ekip aç" onPress={() => store.open(SAMPLES.s2())} />
        <Button
          size="S"
          label="Örnek akış aç"
          onPress={() => store.open(SAMPLES.flow(() => tile.current))}
        />
      </div>
      <div className="grid min-h-0 grid-cols-[72px_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-3 border-r border-grey-2 pt-4">
          <span className="lbl text-grey-5">İşlerim</span>
          <div
            ref={tile}
            tabIndex={-1}
            data-job-id="ornek-is"
            className="grid size-12 place-items-center border border-grey-3 text-grey-6"
          >
            <FileText aria-hidden="true" size={16} strokeWidth={1.6} />
          </div>
        </div>
        <main data-page-box="" className="min-h-0 overflow-hidden p-6">
          <h2 className="text-title font-medium">{page}</h2>
          <p className="mt-2 text-grey-5">Arkadaki sayfa. Serbest pencere açıkken kullanılır.</p>
        </main>
      </div>
      <div className="flex items-center border-t border-grey-2 px-3 text-grey-5">
        <span className="num">Örnek alt şerit</span>
      </div>
      <WindowLayer store={store} stage follow={false} pickOpen={state === "picker"} />
      {state === "fourth" && (
        // The toast of the fourth, drawn where the frame's toast stands (bottom left, above the strip).
        <div className="absolute bottom-12 left-[84px] z-70">
          <ToastLine
            news={{
              line: "Örnek serbest kapandı",
              action: { label: "Geri aç", run: () => store.open(SAMPLES.s1()) },
            }}
          />
        </div>
      )}
    </div>
  );
}
