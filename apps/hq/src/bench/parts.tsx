// Every part of design/README.md 11.4, in every state of 11.3, as the table in part 5 of the
// frame spec lists them. One entry a part: its kinds (the rows), its states (the columns), which
// states a person can press, and how one cell is drawn.

import { type ReactNode, useState } from "react";
import { Button, type ButtonKind, type Size } from "../ui/parts/Button.js";
import { BrainCard, cardGrid, ReportCard, WaitingCard } from "../ui/parts/Card.js";
import { Chip, Count } from "../ui/parts/Chip.js";
import { CommandBar, CommandPanel } from "../ui/parts/CommandBar.js";
import { Dialog, DialogBody, Scrim } from "../ui/parts/Dialog.js";
import { Field, type FieldKind } from "../ui/parts/Field.js";
import { FloatPanel } from "../ui/parts/FloatPanel.js";
import { Menu, type MenuItem, MenuRows } from "../ui/parts/Menu.js";
import { PageEmpty, PageError, PageLoading } from "../ui/parts/PageState.js";
import { Picker, PickerList } from "../ui/parts/Picker.js";
import { ProcessLine, type Step } from "../ui/parts/ProcessLine.js";
import { ListEmpty, ListHead, Row, RowsLoading } from "../ui/parts/Row.js";
import { Sheet } from "../ui/parts/Sheet.js";
import { StepFlow, StepFlowPanel } from "../ui/parts/StepFlow.js";
import { Switch } from "../ui/parts/Switch.js";
import type { State } from "../ui/parts/state.js";
import { Tabs } from "../ui/parts/Tabs.js";
import { ToastLayer, ToastLine, toasts } from "../ui/parts/Toast.js";
import { type Win, WindowFrame, WindowLayer, windows } from "../ui/parts/Window.js";
import { FILLED, FLOWS, type FlowId } from "./flows.js";
import {
  BarSample,
  BrainLine,
  DropSample,
  type Place,
  StripSample,
  type StripState,
} from "./frame.js";
import {
  COMMANDS,
  type DataSize,
  RECENT,
  type Seat,
  sampleBrains,
  TABS_BRAIN,
  TABS_HOUSE,
  TABS_PAGE,
} from "./samples.js";

export type Ctx = { size: DataSize; seat: Seat; wide: boolean };
export type PartDef = {
  id: string;
  name: string;
  kinds: [string, string][];
  states: string[];
  /** The cells a person can press on the bench (the browser test presses these). */
  press?: (kind: string, state: string) => boolean;
  /** Which control of a pressable cell the browser test presses (a CSS selector); default the first. */
  pressAt?: string;
  draw: (kind: string, state: string, ctx: Ctx) => ReactNode;
};

const asState = (state: string): State | undefined =>
  ["hover", "pressed", "focus", "loading", "loading-long", "error", "done", "selected"].includes(
    state,
  )
    ? (state as State)
    : undefined;

/** A button that answers like the real thing: loading at once, then "Kaydedildi" for 2 s. */
function SampleButton({
  kind,
  size,
  force,
  dangerous,
}: {
  kind: ButtonKind;
  size: Size;
  force?: State;
  dangerous?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState<string | undefined>();
  const [asking, setAsking] = useState(false);
  const label =
    kind === "main"
      ? "Kaydet"
      : kind === "danger"
        ? "Beyni sil"
        : kind === "icon"
          ? "Kapat"
          : "Vazgeç";
  return (
    <>
      <Button
        kind={kind}
        size={size}
        label={label}
        icon={kind === "icon" ? "close" : undefined}
        keys={kind === "icon" ? "Esc" : undefined}
        force={force}
        loading={loading}
        done={done}
        reserve={kind === "icon" ? undefined : "Kaydedildi"}
        onPress={() => {
          if (dangerous) return setAsking(true);
          setLoading(true);
          setTimeout(() => {
            setLoading(false);
            setDone("Kaydedildi");
            setTimeout(() => setDone(undefined), 2000);
          }, 600);
        }}
      />
      {dangerous && (
        <Dialog
          open={asking}
          onOpenChange={setAsking}
          title="Örnek Lojistik silinsin mi?"
          lines={["Beynin bütün bilgileri, raporları ve dosyaları silinir. Bu geri alınamaz."]}
          typeName="Örnek Lojistik"
          act="Beyni sil"
          danger
          onAct={() => setAsking(false)}
        />
      )}
    </>
  );
}

const MENU: Record<string, MenuItem[]> = {
  account: [{ label: "Hesabım", current: true }, { label: "Kısayollar" }, { label: "Çıkış" }],
  dots: [{ label: "Kopyala" }, { label: "Yeniden adlandır", current: true }, { label: "Sil" }],
  daha: [{ label: "Bakım" }, { label: "Ayarlar", current: true }, { label: "Kurallar" }],
};

function TabsSample({
  items,
  state,
  fit,
}: {
  items: typeof TABS_BRAIN;
  state: string;
  fit?: number;
}) {
  const [value, setValue] = useState(items[0]?.href ?? "");
  return (
    <Tabs
      items={state === "counts" ? items : items.map(({ count: _, ...rest }) => rest)}
      value={state === "selected" ? (items[1]?.href ?? value) : value}
      onChange={setValue}
      fit={state === "overflow" ? 3 : fit}
      force={
        asState(state) && state !== "selected"
          ? { index: 1, state: asState(state) as State }
          : undefined
      }
    />
  );
}

const BRAIN = (name: string, phase: string, colour: 1 | 2 | 3 | 4 | 5 | 6) => ({
  name,
  phase,
  colour,
  drafts: 3,
  numbers: [
    { label: "Bilgi", value: 4327 },
    { label: "Boşluk", value: 18 },
    { label: "Dosya", value: 212 },
  ],
});
const BRAIN_KINDS: Record<string, ReturnType<typeof BRAIN>> = {
  ours: BRAIN("Örnek HQ", "İyi", 4),
  customer: BRAIN("Örnek Lojistik", "P3", 2),
  public: BRAIN("Örnek Açık Veri", "P1", 5),
  draft: BRAIN("Örnek Taslak", "Taslak", 3),
};

function BrainCardSample({ kind, state }: { kind: string; state: string }) {
  const [selected, setSelected] = useState(state === "selected");
  const brain = BRAIN_KINDS[kind] ?? BRAIN_KINDS.ours;
  if (state === "point") {
    return (
      <div className={cardGrid}>
        <BrainCard brain={BRAIN_KINDS.customer as never} />
        <BrainCard brain={brain as never} force="point" />
        <BrainCard brain={BRAIN_KINDS.public as never} />
      </div>
    );
  }
  return (
    <BrainCard
      brain={brain as never}
      force={asState(state) === "selected" ? undefined : asState(state)}
      selected={selected}
      onOpen={() => setSelected(!selected)}
    />
  );
}

const REPORTS: Record<string, [string, 1 | 2 | 3 | 4]> = {
  ilk: ["İlk araştırma raporu: Örnek Lojistik", 1],
  donem: ["Dönem raporu: Örnek Lojistik depoları", 2],
  karsilastirma: ["Örnek Sigorta ile karşılaştırma", 3],
  ozet: ["Kısa özet: Örnek Lojistik satış", 4],
};

function ReportSample({ kind, state }: { kind: string; state: string }) {
  const [selected, setSelected] = useState(false);
  const [title, k] = REPORTS[kind] ?? (REPORTS.ilk as [string, 1]);
  return (
    <ReportCard
      id="R-0001"
      date="10 Ara"
      title={title}
      kind={k}
      fresh={state === "new"}
      force={asState(state)}
      selected={selected}
      onOpen={() => setSelected(!selected)}
    />
  );
}

const LOG = [
  "Örnek Ajan",
  "okudu",
  "Örnek Depo Sözleşmesi.pdf",
  "Örnek Lojistik",
  "14:32",
  "38 bilgi",
];
const JOB_STEPS: Step[] = [
  { name: "Ara", state: "done", note: "14" },
  { name: "Oku", state: "done", note: "9" },
  { name: "Yaz", state: "done", note: "1" },
  { name: "Denetle", state: "done", note: "tamam" },
];

function steps(kind: string, state: Step["state"]): Step[] {
  const names =
    kind === "upload"
      ? ["Geldi", "Okundu", "Ayrıldı", "Anlaşıldı"]
      : kind === "research"
        ? ["Ara", "Oku", "Yaz", "Denetle"]
        : ["Hazırlık", "Çalışma", "Bitiş"];
  const at = 1;
  const note: Record<Step["state"], string> = {
    waiting: "",
    running: "Örnek Depo Sözleşmesi okunuyor",
    done: "38",
    failed: "Dosya açılamadı. Yeniden yükleyin.",
    long: "Okuyucu sırada · 4 dk",
  };
  return names.map((name, i) =>
    i < at
      ? { name, state: "done", note: "12" }
      : i === at
        ? { name, state, note: note[state] || undefined }
        : { name, state: "waiting" },
  );
}

function WindowStage() {
  const [n, setN] = useState(0);
  const sample = (kind: Win["kind"]): Win => {
    setN(n + 1);
    return {
      id: `w${n}`,
      kind,
      title:
        kind === "chat"
          ? "Sor"
          : kind === "job"
            ? "Örnek Araştırma ekibi"
            : "R-0001 · İlk araştırma raporu",
      brain: { name: "Örnek Lojistik", colour: 2 },
      body: <p className="text-grey-6">Örnek içerik.</p>,
    };
  };
  return (
    <div className="grid gap-3">
      <div className="flex gap-2">
        <Button label="Sohbet aç" onPress={() => windows.open(sample("chat"))} />
        <Button label="İş aç" onPress={() => windows.open(sample("job"))} />
        <Button label="Rapor aç" onPress={() => windows.open(sample("report"))} />
        <Button label="Hepsini kapat" onPress={() => windows.reset()} />
      </div>
      <div className="relative h-[640px] w-[1300px] border border-grey-2">
        <p className="p-3 text-grey-5">Arkadaki sayfa: kararmaz, kullanılır.</p>
        <WindowLayer contained />
        <ToastLayer contained />
      </div>
    </div>
  );
}

const WIN = (kind: Win["kind"], extra: Partial<Win> = {}): Win => ({
  id: kind,
  kind,
  title:
    kind === "chat"
      ? "Sor"
      : kind === "job"
        ? "Örnek Araştırma ekibi"
        : "R-0001 · İlk araştırma raporu",
  brain: { name: "Örnek Lojistik", colour: 2 },
  body: <p className="text-grey-6">Örnek içerik.</p>,
  ...extra,
});

/** A sample page behind the scrim, so the dimming shows. */
const BEHIND = (
  <div className="grid gap-2 text-grey-6">
    <p className="text-head text-paper">Örnek Lojistik · Ayarlar</p>
    <p>Beynin adı, rengi ve erişimi burada değişir.</p>
    <p>Örnek Lojistik'in 212 dosyası ve 4.327 bilgisi var.</p>
    <p>Tehlikeli işler sayfanın en altındadır.</p>
  </div>
);

const DIALOGS: Record<
  string,
  { title: string; lines: string[]; typeName?: string; act: string; danger: boolean; error: string }
> = {
  danger: {
    title: "Örnek Lojistik silinsin mi?",
    lines: ["Beynin bütün bilgileri, raporları ve dosyaları silinir. Bu geri alınamaz."],
    typeName: "Örnek Lojistik",
    act: "Beyni sil",
    danger: true,
    error: "Silinemedi. Bağlantınızı denetleyip yeniden deneyin.",
  },
  spend: {
    title: "Bu iş sınırı aşıyor",
    lines: ["Tahmini harcama 18 $; bu Beynin aylık sınırı 12 $. Onaylarsanız iş başlar."],
    act: "Yine de başlat",
    danger: false,
    error: "İş başlatılamadı. Sınırı Ayarlar'dan değiştirip yeniden deneyin.",
  },
  leave: {
    title: "Yazdıklarınız kaybolacak",
    lines: ["Bu sayfada kaydedilmemiş yazı var. Çıkarsanız silinir."],
    act: "Çık",
    danger: true,
    error: "Çıkılamadı. Sayfayı yenileyin.",
  },
};

function ToastStage() {
  return (
    <div className="grid gap-3">
      <div className="flex gap-2">
        <Button
          label="Haber göster"
          onPress={() =>
            toasts.show({
              line: "Örnek Lojistik raporu hazır",
              action: { label: "Aç", run: () => {} },
            })
          }
        />
        <Button
          label="Geri al göster"
          onPress={() =>
            toasts.show({ line: "Örnek kart silindi", action: { label: "Geri al", run: () => {} } })
          }
        />
      </div>
      <div className="relative h-[120px] w-[480px] border border-grey-2">
        <ToastLayer contained />
      </div>
    </div>
  );
}

const box = (children: ReactNode, size = "h-[360px] w-[400px]") => (
  <div className={`relative overflow-hidden border border-grey-2 ${size}`}>{children}</div>
);

export const PARTS: PartDef[] = [
  {
    id: "button",
    name: "Düğme",
    kinds: [
      ["main.M", "Ana · M"],
      ["main.S", "Ana · S"],
      ["quiet.M", "Sessiz · M"],
      ["quiet.S", "Sessiz · S"],
      ["icon.M", "Simge · M"],
      ["icon.S", "Simge · S"],
      ["danger.M", "Tehlikeli · M"],
    ],
    states: ["rest", "hover", "pressed", "focus", "loading", "loading-long", "error", "done"],
    press: (_kind, state) => state === "rest",
    draw: (kind, state) => {
      const [k, s] = kind.split(".") as [ButtonKind, Size];
      return <SampleButton kind={k} size={s} force={asState(state)} dangerous={k === "danger"} />;
    },
  },
  {
    id: "field",
    name: "Alan",
    kinds: [
      ["one", "Tek satır"],
      ["many", "Çok satır"],
      ["picker", "Seçicili"],
      ["sor", "Sor alanı"],
    ],
    states: [
      "rest",
      "hover",
      "focus",
      "typing",
      "empty",
      "error",
      "done",
      "loading",
      "loading-long",
    ],
    draw: (kind, state) => (
      <div className="w-[320px]">
        <Field
          kind={kind as FieldKind}
          label={kind === "sor" ? "Sor" : "Beynin adı"}
          example={kind === "sor" ? "Örnek Lojistik'in depoları nerede?" : "Örnek Lojistik"}
          value={
            state === "typing" || state === "error" || state === "done"
              ? "Örnek Lojistik"
              : undefined
          }
          onChange={() => {}}
          saved={state === "done"}
          force={state === "typing" ? "typing" : asState(state)}
        />
      </div>
    ),
  },
  {
    id: "menu",
    name: "Menü",
    kinds: [
      ["account", "Hesap menüsü"],
      ["dots", "…"],
      ["daha", "Daha ⌄"],
    ],
    states: ["closed", "open", "hovered", "keys", "current", "empty"],
    press: (_kind, state) => state === "closed",
    draw: (kind, state) => {
      const items = MENU[kind] ?? [];
      if (state === "closed")
        return (
          <Menu
            label={kind === "account" ? "Örnek Kişi" : kind === "dots" ? "Daha fazla" : "Daha"}
            dots={kind === "dots"}
            items={items}
          />
        );
      const plain = items.map((i) => ({ ...i, current: state === "current" ? i.current : false }));
      return (
        <MenuRows
          items={plain}
          lit={state === "hovered" ? 0 : undefined}
          keys={state === "keys" ? 1 : undefined}
          search={state === "empty" ? "zzz" : undefined}
          empty={state === "empty"}
        />
      );
    },
  },
  {
    id: "picker",
    name: "Seçici",
    kinds: [
      ["3", "3 Beyin"],
      ["30", "30 Beyin"],
      ["300", "300 Beyin"],
      ["data", "Veri anahtarı kadar"],
      ["depth", "Derinlik seçici"],
    ],
    states: ["closed", "open", "hovered", "typing", "current", "empty", "customer"],
    press: (_kind, state) => state === "closed",
    draw: (kind, state, ctx) => {
      if (kind === "depth") {
        if (state === "closed")
          return (
            <div className="w-[320px]">
              <Field kind="picker" label="Soru" example="Örnek soru" />
            </div>
          );
        return (
          <MenuRows
            items={[{ label: "Normal", current: state === "current" }, { label: "Derin" }]}
            lit={state === "hovered" || state === "typing" ? 1 : undefined}
            empty={state === "empty"}
          />
        );
      }
      const n = kind === "data" ? ctx.size : Number(kind);
      const brains = sampleBrains(n);
      const current = brains[Math.min(1, brains.length - 1)] as (typeof brains)[number];
      if (state === "closed" || state === "customer")
        return (
          <Picker
            brains={brains}
            recent={RECENT.filter((id) => Number(id.slice(1)) < n)}
            current={current}
            customer={state === "customer"}
          />
        );
      return (
        <PickerList
          brains={brains}
          recent={RECENT.filter((id) => Number(id.slice(1)) < n)}
          current={state === "current" ? current.id : undefined}
          query={state === "typing" ? "Lo" : state === "empty" ? "zzz" : ""}
          lit={state === "hovered" ? 2 : 0}
        />
      );
    },
  },
  {
    id: "command",
    name: "Komut çubuğu",
    kinds: [["bar", "Komut çubuğu"]],
    states: ["closed", "empty", "typing", "none", "recent"],
    press: (_kind, state) => state === "closed",
    draw: (_kind, state) => {
      if (state === "closed") return <CommandOpener />;
      return (
        <CommandPanel
          commands={COMMANDS}
          recent={state === "recent" ? ["Örnek Lojistik", "Raporlar"] : []}
          query={state === "typing" ? "Ör" : state === "none" ? "zzz" : ""}
        />
      );
    },
  },
  {
    id: "tabs",
    name: "Sekmeler",
    kinds: [
      ["house", "Ev"],
      ["brain", "Beyin"],
      ["customer", "Müşteri görünümü"],
      ["page", "Sayfa içi"],
    ],
    states: ["rest", "hover", "focus", "selected", "overflow", "counts"],
    press: (_kind, state) => state === "rest",
    draw: (kind, state) => (
      <TabsSample
        items={
          kind === "house"
            ? TABS_HOUSE
            : kind === "brain"
              ? TABS_BRAIN
              : kind === "customer"
                ? TABS_BRAIN.slice(0, 4)
                : TABS_PAGE
        }
        state={state}
      />
    ),
  },
  {
    id: "card.brain",
    name: "Kart · Beyin",
    kinds: [
      ["ours", "Bizim"],
      ["customer", "Müşteri P2-P5"],
      ["public", "Açık P0, P1"],
      ["draft", "Taslak"],
    ],
    states: ["rest", "hover", "point", "pressed", "focus", "loading", "error", "selected"],
    press: (_kind, state) => state === "rest",
    draw: (kind, state) => <BrainCardSample kind={kind} state={state} />,
  },
  {
    id: "card.report",
    name: "Kart · Rapor",
    kinds: [
      ["ilk", "İlk araştırma"],
      ["donem", "Dönem"],
      ["karsilastirma", "Karşılaştırma"],
      ["ozet", "Özet"],
    ],
    states: ["rest", "hover", "pressed", "focus", "loading", "new"],
    press: (_kind, state) => state === "rest",
    draw: (kind, state) => <ReportSample kind={kind} state={state} />,
  },
  {
    id: "card.waiting",
    name: "Kart · Bekleyen",
    kinds: [
      ["onay", "Onay"],
      ["soru", "Soru"],
      ["sinir", "Sınır"],
    ],
    states: ["rest", "hover", "focus", "loading", "done", "error"],
    draw: (kind, state) => (
      <WaitingCard
        reason={kind === "sinir" ? "sınır" : (kind as "onay" | "soru")}
        text={
          kind === "onay"
            ? "Örnek Lojistik için 12 yeni bilgi onay bekliyor."
            : kind === "soru"
              ? "Örnek Depo Sözleşmesi hangi yıla ait?"
              : "Örnek Araştırma ekibi aylık sınıra geldi."
        }
        answers={kind === "soru" ? ["2025", "2026"] : ["Onayla", "Reddet"]}
        force={asState(state)}
      />
    ),
  },
  {
    id: "row",
    name: "Satır ve liste başı",
    kinds: [
      ["log", "Kayıt satırı"],
      ["job", "İş satırı, adımlarıyla"],
      ["head", "Liste başı"],
    ],
    states: ["rest", "hover", "pressed", "focus", "open", "selected", "loading", "empty", "error"],
    press: (_kind, state) => state === "rest",
    draw: (kind, state, ctx) => {
      if (kind === "head") {
        if (state !== "rest") return null;
        return (
          <div className="w-[720px]">
            <ListHead
              chips={["Örnek Lojistik", "Bu hafta"]}
              from={1}
              to={Math.min(50, ctx.size)}
              total={ctx.size === 10 ? 10 : ctx.size === 1000 ? 1284 : 100000}
            />
          </div>
        );
      }
      if (state === "loading")
        return (
          <div className="w-[560px]">
            <RowsLoading />
          </div>
        );
      if (state === "empty")
        return <ListEmpty line="Henüz iş yok." action={<Button size="S" label="İş başlat" />} />;
      if (state === "error")
        return (
          <div className="flex h-8 w-[560px] items-center gap-4 text-grey-6">
            Liste okunamadı. <Button size="S" label="Tekrar dene" />
          </div>
        );
      return (
        <div className="w-[560px]">
          <Row
            cells={
              kind === "job"
                ? ["Örnek Araştırma ekibi", "Örnek Lojistik raporu", "14:32", "4 adım"]
                : LOG
            }
            detail={
              kind === "job" ? (
                <ProcessLine label="Adımlar" steps={JOB_STEPS} />
              ) : (
                <p className="text-grey-6">Örnek Depo Sözleşmesi.pdf · 38 bilgi çıkarıldı.</p>
              )
            }
            force={state === "open" ? "open" : asState(state)}
          />
        </div>
      );
    },
  },
  {
    id: "sheet",
    name: "Yaprak",
    kinds: [
      ["thing", "Şey"],
      ["fact", "Bilgi"],
      ["source", "Kaynak"],
    ],
    states: ["opening", "open", "replaced", "loading", "error", "marked"],
    press: (_kind, state) => state === "open",
    draw: (kind, state) =>
      box(
        <Closable>
          {(close) => (
            <Sheet
              contained
              kind={kind === "thing" ? "Şey" : kind === "fact" ? "Bilgi" : "Kaynak"}
              title={state === "replaced" ? "Örnek İzmir Deposu" : "Örnek Ankara Deposu"}
              loading={state === "loading"}
              error={state === "error" ? "Okunamadı. Kapatıp yeniden açın." : undefined}
              onBack={state === "replaced" ? () => {} : undefined}
              onClose={close}
            >
              <p className="leading-relaxed text-grey-6">
                Örnek Lojistik'in Ankara deposu 2019'da açıldı.{" "}
                <span
                  className={
                    state === "marked" ? "text-paper underline decoration-1 underline-offset-4" : ""
                  }
                >
                  Depo 12.000 metrekaredir.
                </span>
              </p>
            </Sheet>
          )}
        </Closable>,
        "h-[300px] w-[440px]",
      ),
  },
  {
    id: "panel",
    name: "Yüzen panel",
    kinds: [["groups", "Gruplar"]],
    states: ["open", "closed", "long"],
    draw: (_kind, state) =>
      box(
        <FloatPanel id="bench-groups" title="Gruplar" contained open={state !== "closed"}>
          {Array.from({ length: state === "long" ? 40 : 5 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed sample lines.
            <p key={i} className="flex h-6 items-center justify-between px-3 text-grey-6">
              Örnek grup {i + 1} <span className="num text-grey-5">{(i + 3) * 7} bilgi</span>
            </p>
          ))}
        </FloatPanel>,
        "h-[300px] w-[360px]",
      ),
  },
  {
    id: "window",
    name: "Pencere",
    kinds: [
      ["chat", "Sohbet"],
      ["job", "İş"],
      ["report", "Rapor"],
      ["stack", "Yığın"],
      ["live", "Canlı yığın (aç, kapat, dördüncüyü dene)"],
    ],
    states: ["one", "min", "pinned", "resizing", "fullpage", "three", "fourth"],
    press: (kind, state) => kind !== "stack" && kind !== "live" && state === "one",
    draw: (kind, state) => {
      if (kind === "live") return state === "one" ? <WindowStage /> : null;
      if (kind === "stack") {
        if (state !== "three" && state !== "fourth") return null;
        const list = state === "three" ? ["chat", "job", "chat"] : ["job", "chat", "chat"];
        return box(
          <>
            <p className="p-3 text-grey-5">Arkadaki sayfa: kararmaz, kullanılır.</p>
            {list.map((k, i) => (
              <WindowFrame
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed sample stack.
                key={i}
                at={2 - i}
                contained
                win={WIN(k as Win["kind"], {
                  id: `s${i}`,
                  title:
                    state === "fourth" && i === 2
                      ? "Örnek Satış ekibi"
                      : WIN(k as Win["kind"]).title,
                })}
              />
            ))}
            {state === "fourth" && (
              <div className="absolute bottom-3 left-3">
                <ToastLine
                  news={{ line: "Sor kapandı", action: { label: "Geri aç", run: () => {} } }}
                />
              </div>
            )}
          </>,
          "h-[640px] w-[1260px]",
        );
      }
      if (state === "three" || state === "fourth") return null;
      return box(
        <SampleWindow kind={kind as Win["kind"]} state={state} />,
        kind === "report" ? "h-[600px] w-[760px]" : "h-[600px] w-[430px]",
      );
    },
  },
  {
    id: "dialog",
    name: "Diyalog",
    kinds: [
      ["danger", "Tehlikeli, adı yazarak"],
      ["spend", "Sınırı aşan harcama"],
      ["leave", "Kaydedilmemiş yazı"],
    ],
    states: ["open", "typing", "wrong", "loading", "error"],
    press: (_kind, state) => state === "open",
    draw: (kind, state) => {
      const d = DIALOGS[kind] ?? (DIALOGS.danger as (typeof DIALOGS)["danger"]);
      if (state === "typing" && !d.typeName) return null;
      if (state === "wrong" && !d.typeName) return null;
      return (
        <Closable>
          {(close) => (
            <Scrim behind={BEHIND}>
              <DialogBody
                {...d}
                onCancel={close}
                typed={
                  state === "typing" ? "Örnek Lojistik" : state === "wrong" ? "Örnek Lojis" : ""
                }
                loading={state === "loading"}
                error={state === "error" ? d.error : undefined}
              />
            </Scrim>
          )}
        </Closable>
      );
    },
  },
  {
    id: "stepflow",
    name: "Adım akışı",
    kinds: [
      ["ekle-brain", "Ekle, Beyin içinde"],
      ["ekle-house", "Ekle, evde (önce Beyin)"],
      ["arastir", "Araştır"],
      ["yeni", "Yeni Beyin"],
    ],
    states: ["live", "step-1", "step-2", "step-3", "back", "esc", "loading", "error", "done"],
    press: (_kind, state) => state === "live" || state === "step-1",
    pressAt: "button[data-kind=main]",
    draw: (kind, state) =>
      state.startsWith("step-") &&
      Number(state.slice(5)) > FLOWS[kind as FlowId].steps.length ? null : (
        <FlowSample flow={kind as FlowId} state={state} />
      ),
  },
  {
    id: "chip",
    name: "Etiket ve sayı",
    kinds: [
      ["count", "Sayı"],
      ["yellow", "Sarı sayı (bekliyor)"],
      ["remove", "Süzgeç"],
    ],
    states: ["rest", "hover", "pressed", "focus", "removed"],
    press: (kind, state) => kind === "remove" && state === "rest",
    draw: (kind, state, ctx) => {
      if (kind === "count")
        return state === "rest" ? <Count n={ctx.size === 10 ? 12 : ctx.size} word="bilgi" /> : null;
      if (kind === "yellow") return state === "rest" ? <Count n={3} word="bekliyor" needs /> : null;
      return <FilterSample force={asState(state)} removed={state === "removed"} />;
    },
  },
  {
    id: "process",
    name: "İşlem çizgisi",
    kinds: [
      ["upload", "Yükleme"],
      ["research", "Araştırma"],
      ["job", "İş"],
    ],
    states: ["waiting", "running", "done", "failed", "long"],
    draw: (kind, state) => (
      <ProcessLine label="Adımlar" steps={steps(kind, state as Step["state"])} />
    ),
  },
  {
    id: "toast",
    name: "Bildirim",
    kinds: [
      ["news", "Haber"],
      ["undo", "Geri al"],
      ["live", "Canlı (5 sn, üstüne gelince durur)"],
    ],
    states: ["in", "held", "replaced", "out"],
    press: (kind, state) => kind !== "live" && state === "in",
    draw: (kind, state) => {
      if (kind === "live") return state === "in" ? <ToastStage /> : null;
      if (state === "out") return <p className="text-grey-5">5 sn sonra ya da × ile kapanır.</p>;
      const news =
        kind === "news"
          ? { line: "Örnek Lojistik raporu hazır", action: { label: "Aç", run: () => {} } }
          : { line: "Örnek kart silindi", action: { label: "Geri al", run: () => {} } };
      return (
        <Closable>
          {(close) => (
            <ToastLine
              news={state === "replaced" ? { ...news, line: "Örnek Sigorta raporu hazır" } : news}
              held={state === "held"}
              onClose={close}
            />
          )}
        </Closable>
      );
    },
  },
  {
    id: "page",
    name: "Bütün sayfa",
    kinds: [["any", "Her sayfa"]],
    states: ["loading", "loading-long", "empty", "error"],
    draw: (_kind, state) => (
      <div className="w-[720px]">
        {state.startsWith("loading") ? (
          <PageLoading long={state === "loading-long"} />
        ) : state === "empty" ? (
          <PageEmpty
            line="Bu Beyne henüz dosya eklenmedi."
            action={<Button kind="main" icon="plus" label="Ekle" />}
          />
        ) : (
          <PageError
            what="Sayfa okunamadı."
            todo="Bağlantınızı denetleyin, sonra yeniden deneyin."
          />
        )}
      </div>
    ),
  },
  {
    id: "switch",
    name: "Anahtar",
    kinds: [
      ["pause", "Duraklat"],
      ["level3", "Kişisel verileri tut"],
      ["upkeep", "Bakım açık"],
    ],
    states: ["off", "on", "asking", "hover", "focus", "loading", "error"],
    press: (_kind, state) => state === "off",
    draw: (kind, state) => (
      <div className="w-[320px]">
        <Switch
          label={
            kind === "pause"
              ? "Duraklat"
              : kind === "level3"
                ? "Kişisel verileri tut"
                : "Bakım açık"
          }
          holds={kind !== "upkeep"}
          on={state === "on"}
          asking={state === "asking"}
          force={asState(state)}
        />
      </div>
    ),
  },
  {
    id: "level3",
    name: "Seviye 3 anahtarı (4.9)",
    kinds: [["settings", "Ayarlar · Erişim, ve kilit işareti"]],
    states: ["off", "on"],
    draw: (_kind, state) => (
      <div className="grid gap-4">
        <BarSample place="onlar" seat="ours" scale="[zoom:0.72]" lock={state === "on"} />
        <section className="grid w-[720px] gap-3 border border-grey-2 p-6">
          <h3 className="text-head font-medium">Ayarlar · Erişim</h3>
          <Switch label="Kişisel verileri tut" holds on={state === "on"} />
          <p className="text-grey-5">
            Açıkken kişisel veriler bu Beyinden çıkmaz; adın yanında kilit görünür.
          </p>
        </section>
      </div>
    ),
  },
  {
    id: "frame.bar",
    name: "Çerçeve · üst çubuk",
    kinds: [
      ["house", "Ev"],
      ["ours", "Bizim Beyin"],
      ["public", "Açık Beyin"],
      ["biz", "Müşteri · Biz"],
      ["onlar", "Müşteri · Onlar"],
      ["person", "Müşterinin kişisi"],
      ["guest", "Misafir"],
    ],
    states: ["1536", "2570", "overflow"],
    draw: (kind, state, ctx) => (
      <BarSample
        place={kind as Place}
        seat={kind === "person" ? "customer" : kind === "guest" ? "guest" : ctx.seat}
        width={state === "2570" ? 2570 : 1536}
        // The bench box is narrower than the screen: the whole bar is drawn, made smaller to fit.
        scale={
          state === "2570"
            ? ctx.wide
              ? "[zoom:0.84]"
              : "[zoom:0.43]"
            : ctx.wide
              ? ""
              : "[zoom:0.72]"
        }
        overflow={state === "overflow"}
      />
    ),
  },
  {
    id: "frame.line",
    name: "Çerçeve · Beyin çizgisi",
    kinds: [
      ["public", "Açık Beyin"],
      ["customer", "Müşteri Beyni"],
    ],
    states: ["1", "2", "3", "4", "5", "6"],
    draw: (_kind, state) => (
      <div className="w-[200px] border border-grey-2">
        <div className="h-6" />
        <BrainLine colour={Number(state) as 1} />
      </div>
    ),
  },
  {
    id: "frame.strip",
    name: "Çerçeve · alt şerit",
    kinds: [
      ["quiet", "Sakin"],
      ["research", "Araştırma sürüyor"],
      ["upload", "Yükleme sürüyor"],
      ["waiting", "Bir ekip bekliyor"],
      ["paused", "Bir ekip duraklatıldı"],
      ["grown", "Büyümüş"],
      ["pinned", "Sabitlenmiş"],
      ["overflow", "Taşan: +N ekip"],
    ],
    states: ["rest"],
    draw: (kind, _state, ctx) => (
      <div className={kind === "grown" || kind === "pinned" ? "pt-[340px]" : ""}>
        <StripSample state={kind as StripState} money={ctx.seat === "ours"} />
      </div>
    ),
  },
  {
    id: "frame.drop",
    name: "Çerçeve · bırakma katmanı",
    kinds: [
      ["brain", "Beyin içinde"],
      ["house", "Evde"],
    ],
    states: ["over", "out", "dropped"],
    draw: (kind, state) => <DropSample house={kind === "house"} state={state as "over"} />,
  },
  {
    id: "frame.ekle",
    name: "Çerçeve · Ekle",
    kinds: [
      ["ekle-brain", "Beyin içinde"],
      ["ekle-house", "Evde (önce Beyin)"],
    ],
    states: ["live", "step-1", "step-2", "step-3", "loading", "error", "done"],
    press: (_kind, state) => state === "live" || state === "step-1",
    pressAt: "button[data-kind=main]",
    draw: (kind, state) =>
      state.startsWith("step-") &&
      Number(state.slice(5)) > FLOWS[kind as FlowId].steps.length ? null : (
        <FlowSample flow={kind as FlowId} state={state} />
      ),
  },
];

function FilterSample({ force, removed }: { force?: State; removed: boolean }) {
  const [gone, setGone] = useState(removed);
  if (gone) return <p className="text-grey-5">Süzgeç kaldırıldı.</p>;
  return <Chip label="Örnek Lojistik" force={force} onRemove={() => setGone(true)} />;
}

function CommandOpener() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button icon="search" label="Ara" onPress={() => setOpen(true)} />
      <CommandBar
        open={open}
        onOpenChange={setOpen}
        commands={COMMANDS}
        recent={["Örnek Lojistik"]}
      />
    </>
  );
}

/** A bench sample that can be closed, and opened again: its close is a real answer. */
function Closable({ children }: { children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(true);
  if (!open)
    return (
      <div className="flex items-center gap-3 p-3 text-grey-5">
        Kapandı.
        <Button size="S" label="Yeniden aç" onPress={() => setOpen(true)} />
      </div>
    );
  return <>{children(() => setOpen(false))}</>;
}

function SampleWindow({ kind, state }: { kind: Win["kind"]; state: string }) {
  const [win, setWin] = useState(
    WIN(kind, {
      min: state === "min",
      pinned: state === "pinned",
      href: state === "fullpage" || kind === "report" ? "#tam-sayfa" : undefined,
    }),
  );
  return (
    <Closable>
      {(close) => (
        <WindowFrame
          win={win}
          contained
          resizing={state === "resizing"}
          onToggle={(key) => setWin({ ...win, [key]: !win[key] })}
          onClose={() => setWin({ ...win, closing: true })}
          onClosed={close}
        />
      )}
    </Closable>
  );
}

/** One step flow, drawn in place at a state, or ("live") opened over the page for real. */
function FlowSample({ flow, state }: { flow: FlowId; state: string }) {
  const [open, setOpen] = useState(false);
  const def = FLOWS[flow];
  const n = def.steps.length;
  if (state === "live")
    return (
      <>
        <Button kind="main" label={`${def.title} aç`} onPress={() => setOpen(true)} />
        <StepFlow {...def} open={open} onOpenChange={setOpen} />
      </>
    );
  const step = state.startsWith("step-") ? Number(state.slice(5)) - 1 : -1;
  if (step >= n) return null;
  const filled = FILLED[flow];
  const start =
    step >= 0
      ? { at: step, values: step > 0 ? filled : {} }
      : state === "back"
        ? { at: 0, values: filled }
        : state === "esc"
          ? { at: 0, values: filled, phase: "asking" as const }
          : state === "loading"
            ? { at: n - 1, values: filled, phase: "loading" as const }
            : state === "error"
              ? {
                  at: n - 1,
                  values: filled,
                  phase: "error" as const,
                  line: "Başlatılamadı: sunucu yanıt vermedi. Tekrar deneyin; yazdıklarınız duruyor.",
                }
              : {
                  at: n - 1,
                  values: filled,
                  phase: "done" as const,
                  line: "Başladı. Alttaki şeritte sürüyor.",
                };
  return (
    <Closable>
      {(close) => <StepFlowPanel {...def} contained start={start} onClose={close} />}
    </Closable>
  );
}
