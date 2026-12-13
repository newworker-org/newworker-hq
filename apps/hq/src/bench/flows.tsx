// The flow window on the bench (designs/work-area.md parts 4 and 5): Ekle and a team's job, each in
// every state: each step, running, waiting, stuck, failed, result, folded into its tile, and live over
// the page. Sample data only; "Başlat" sends nothing.

import { FilePlus2, Search } from "lucide-react";
import { useEffect, useState } from "react";
import SAMPLE from "../../../../config/sample-company.json";
import { Button } from "../ui/parts/Button.js";
import {
  Flow,
  FlowFigures,
  FlowPanel,
  type FlowProps,
  type FlowState,
  FlowTile,
  type PlanNode,
  stuckLine,
  waitLine,
} from "../ui/parts/Flow.js";
import type { Colour } from "../ui/parts/Swatch.js";

export type FlowId = "ekle" | "arastir";
export const FLOW_STATES = [
  "live",
  "step-1",
  "step-2",
  "running",
  "waiting",
  "stuck",
  "failed",
  "result",
  "folded",
] as const;

const LOJISTIK = { name: SAMPLE.short, colour: 2 as Colour };
const TOTAL = 40;

type Sample = { state: FlowState; at: number; picked: boolean; done: number; minutes: number };
type Act = {
  next: () => void;
  back: () => void;
  pick: () => void;
  start: () => void;
  retry: () => void;
};

/** Ekle: Dosyalar → Kontrol → Okuma → Sonuç. */
function ekle(s: Sample, act: Act): Omit<FlowProps, "onClose" | "onFold" | "contained"> {
  const per = [TOTAL, TOTAL, Math.min(TOTAL, s.done + 9), s.done];
  const active = s.state === "stuck" ? 2 : per.findIndex((n) => n < TOTAL);
  const going = s.state === "running" || s.state === "waiting" || s.state === "stuck";
  const plan: PlanNode[] = [
    ["Geldi", "olduğu gibi saklanır"],
    ["Okundu", "metin ve tablolar okunur"],
    ["Ayrıldı", "bilgilere ayrılır, her biri kaynağıyla"],
    ["Anlaşıldı", "Beyindekiyle karşılaştırılır"],
  ].map(([name, line], i) => ({
    name: name as string,
    line: line as string,
    value: going || s.state === "result" ? `${per[i]}` : undefined,
    on: s.state === "running" && i === active,
    stuck: s.state === "stuck" && i === active,
    past: (going || s.state === "result") && (per[i] ?? 0) >= TOTAL,
    gate: i === 3 ? "emin olunmayan size sorulur" : undefined,
  }));
  plan.push({ name: SAMPLE.brain, line: "kaynağı olmayan bilgi girmez", end: true });
  const steps = [
    { name: "Dosyalar", chose: s.picked ? `${TOTAL} dosya` : undefined },
    { name: "Kontrol", chose: "38 okunacak" },
    { name: "Okuma", chose: s.state === "result" ? "bitti" : `${s.done}/${TOTAL}` },
    { name: "Sonuç" },
  ];
  const base = { title: "Ekle", glyph: FilePlus2, target: LOJISTIK, steps, plan };
  if (s.state === "step" && s.at === 0)
    return {
      ...base,
      at: 0,
      state: "step",
      question: "Hangi dosyalar eklenecek?",
      sub: "Dosya ya da klasör bırakın. Siz Başlat demeden hiçbir şey gönderilmez.",
      children: s.picked ? (
        <p className="border border-grey-3 p-4">
          <b className="font-medium">{TOTAL} dosya</b> · 3 klasör · 212 MB · Örnek Depo Sözleşmeleri
        </p>
      ) : (
        <Button icon="plus" label="Örnek dosya seç" onPress={act.pick} />
      ),
      sum: s.picked ? [`${TOTAL} dosya seçildi`] : ["Henüz dosya yok"],
      actions: <Button kind="main" label="İleri" icon="go" onPress={act.next} />,
    };
  if (s.state === "step")
    return {
      ...base,
      at: 1,
      state: "step",
      question: "Göndermeden önce",
      sub: `${TOTAL} dosyaya bakıldı. Başlat dediğinizde şunlar olur.`,
      children: (
        <FlowFigures
          items={[
            { n: "38", label: "okunacak" },
            { n: "1", label: "zaten Beyinde, atlanır" },
            { n: "1", label: "okunamıyor: Örnek Tarama.tif", tone: "risk" },
            { n: "6 dk", label: "tahmini süre" },
          ]}
        />
      ),
      sum: ["38 dosya", "yaklaşık 6 dk", "en çok 0,80 $"],
      actions: (
        <>
          <Button label="Geri" icon="back" onPress={act.back} />
          <Button kind="main" label="Başlat" onPress={act.start} />
        </>
      ),
    };
  if (s.state === "failed")
    return {
      ...base,
      at: 1,
      state: "failed",
      question: "Gönderilemedi",
      sub: "Dosyalar sizde duruyor. Hiçbir şey harcanmadı.",
      now: { tone: "failed", line: "Sunucu yanıt vermedi · 3 kez denendi" },
      sum: ["Başlamadı", "0 $"],
      actions: <Button kind="main" label="Tekrar dene" onPress={act.retry} />,
    };
  if (s.state === "result")
    return {
      ...base,
      at: 3,
      state: "result",
      question: "Bu yükleme Beyne ne kattı",
      sub: `${TOTAL} dosya okundu. ${SAMPLE.brain} artık bunları biliyor.`,
      children: (
        <>
          <FlowFigures
            items={[
              { n: "212", label: "bilgi eklendi" },
              { n: "9", label: "bilgi değişti" },
              { n: "4", label: "sizi bekliyor", tone: "needs" },
              { n: "1", label: "okunamadı", tone: "risk" },
            ]}
          />
          <p className="border-l-2 border-risk pl-3 text-grey-6">
            Örnek Tarama.tif okunamadı: taranmış resim, içinde yazı yok. Dosya saklandı.
          </p>
        </>
      ),
      sum: ["212 bilgi", `${TOTAL} dosya`, "0,61 $"],
      actions: (
        <>
          <Button label="Haritada gör" onPress={() => undefined} />
          <Button kind="main" label="Bekleyenleri aç" onPress={() => undefined} />
        </>
      ),
    };
  const stuck = s.state === "stuck";
  return {
    ...base,
    at: 2,
    state: s.state,
    question: stuck ? "Okuma takıldı" : "Okunuyor",
    sub: stuck
      ? `${TOTAL} dosya Ayrıldı adımında ${s.minutes} dakikadır bekliyor. Dosyalar güvende.`
      : `${TOTAL} dosya dört adımdan geçiyor. Bu pencereyi kapatabilirsiniz.`,
    now: stuck
      ? { tone: "stuck", line: `${stuckLine(s.minutes)} · Ayırıcı iş almıyor` }
      : s.state === "waiting"
        ? { tone: "wait", line: waitLine("Okuyucu sırada", s.minutes) }
        : { tone: "live", line: `Ayırıcı çalışıyor · ${s.done}/${TOTAL} dosya anlaşıldı` },
    sum: stuck
      ? [stuckLine(s.minutes)]
      : [`%${Math.round((s.done / TOTAL) * 100)}`, `${s.done}/${TOTAL} dosya anlaşıldı`],
    actions: (fold) =>
      stuck ? (
        <>
          {fold && <Button label="Sola al" icon="shrink" onPress={fold} />}
          <Button kind="main" label="Tekrar dene" onPress={act.retry} />
        </>
      ) : (
        fold && <Button kind="main" label="Sola al" icon="shrink" onPress={fold} />
      ),
  };
}

/** A team's job (Araştırma ekibi): İstek → Kontrol → Çalışıyor → Rapor. */
function arastir(s: Sample, act: Act): Omit<FlowProps, "onClose" | "onFold" | "contained"> {
  const at = s.state === "step" ? s.at : s.state === "result" ? 3 : s.state === "failed" ? 1 : 2;
  const work = Math.min(3, Math.floor(s.done / 10));
  const plan: PlanNode[] = [
    { name: "İstek", line: "sizden gelir", past: at > 0 },
    ...["Ara", "Oku", "Yaz", "Denetle"].map((name, i) => ({
      name,
      line: [
        "açık kaynaklar taranır",
        "sayfalar okunur",
        "her bilgi alıntısıyla yazılır",
        "alıntısı tutmayan silinir",
      ][i] as string,
      on: s.state === "running" && i === work,
      past: s.state === "result" || (at === 2 && i < work),
      gate: i === 3 ? "siz onaylamadan dışarı çıkmaz" : undefined,
    })),
    { name: "Taslak rapor", line: "onayınızla yayına girer", end: true },
  ];
  const base = {
    title: "Araştırma",
    glyph: Search,
    team: "Araştırma ekibi",
    target: LOJISTIK,
    steps: [
      { name: "İstek", chose: `${SAMPLE.short}'in depoları` },
      { name: "Kontrol", chose: "Standart · en çok 12 $" },
      { name: "Araştırma", chose: s.state === "result" ? "bitti" : undefined },
      { name: "Rapor" },
    ],
    plan,
  };
  if (s.state === "step" && s.at === 0)
    return {
      ...base,
      at: 0,
      state: "step",
      question: "Ne araştırılsın?",
      sub: "Siz Başlat demeden hiçbir şey çalışmaz.",
      children: (
        <p className="border border-grey-3 p-4">{SAMPLE.short}'in depoları ve kapasitesi</p>
      ),
      sum: ["Henüz para harcanmadı"],
      actions: <Button kind="main" label="İleri" icon="go" onPress={act.next} />,
    };
  if (s.state === "step")
    return {
      ...base,
      at: 1,
      state: "step",
      question: "Başlamadan önce",
      sub: "Araştırma ekibi bu işi dört adımda yapar.",
      children: (
        <FlowFigures
          items={[
            { n: "14", label: "soru" },
            { n: "3", label: "tur" },
            { n: "12 $", label: "en çok" },
            { n: "10 dk", label: "hedef" },
          ]}
        />
      ),
      sum: ["14 soru", "3 tur", "en çok 12 $"],
      actions: (
        <>
          <Button label="Geri" icon="back" onPress={act.back} />
          <Button kind="main" label="Başlat" onPress={act.start} />
        </>
      ),
    };
  if (s.state === "failed")
    return {
      ...base,
      at: 1,
      state: "failed",
      question: "Başlatılamadı",
      sub: "Arama servisi yanıt vermedi. Hiçbir şey harcanmadı, seçtikleriniz duruyor.",
      now: { tone: "failed", line: "Ara adımı başlamadı · 3 kez denendi" },
      sum: ["Başlatılamadı", "0 $"],
      actions: <Button kind="main" label="Tekrar dene" onPress={act.retry} />,
    };
  if (s.state === "result")
    return {
      ...base,
      at: 3,
      state: "result",
      question: "R-12 hazır",
      sub: `${SAMPLE.short} için ilk rapor çıktı. Onaylayana kadar taslaktır.`,
      children: (
        <FlowFigures
          items={[
            { n: "11", label: "/ 14 soru yanıtlandı" },
            { n: "96", label: "bilgi, hepsi kaynaklı" },
            { n: "3", label: "açıkta" },
            { n: "9,40 $", label: "harcandı" },
          ]}
        />
      ),
      sum: ["R-12", "İlk araştırma raporu"],
      actions: <Button kind="main" label="Raporu aç" onPress={() => undefined} />,
    };
  const stuck = s.state === "stuck";
  return {
    ...base,
    at: 2,
    state: s.state,
    question: stuck ? "Araştırma takıldı" : "Araştırılıyor",
    sub: stuck
      ? `Yaz adımı ${s.minutes} dakikadır ilerlemiyor. Okunan sayfalar güvende.`
      : "Yanıt bulundukça Haritadaki boş noktalar dolar. Bu pencereyi kapatabilirsiniz.",
    now: stuck
      ? { tone: "stuck", line: `${stuckLine(s.minutes)} · Yazıcı yanıt vermiyor` }
      : s.state === "waiting"
        ? { tone: "wait", line: waitLine("Arama sırası bekleniyor", s.minutes) }
        : { tone: "live", line: `Sayfalar okunuyor · ${s.done} sayfa` },
    sum: stuck
      ? [stuckLine(s.minutes)]
      : [`%${Math.round((s.done / TOTAL) * 100)}`, "3,10 $ harcandı"],
    actions: (fold) =>
      stuck ? (
        <>
          {fold && <Button label="Sola al" icon="shrink" onPress={fold} />}
          <Button kind="main" label="Tekrar dene" onPress={act.retry} />
        </>
      ) : (
        fold && <Button kind="main" label="Sola al" icon="shrink" onPress={fold} />
      ),
  };
}

const FLOW = { ekle, arastir };

/** Where a bench state starts. */
function startOf(state: string): Sample & { open: boolean; folded: boolean } {
  const s = {
    state: "step" as FlowState,
    at: 0,
    picked: false,
    done: 23,
    minutes: 2,
    open: true,
    folded: false,
  };
  if (state === "step-1") return s;
  if (state === "step-2") return { ...s, at: 1, picked: true };
  if (state === "folded")
    return { ...s, state: "running", picked: true, folded: true, open: false };
  if (state === "stuck") return { ...s, state: "stuck", picked: true, minutes: 14 };
  if (state === "result") return { ...s, state: "result", picked: true, done: TOTAL };
  return { ...s, state: state as FlowState, picked: true };
}

/** One flow at one state: in its box, or ("live") over the page, moving as a job would. */
export function FlowSample({ flow, state }: { flow: FlowId; state: string }) {
  const live = state === "live";
  const first = startOf(live ? "step-1" : state);
  const [s, setS] = useState<Sample>(first);
  const [open, setOpen] = useState(live ? false : first.open);
  const [folded, setFolded] = useState(first.folded);
  // A live job moves: a file every 400 ms, then the result.
  useEffect(() => {
    if (!live || s.state !== "running") return;
    const tick = setTimeout(
      () =>
        setS((was) =>
          was.done + 1 >= TOTAL
            ? { ...was, state: "result", done: TOTAL }
            : { ...was, done: was.done + 1 },
        ),
      400,
    );
    return () => clearTimeout(tick);
  }, [live, s]);
  const fold = () => {
    setOpen(false);
    setFolded(true);
  };
  const act: Act = {
    next: () => setS({ ...s, at: s.at + 1, picked: true }),
    back: () => setS({ ...s, at: s.at - 1 }),
    pick: () => setS({ ...s, picked: true }),
    start: () => setS({ ...s, state: "running", done: live ? 0 : s.done }),
    retry: () => setS({ ...s, state: "running", minutes: 0 }),
  };
  const props = FLOW[flow](s, act);
  const tile = (
    <FlowTile
      glyph={props.glyph ?? FilePlus2}
      colour={LOJISTIK.colour}
      count={s.state === "result" ? "bitti" : `${s.done}/${TOTAL}`}
      part={s.done / TOTAL}
      state={
        s.state === "result"
          ? "result"
          : s.state === "stuck"
            ? "stuck"
            : s.state === "waiting"
              ? "waiting"
              : "running"
      }
      minutes={s.minutes}
      label={`${props.title} · ${LOJISTIK.name}: aç`}
      job={`bench-${flow}`}
      onOpen={() => {
        setFolded(false);
        setOpen(true);
      }}
    />
  );
  if (live)
    return (
      <div className="flex items-center gap-3">
        {s.state !== "step" && tile}
        {!open && (s.state === "step" || s.state === "result" || s.state === "failed") && (
          <Button
            kind="main"
            label={`${props.title} aç`}
            onPress={() => {
              setS(startOf("step-1"));
              setOpen(true);
            }}
          />
        )}
        <Flow
          {...props}
          job={`bench-${flow}`}
          open={open}
          onClose={() => setOpen(false)}
          onFold={fold}
        />
      </div>
    );
  if (folded || !open) return folded ? tile : <p className="text-grey-5">Kapandı.</p>;
  return <FlowPanel {...props} contained onClose={() => setOpen(false)} onFold={fold} />;
}
