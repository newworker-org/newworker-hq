// The three step flows on the bench (the lead's ruling, 10 Dec): Ekle, Araştır, Yeni Beyin, each
// one focused window in the middle of the screen. Sample data only; "Başlat" sends nothing.

import { Button } from "../ui/parts/Button.js";
import { Field } from "../ui/parts/Field.js";
import { PickRow } from "../ui/parts/Menu.js";
import { PickerList } from "../ui/parts/Picker.js";
import type { FlowStep, StepFlowProps, Values } from "../ui/parts/StepFlow.js";
import { type Colour, colourOf } from "../ui/parts/Swatch.js";
import { RECENT, sampleBrains } from "./samples.js";

const BRAINS = sampleBrains(30);
const LOJISTIK = { name: "Örnek Lojistik", colour: 2 as Colour };
const brainOf = (id: string | undefined) => {
  const found = BRAINS.find((b) => b.id === id);
  return found ? { name: found.name, colour: found.colour } : null;
};
const later = (line: string) => new Promise<string>((done) => setTimeout(() => done(line), 600));

function pickBrain(): FlowStep {
  return {
    name: "Beyin",
    need: "Önce dosyaların gideceği Beyni seçin.",
    ready: (v) => !!v.brain,
    body: (v, set) => (
      <PickerList
        brains={BRAINS}
        recent={RECENT}
        current={v.brain}
        onPick={(b) => b !== "all" && set("brain", b.id)}
      />
    ),
  };
}

const files: FlowStep = {
  name: "Dosyalar",
  need: "Önce dosya seçin.",
  ready: (v) => Number(v.files ?? 0) > 0,
  body: (v, set) => (
    <div className="grid justify-items-start gap-3">
      <p className="text-grey-6">
        {Number(v.files ?? 0) > 0
          ? `${v.files} dosya seçildi: Örnek Depo Sözleşmesi.pdf ve diğerleri.`
          : "Dosyaları buraya bırakın ya da seçin."}
      </p>
      <Button
        icon="plus"
        label="Örnek dosya seç"
        onPress={() => set("files", String(Number(v.files ?? 0) + 40))}
      />
    </div>
  ),
};

const count: FlowStep = {
  name: "Gönder",
  body: (v) => {
    const n = Number(v.files ?? 0);
    return (
      <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1">
        <dt className="text-grey-6">Dosya</dt>
        <dd className="num">{n}</dd>
        <dt className="text-grey-6">Okunacak</dt>
        <dd className="num">{Math.max(0, n - 1)}</dd>
        <dt className="text-grey-6">Beyinde zaten var</dt>
        <dd className="num">0</dd>
        <dt className="text-grey-6">Okunamıyor: Örnek Tarama.tif</dt>
        <dd className="num">{n > 0 ? 1 : 0}</dd>
      </dl>
    );
  },
};

export type FlowId = "ekle-brain" | "ekle-house" | "arastir" | "yeni";

export const FLOWS: Record<FlowId, Omit<StepFlowProps, "start" | "onClose" | "contained">> = {
  "ekle-brain": {
    title: "Ekle",
    brain: () => LOJISTIK,
    steps: [files, count],
    last: "Başlat",
    run: (v) =>
      later(
        `Yükleme başladı · ${v.files} dosya. Alttaki şeritte sürüyor; sayfadan çıkabilirsiniz.`,
      ),
  },
  "ekle-house": {
    title: "Ekle",
    brain: (v) => brainOf(v.brain),
    steps: [pickBrain(), files, count],
    last: "Başlat",
    run: (v) =>
      later(
        `Yükleme başladı · ${v.files} dosya, ${brainOf(v.brain)?.name}. Alttaki şeritte sürüyor.`,
      ),
  },
  arastir: {
    title: "Araştır",
    brain: (v) => brainOf(v.brain),
    steps: [
      {
        name: "Konu",
        need: "Önce neyin araştırılacağını yazın.",
        ready: (v) => (v.konu ?? "").trim() !== "",
        body: (v, set) => (
          <Field
            kind="many"
            label="Ne araştırılsın?"
            example="Örnek Lojistik'in depoları ve kapasitesi"
            value={v.konu ?? ""}
            onChange={(x) => set("konu", x)}
          />
        ),
      },
      {
        name: "Kapsam",
        need: "Önce bir Beyin seçin.",
        ready: (v) => !!v.brain,
        body: (v, set) => (
          <PickerList
            brains={BRAINS}
            recent={RECENT}
            current={v.brain}
            onPick={(b) => b !== "all" && set("brain", b.id)}
          />
        ),
      },
      {
        name: "Başlat",
        body: (v) => (
          <p className="text-grey-6">
            {brainOf(v.brain)?.name ?? "Örnek Lojistik"} için 3 tur araştırma. Tahmini harcama 4 $,
            sınır 12 $.
          </p>
        ),
      },
    ],
    last: "Başlat",
    run: () => later("Araştırma başladı. Alttaki şeritte sürüyor."),
  },
  yeni: {
    title: "Yeni Beyin",
    brain: (v) =>
      (v.ad ?? "").trim() ? { name: v.ad as string, colour: colourOf(v.ad as string) } : null,
    steps: [
      {
        name: "Ad",
        need: "Önce Beynin adını yazın.",
        ready: (v) => (v.ad ?? "").trim() !== "",
        body: (v, set) => (
          <Field
            label="Beynin adı"
            example="Örnek Lojistik"
            value={v.ad ?? ""}
            onChange={(x) => set("ad", x)}
          />
        ),
      },
      {
        name: "Tür",
        need: "Önce bir tür seçin.",
        ready: (v) => !!v.tur,
        body: (v, set) => (
          <div className="grid w-[240px] border border-grey-2 py-1">
            {["Şirket", "Sektör", "Konu"].map((t) => (
              <PickRow key={t} current={v.tur === t} onPick={() => set("tur", t)}>
                {t}
              </PickRow>
            ))}
          </div>
        ),
      },
      {
        name: "Bu mu?",
        body: (v) => (
          <p className="text-grey-6">
            {v.ad || "Örnek Lojistik"} ({v.tur || "Şirket"}) kurulacak.
          </p>
        ),
      },
    ],
    last: "Beyni kur",
    run: (v) => later(`${v.ad} kuruldu.`),
  },
};

/** What a flow holds when the bench starts it past its first step. */
export const FILLED: Record<FlowId, Values> = {
  "ekle-brain": { files: "40" },
  "ekle-house": { brain: "b1", files: "40" },
  arastir: { konu: "Örnek Lojistik'in depoları", brain: "b1" },
  yeni: { ad: "Örnek Lojistik", tur: "Şirket" },
};
