// Ekle on the bench (sitting 1, B2, first half): Dosyalar, Kontrol (with a file's × and all-there), the HQ's
// picker and the drop layer, in a small stand-in app with its own window store. The drawn parts are the
// app's own (upload/EkleParts.tsx); the samples are invented, every name starts with "Örnek".

import { FilePlus2 } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { Button } from "../ui/parts/Button.js";
import { createWindows, WindowLayer, type Windows, type WinPickBrain } from "../ui/parts/Window.js";
import { Dosyalar, DropLayer, EkleBody, Kontrol } from "../upload/EkleParts.js";
import { Sum } from "../upload/EkleWindow.js";
import { type PlanFile, tally, type Verdict } from "../upload/preflight.js";
import { STEP_GATE, STEP_LINE, STEPS } from "../upload/steps.js";

export const EKLE_STATES = [
  "dosyalar",
  "kontrol",
  "kontrol-hepsi-var",
  "hq-secici",
  "hq-kontrol",
  "birak",
] as const;
export type EkleState = (typeof EKLE_STATES)[number];

const LOJISTIK = { name: "Örnek Lojistik", colour: 2 as const };
const PICK: WinPickBrain[] = [
  { id: "nw", name: "newworker", colour: 4 },
  { id: "ol", name: "Örnek Lojistik", colour: 2 },
  { id: "og", name: "Örnek Gıda", colour: 5 },
];

const file = (name: string, mb: number, verdict: Verdict, detail?: string): PlanFile => ({
  key: name,
  name,
  path: "",
  bytes: Math.round(mb * 1024 ** 2),
  verdict,
  pages: null,
  out: false,
  ...(verdict === "seen" ? { record: "r1" } : {}),
  ...(detail ? { detail } : {}),
});
const SAMPLE: PlanFile[] = [
  file("Örnek Sözleşme 2025.pdf", 1.8, "read"),
  file("Örnek Ek Protokol 1.pdf", 0.4, "read"),
  file("Örnek Ek Protokol 2.pdf", 0.3, "read"),
  file("Örnek Fiyat Listesi.xlsx", 0.6, "read"),
  file("Örnek Teslim Raporu Şubat.docx", 0.9, "read"),
  file("Örnek Teslim Raporu Mart.docx", 0.9, "read"),
  file("Örnek Eski Sözleşme.pdf", 1.1, "seen"),
  file("Örnek Eski Fiyat Listesi.xlsx", 0.5, "seen"),
  file("Örnek Çizim.dwg", 2.4, "unsupported"),
];
const ALL_SEEN = SAMPLE.filter((f) => f.verdict === "seen");

const road = (name: string) => [
  ...STEPS.map((step, i) => ({
    name: step,
    line: STEP_LINE[i] as string,
    gate: i === 3 ? STEP_GATE : undefined,
  })),
  { name, line: "kaynağı olmayan bilgi girmez", end: true },
];

function seed(state: EkleState, store: Windows) {
  const hq = state === "hq-secici" || state === "hq-kontrol";
  const files = state === "kontrol-hepsi-var" ? ALL_SEEN : SAMPLE;
  const t = tally(files);
  const kontrol = state === "kontrol" || state === "kontrol-hepsi-var";
  const middle = kontrol ? (
    <Kontrol
      files={files}
      t={t}
      ready
      progress=""
      allSeen={state === "kontrol-hepsi-var"}
      onTakeOut={() => {}}
      onOpen={() => {}}
    />
  ) : state === "hq-kontrol" ? (
    <p className="text-title font-medium">3 dosya seçildi.</p>
  ) : (
    <Dosyalar
      colour={hq ? null : 2}
      slug={hq ? "" : "ornek-lojistik"}
      onFiles={() => {}}
      onFolder={() => {}}
      onOpen={() => {}}
    />
  );
  store.open({
    id: "ekle",
    mode: "odak",
    icon: FilePlus2,
    title: "Dosya ekle",
    brain: hq ? null : LOJISTIK,
    ...(hq ? { pick: PICK } : {}),
    controls: ["fold"],
    size: { w: 1080, h: 680, wl: 1160, hl: 740 },
    body: (
      <EkleBody
        steps={[
          { name: "Dosyalar", chose: kontrol ? `${files.length} dosya` : undefined },
          { name: "Kontrol", chose: kontrol ? `${t.read} okunacak` : undefined },
          { name: "Okuma" },
          { name: "Sonuç" },
        ]}
        at={kontrol || state === "hq-kontrol" ? 1 : 0}
        state="step"
        plan={road(hq ? "Hangi Beyne?" : "Örnek Lojistik Beyni")}
        planTitle="Ne olacak"
      >
        {middle}
      </EkleBody>
    ),
    foot: {
      sum: (
        <Sum
          parts={
            !kontrol
              ? ["Henüz dosya yok"]
              : state === "kontrol-hepsi-var"
                ? ["Gönderilecek yeni dosya yok"]
                : [`${t.read} dosya`]
          }
        />
      ),
      actions: kontrol ? (
        <>
          <Button label="Geri" icon="back" />
          <Button kind="main" label={state === "kontrol-hepsi-var" ? "Beyinde aç" : "Başlat"} />
        </>
      ) : (
        <Button label="İleri" icon="go" closed />
      ),
    },
  });
}

/** A stand-in app: a bar of 48 and the page box; the window and the drop layer are its own. */
export function EkleStage({ state, wide }: { state: EkleState; wide: boolean }) {
  const [store] = useState(createWindows);
  useLayoutEffect(() => {
    store.reset();
    if (state !== "birak") seed(state, store);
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
      <main data-page-box="" className="relative p-6">
        <h2 className="text-title font-medium">Harita</h2>
        {state === "birak" && <DropLayer brain={LOJISTIK} />}
      </main>
      <WindowLayer store={store} stage follow={false} pickOpen={state === "hq-secici"} />
    </div>
  );
}
