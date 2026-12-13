// Ekle on the bench (sitting 1, B2, first half): Dosyalar, Kontrol (with a file's × and all-there), the HQ's
// picker and the drop layer, in a small stand-in app with its own window store. The drawn parts are the
// app's own (upload/EkleParts.tsx); the samples are invented, every name starts with "Örnek".

import { FilePlus2 } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { Button } from "../ui/parts/Button.js";
import { type FlowState, stuckLine, waitLine } from "../ui/parts/Flow.js";
import { createWindows, WindowLayer, type Windows, type WinPickBrain } from "../ui/parts/Window.js";
import { Dosyalar, DropLayer, EkleBody, Kontrol } from "../upload/EkleParts.js";
import {
  AGENTS,
  Bars,
  type BarView,
  FoundFigure,
  ListHead,
  NowLine,
  type NowTone,
  type ResultRow,
  Sonuc,
  Squares,
} from "../upload/EkleRead.js";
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
  "okuma-erken",
  "okuma-orta",
  "okuma-gec",
  "okuma-bekliyor",
  "sonuc",
  "sonuc-eski",
  "takildi",
  "baslatilamadi",
  "sinir",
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

const NAMES = [
  "Ek protokol 1.pdf",
  "Ek protokol 2.pdf",
  "Örnek Fiyat Listesi.xlsx",
  "Örnek Teslim Raporu Şubat.docx",
  "Örnek Teslim Raporu Mart.docx",
];
const CLAIMS = [3, 3, 5, 7, 7];

/** Okuma's samples: 31 files, the four counts, the found figure, and what stands on the one sentence. */
const READ: Record<
  string,
  { c: number[]; found: number; tone: NowTone; word: string; active: number }
> = {
  "okuma-erken": {
    c: [31, 8, 0, 0],
    found: 0,
    tone: "live",
    word: "Okuyucu · Ek protokol 1.pdf",
    active: 1,
  },
  "okuma-orta": {
    c: [31, 22, 12, 4],
    found: 41,
    tone: "live",
    word: "Ayırıcı · Örnek İrsaliye 009.pdf",
    active: 2,
  },
  "okuma-gec": {
    c: [31, 31, 31, 27],
    found: 93,
    tone: "live",
    word: "Düzenleyici · Örnek Teslim Raporu Mart.docx",
    active: 3,
  },
  "okuma-bekliyor": {
    c: [31, 31, 0, 0],
    found: 12,
    tone: "wait",
    word: "Sırada: model bekleniyor",
    active: 2,
  },
  takildi: {
    c: [3, 3, 0, 0],
    found: 0,
    tone: "stuck",
    word: "Ayrıldı takıldı · 20 dk. Dosyalar güvende.",
    active: 2,
  },
  baslatilamadi: {
    c: [0, 0, 0, 0],
    found: 0,
    tone: "failed",
    word: "Hiçbir şey gönderilmedi.",
    active: 0,
  },
  sinir: {
    c: [31, 31, 9, 4],
    found: 41,
    tone: "cap",
    word: "Bu ayın okuma sınırına gelindi. 22 dosya bekliyor.",
    active: 2,
  },
};

function okuma(state: EkleState) {
  const r = READ[state];
  if (!r) return null;
  const total = state === "takildi" ? 3 : state === "baslatilamadi" ? 3 : 31;
  const bars: BarView[] = STEPS.map((name, k) => ({
    name,
    at: r.c[k] ?? 0,
    of: total,
    on: r.tone === "live" && k === r.active,
    stuck: r.tone === "stuck" && k === r.active,
    wait: r.tone === "wait" && k === r.active ? waitLine(`${AGENTS[k]} sırada`, 2) : null,
    stopped: r.tone === "stuck" && k === r.active ? stuckLine(20) : null,
  }));
  const head =
    r.tone === "stuck"
      ? "Okuma takıldı."
      : r.tone === "failed"
        ? "Başlatılamadı."
        : r.tone === "cap"
          ? "Okuma durdu."
          : r.tone === "wait"
            ? "Sırada bekliyor."
            : "Okunuyor.";
  const middle = (
    <>
      <div className="flex flex-none items-start gap-6">
        <h3 className="min-w-0 flex-1 pt-2 text-title font-medium">{head}</h3>
        <FoundFigure n={r.found} />
      </div>
      <NowLine
        tone={r.tone}
        pct={r.tone === "live" ? Math.round(((r.c[3] ?? 0) / total) * 100) : null}
      >
        {r.tone === "live" ? (
          <>
            <b className="font-medium text-paper">{r.word.split(" · ")[0]}</b>
            {` · ${r.word.split(" · ")[1]}`}
          </>
        ) : (
          r.word
        )}
      </NowLine>
      {r.tone !== "failed" && <Bars bars={bars} />}
      <ListHead label="Okunacak" count={total} />
      <ul aria-label="Dosyalar">
        {NAMES.slice(0, total === 3 ? 3 : 5).map((n, i) => (
          <li
            key={n}
            data-file={n}
            className="flex h-9 items-center gap-3 border-b border-grey-2 px-3 text-grey-6"
          >
            <span className="min-w-0 flex-1 truncate">{n}</span>
            <Squares
              done={r.c[3] && r.c[3] > i ? 4 : Math.min(2, r.active)}
              working={null}
              finished={!!r.c[3] && r.c[3] > i}
            />
            <span className="w-[72px] flex-none text-right text-lbl text-grey-5">
              {r.c[2] && r.c[2] > i ? `${CLAIMS[i]} bilgi` : ""}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
  const sum =
    r.tone === "stuck"
      ? [stuckLine(20)]
      : r.tone === "failed"
        ? ["Başlatılamadı"]
        : r.tone === "cap"
          ? ["Okuma sınırında bekliyor"]
          : ["Pencereyi kapatabilirsiniz.", "İş solda sürer."];
  const actions =
    r.tone === "failed" ? (
      <Button kind="main" label="Tekrar dene" />
    ) : r.tone === "stuck" ? (
      <>
        <Button label="Sola al" icon="shrink" />
        <Button kind="main" label="Tekrar dene" />
      </>
    ) : r.tone === "cap" ? (
      <>
        <Button label="Sola al" icon="shrink" />
        <Button kind="main" label="Sınırı yükselt" />
      </>
    ) : (
      <Button kind="main" label="Sola al" icon="shrink" />
    );
  const bench: FlowState =
    state === "baslatilamadi"
      ? "failed"
      : r.tone === "stuck"
        ? "stuck"
        : r.tone === "wait" || r.tone === "cap"
          ? "waiting"
          : "running";
  const nodes = STEPS.map((step, i) => ({
    name: step,
    line: STEP_LINE[i] as string,
    value: `${r.c[i] ?? 0}/${total}`,
    on: bench === "running" && i === r.active,
    stuck: bench === "stuck" && i === r.active,
    past: (r.c[i] ?? 0) >= total,
    gate: i === 3 ? STEP_GATE : undefined,
    agent: i > 0 ? AGENTS[i] : undefined,
    model: i > 1,
    progress: Math.round(((r.c[i] ?? 0) / total) * 100),
  }));
  return { middle, sum, actions, bench, nodes, found: r.found };
}

/** The Map's areas of Örnek Lojistik as Sonuç colours them (F5.3): the largest first. */
const AREAS = new Map([
  ["musteri", { name: "Müşteriler", colour: 1 }],
  ["teklif", { name: "Teklifler", colour: 2 }],
  ["teslim", { name: "Teslim", colour: 3 }],
  ["para", { name: "Para", colour: 4 }],
]);
const AREA_CODES = ["musteri", "teklif", "teslim", "para"];
const SON: ResultRow[] = NAMES.map((n, i) => ({
  key: n,
  name: n,
  claims: CLAIMS[i] ?? 0,
  bad: null,
  areas: AREA_CODES.slice(i % 4, (i % 4) + 1 + (i % 3)),
}));

function sonuc(old: boolean) {
  const rows: ResultRow[] = [
    ...SON,
    {
      key: "t",
      name: "Örnek Tarama 01.tif",
      claims: null,
      bad: "yazısı okunamıyor",
      retry: old ? undefined : () => {},
    },
  ];
  return {
    middle: (
      <Sonuc
        lead={`${old ? "9 Ara 11:20 · " : ""}${old ? 37 : 30} dosya okundu. Örnek Lojistik Beyni artık bunları biliyor.`}
        added={old ? 212 : 93}
        changed={old ? 14 : 4}
        waiting={3}
        unreadable={old ? 1 : 2}
        links={7}
        count={rows.length}
        rows={rows}
        colours={AREAS}
      />
    ),
    sum: [`${old ? 212 : 93} bilgi`, `${old ? 38 : 32} dosya`],
    actions: (
      <>
        {old && <Button label="Geri" icon="back" />}
        <Button label="Bekleyenleri aç · 3" />
        <Button kind="main" label="Haritada gör" icon="go" />
      </>
    ),
    found: old ? 212 : 93,
  };
}

function seed(state: EkleState, store: Windows) {
  const reading = okuma(state);
  if (reading || state === "sonuc" || state === "sonuc-eski") {
    const res = reading ?? sonuc(state === "sonuc-eski");
    const isResult = !reading;
    const road = [
      ...(reading?.nodes ??
        STEPS.map((step, i) => ({
          name: step,
          line: STEP_LINE[i] as string,
          value: `${state === "sonuc-eski" ? 37 : 30}/${state === "sonuc-eski" ? 37 : 30}`,
          past: true,
          gate: i === 3 ? STEP_GATE : undefined,
          agent: i > 0 ? AGENTS[i] : undefined,
          model: i > 1,
          progress: 100,
        }))),
      {
        name: "Örnek Lojistik Beyni",
        line: "kaynağı olmayan bilgi girmez",
        end: true,
        mark: LOJISTIK.colour,
        value: res.found > 0 ? `+${res.found}` : undefined,
      },
    ];
    const flow: FlowState = reading ? reading.bench : "result";
    store.open({
      id: "ekle",
      mode: "odak",
      icon: FilePlus2,
      title: "Dosya ekle",
      brain: LOJISTIK,
      controls: ["fold"],
      running: flow === "running",
      size: { w: 1080, h: 680, wl: 1160, hl: 740 },
      body: (
        <EkleBody
          steps={[
            { name: "Dosyalar", chose: "31 dosya" },
            { name: "Kontrol", chose: isResult ? "kontrol edildi" : "31 okunacak" },
            { name: "Okuma", chose: isResult ? "bitti" : undefined },
            { name: "Sonuç" },
          ]}
          at={isResult ? 3 : 2}
          state={flow}
          plan={road}
          planTitle="Ne olacak"
        >
          {res.middle}
        </EkleBody>
      ),
      foot: { sum: <Sum parts={res.sum} />, actions: res.actions },
    });
    return;
  }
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
                : [`${t.read} dosya`, "yaklaşık 6 dk", "yaklaşık 0,80 $"]
          }
          tip="Son 30 günde okunan 1.240 sayfadan ölçüldü · 13.12.2026"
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
