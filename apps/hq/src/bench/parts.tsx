// Every part of design/README.md 11.4, in every state of 11.3, as the table in part 5 of the
// frame spec lists them. One entry a part: its kinds (the rows), its states (the columns), which
// states a person can press, and how one cell is drawn.

import { type ReactNode, useState } from "react";
import { B, countOf, example } from "../share/words.js";
import { Button, type ButtonKind, type Size } from "../ui/parts/Button.js";
import {
  BrainCard,
  cardGrid,
  ReportCard,
  type ReportKind,
  TeamCard,
  WaitingCard,
} from "../ui/parts/Card.js";
import { Chip, Count } from "../ui/parts/Chip.js";
import { CommandBar, CommandPanel } from "../ui/parts/CommandBar.js";
import { Composer } from "../ui/parts/Composer.js";
import { Dialog, DialogBody, Scrim } from "../ui/parts/Dialog.js";
import { Field, type FieldKind } from "../ui/parts/Field.js";
import { FloatPanel } from "../ui/parts/FloatPanel.js";
import { Menu, type MenuItem, MenuRows } from "../ui/parts/Menu.js";
import { PageEmpty, PageError, PageLoading } from "../ui/parts/PageState.js";
import { Picker, PickerList } from "../ui/parts/Picker.js";
import { ProcessLine, type Step } from "../ui/parts/ProcessLine.js";
import { PublicTag } from "../ui/parts/PublicTag.js";
import { ListEmpty, ListHead, Row, RowsLoading } from "../ui/parts/Row.js";
import { Sheet } from "../ui/parts/Sheet.js";
import { Switch } from "../ui/parts/Switch.js";
import type { State } from "../ui/parts/state.js";
import { Tabs } from "../ui/parts/Tabs.js";
import { Tile } from "../ui/parts/Tile.js";
import { ToastLayer, ToastLine, toasts } from "../ui/parts/Toast.js";
import { BRAIN_WINDOW_STATES, BrainWindowStage, type BrainWindowState } from "./brainWindow.js";
import { EKLE_STATES, EkleStage, type EkleState } from "./ekle.js";
import { FLOW_STATES, type FlowId, FlowSample } from "./flows.js";
import {
  BarSample,
  BrainLine,
  DropSample,
  MenuSample,
  type MenuState,
  type Place,
  StripSample,
  type StripState,
} from "./frame.js";
import { ISVER_STATES, IsverStage, type IsverState } from "./isver.js";
import { LOOKS_STATES, LooksSample, type LooksState } from "./looks.js";
import { MAPSEARCH_STATES, MapSearchSample, type MapSearchState } from "./mapsearch.js";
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
import { SHEET_STATES, SheetSample, type SheetState } from "./sheet.js";
import { SOR_STATES, SorStage, type SorState } from "./sor.js";
import { ISLER_STATES, IslerSample, LeftStripSample, STRIP_STATES } from "./strip.js";
import { TEAM_STATES, TeamStage, type TeamState } from "./team.js";
import { WINDOW_STATES, WindowStage, type WindowState } from "./windows.js";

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

const REPORTS: Record<string, [string, ReportKind]> = {
  misafir: ["Örnek Lojistik: depolar ve filo, ilk bakış", "guest"],
  ilk: ["İlk araştırma raporu: Örnek Lojistik", "first"],
  gorus: ["Örnek Lojistik depoları üzerine görüşümüz", "our_view"],
};

function ReportSample({ kind, state }: { kind: string; state: string }) {
  const [selected, setSelected] = useState(false);
  const [title, k] = REPORTS[kind] ?? (REPORTS.ilk as [string, ReportKind]);
  return (
    <ReportCard
      id="R-0001"
      date="10.12.2026"
      pdf="#"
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

/** The prospect's bar, as the bench shows it: it keeps what is typed, and sends nothing. */
function ComposerSample({ kind }: { kind: string }) {
  const [value, setValue] = useState(
    kind === "text" ? "Kaç mağazanız var?" : kind === "count" ? "a".repeat(437) : "",
  );
  return (
    <div className="flex w-full justify-center py-2">
      <Composer
        label={B.label}
        example={example("Örnek Market")}
        value={value}
        onChange={setValue}
        onSend={() => setValue("")}
        sendLabel={B.send}
        max={500}
        count={countOf}
        off={kind === "spent" ? B.spent : kind === "closed" ? B.closed : undefined}
      />
    </div>
  );
}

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
    id: "composer",
    name: "Beyne sor çubuğu",
    kinds: [
      ["rest", "Boş"],
      ["text", "Yazılmış"],
      ["count", "437 / 500"],
      ["spent", "Soru hakkı doldu"],
      ["closed", "Bağlantı kapalı"],
    ],
    states: ["rest"],
    draw: (kind) => <ComposerSample kind={kind} />,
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
      ["misafir", "Misafir sürümü"],
      ["ilk", "İlk rapor"],
      ["gorus", "Bizim görüşümüz"],
    ],
    states: ["rest", "hover", "pressed", "focus", "loading", "new"],
    press: (_kind, state) => state === "rest",
    draw: (kind, state) => <ReportSample kind={kind} state={state} />,
  },
  {
    id: "card.team",
    name: "Kart · Ekip",
    kinds: [
      ["working", "Çalışıyor"],
      ["idle", "Boşta"],
      ["person", "Sizi bekliyor"],
      ["visitor", "Ziyaretçi"],
    ],
    states: ["rest", "loading"],
    draw: (kind, state) => (
      <TeamCard
        team={{
          mark: kind === "visitor" ? "AR" : "TE",
          name: kind === "visitor" ? "Araştırma" : "Örnek Teklif ekibi",
          state: kind === "visitor" ? "idle" : (kind as "working" | "idle" | "person"),
        }}
        visitor={kind === "visitor"}
        force={asState(state)}
      />
    ),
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
      ["odak", "Odak: karar, sayfa kararır"],
      ["serbest", "Serbest: bakmak, sormak, bir ekip"],
    ],
    states: [...WINDOW_STATES],
    draw: (kind, state, ctx) => {
      const odak = ["odak-flow", "odak-tabs", "picker", "picked"].includes(state);
      if ((kind === "odak") !== odak) return null;
      return <WindowStage state={state as WindowState} wide={ctx.wide} />;
    },
  },
  {
    id: "brain-window",
    name: "Beyin penceresi",
    kinds: [["odak", "Şirket kartı ve Yol"]],
    states: [...BRAIN_WINDOW_STATES],
    draw: (_kind, state, ctx) => (
      <BrainWindowStage state={state as BrainWindowState} wide={ctx.wide} />
    ),
  },
  {
    id: "ekle",
    name: "Dosya ekle",
    kinds: [["odak", "Dosyalar, Kontrol, HQ'da seçici, bırakma katmanı"]],
    states: [...EKLE_STATES],
    draw: (_kind, state, ctx) => <EkleStage state={state as EkleState} wide={ctx.wide} />,
  },
  {
    id: "isver",
    name: "İş ver",
    kinds: [["odak", "Bir Beyinde, HQ'da"]],
    states: [...ISVER_STATES],
    draw: (_kind, state, ctx) => <IsverStage state={state as IsverState} wide={ctx.wide} />,
  },
  {
    id: "report.sheet",
    name: "Rapor sayfası",
    kinds: [["sheet", "Bir sayfa, dört rapor"]],
    states: [...SHEET_STATES],
    press: () => true,
    pressAt: "button[data-claim]",
    draw: (_kind, state, ctx) => (
      <SheetSample state={state as SheetState} seat={ctx.seat} wide={ctx.wide} />
    ),
  },
  {
    id: "team",
    name: "Ekip penceresi",
    kinds: [["serbest", "Şimdi, Yaptıkları"]],
    states: [...TEAM_STATES],
    draw: (_kind, state, ctx) => <TeamStage state={state as TeamState} wide={ctx.wide} />,
  },
  {
    id: "sor",
    name: "Sor",
    kinds: [["serbest", "Bir Beyin, HQ'da, iki pencere"]],
    states: [...SOR_STATES],
    draw: (_kind, state, ctx) => <SorStage state={state as SorState} wide={ctx.wide} />,
  },
  {
    id: "strip",
    name: "Sol şerit ve İşler",
    kinds: [
      ["slim", "Şerit, dar (72)"],
      ["wide", "Şerit, geniş (264)"],
      ["isler", "İşler, serbest pencere"],
    ],
    states: [...STRIP_STATES, ...ISLER_STATES],
    draw: (kind, state, ctx) => {
      const strip = (STRIP_STATES as readonly string[]).includes(state);
      if (kind === "isler") {
        return strip ? null : (
          <IslerSample state={state as (typeof ISLER_STATES)[number]} wide={ctx.wide} />
        );
      }
      return strip ? (
        <LeftStripSample state={state as (typeof STRIP_STATES)[number]} wide={kind === "wide"} />
      ) : null;
    },
  },
  {
    id: "mapsearch",
    name: "Haritada ara",
    kinds: [["search", "Alan ve arama"]],
    states: [...MAPSEARCH_STATES],
    draw: (_kind, state, ctx) => (
      <MapSearchSample state={state as MapSearchState} wide={ctx.wide} />
    ),
  },
  {
    id: "looks",
    name: "Görünüm ve Katmanlar",
    kinds: [["panels", "İki panel"]],
    states: [...LOOKS_STATES],
    draw: (_kind, state) => <LooksSample state={state as LooksState} />,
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
    id: "flow",
    name: "Akış penceresi",
    kinds: [
      ["ekle", "Ekle"],
      ["arastir", "Bir ekibin işi"],
    ],
    states: [...FLOW_STATES],
    press: (_kind, state) => state === "live" || state === "step-1" || state === "folded",
    pressAt: "button[data-kind=main], button[data-part=flowtile]",
    draw: (kind, state) => <FlowSample flow={kind as FlowId} state={state} />,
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
    id: "public-tag",
    name: "Paylaşımda etiketi",
    kinds: [["tag", "Etiket (F3)"]],
    states: ["3 gün", "son gün", "süresiz"],
    draw: (_kind, state) => (
      <PublicTag
        tag={
          state === "3 gün"
            ? { left: "3 gün" }
            : state === "son gün"
              ? { left: "5 sa", last: true }
              : {}
        }
      />
    ),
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
    id: "tile",
    name: "Kutu",
    kinds: [
      ["waiting", "Bekleyenli"],
      ["empty", "Boş"],
    ],
    states: ["rest", "pressed"],
    draw: (kind, state) => (
      <div className="w-[160px]">
        <Tile
          code="P1"
          word="Görüşüldü"
          count={kind === "empty" ? 0 : 12}
          note={kind === "empty" ? undefined : "2 karar bekliyor"}
          pressed={state === "pressed"}
        />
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
      ["house", "HQ"],
      ["ours", "Bizim Beyin"],
      ["biz", "Müşteri · Biz"],
      ["ready", "Müşteri · geçebilir"],
      ["onlar", "Müşteri · Onlar"],
      ["draft", "Dış Beyin · taslak"],
      ["public", "Dış Beyin · onaylı"],
      ["live", "Dış Beyin · bu ziyarette verilen bağlantı"],
      ["last", "Dış Beyin · son gün"],
      ["person", "Müşterinin kişisi"],
      ["guest", "Misafir"],
    ],
    states: ["1536", "2570"],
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
      />
    ),
  },
  {
    id: "frame.menu",
    name: "Çerçeve · HQ menüsü",
    kinds: [
      ["hq", "HQ'dan"],
      ["brain", "Bir Beyinden"],
    ],
    states: ["4", "100", "typing", "none", "keys"],
    draw: (kind, state) => <MenuSample from={kind as "hq" | "brain"} state={state as MenuState} />,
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
      ["hq", "HQ: işler, ekipler, bütün beyinler"],
      ["brain", "Beyin içinde"],
      ["quiet", "Sessiz"],
      ["running", "Bir iş sürüyor"],
      ["stuck", "Bir iş takıldı"],
      ["teams", "Ekip çalışıyor, bekliyor, duraklatıldı"],
      ["overflow", "Taşan: +N ekip"],
      ["teams-list", "Ekip listesi açık"],
      ["nums-list", "Sayılar açık (HQ)"],
      ["brain-nums", "Sayılar açık (Beyin)"],
      ["big", "100 Beyin"],
      ["customer", "Onlar: para yok"],
    ],
    states: ["rest"],
    press: () => true,
    pressAt: "button[data-zone=teams], button[data-zone=nums]",
    draw: (kind, _state, ctx) => (
      <StripSample state={kind as StripState} money={ctx.seat === "ours" && kind !== "customer"} />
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
    kinds: [["ekle", "Beyin içinde"]],
    states: ["live", "step-1", "step-2", "running", "stuck", "result", "folded"],
    press: (_kind, state) => state === "live" || state === "step-1" || state === "folded",
    pressAt: "button[data-kind=main], button[data-part=flowtile]",
    draw: (_kind, state) => <FlowSample flow="ekle" state={state} />,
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
