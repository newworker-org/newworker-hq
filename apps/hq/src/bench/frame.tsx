// The frame's rows on the bench (design/README.md 11.1): the bar per seat and place, the Brain line
// in six colours, the strip, the drop layer and the Ekle window. Static samples drawn from the
// parts; the real frame is task 4.3.

import { Mark } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Count } from "../ui/parts/Chip.js";
import { Picker } from "../ui/parts/Picker.js";
import { ProcessLine } from "../ui/parts/ProcessLine.js";
import { type Colour, LINE_BG, Swatch } from "../ui/parts/Swatch.js";
import { Tabs } from "../ui/parts/Tabs.js";
import { NeedsMark } from "../waiting/Item.js";
import { RECENT, type Seat, sampleBrains, TABS_BRAIN, TABS_HOUSE } from "./samples.js";

export type Place = "house" | "ours" | "public" | "biz" | "onlar" | "person" | "guest";

const BRAINS = sampleBrains(30);
const LOJISTIK = {
  id: "b1",
  name: "Örnek Lojistik",
  kind: "customer" as const,
  phase: "P3",
  colour: 2 as Colour,
};
const HQ = BRAINS[0] as (typeof BRAINS)[number];

/** The bar, 48 high, full width, three zones. */
export function BarSample({
  place,
  seat,
  wide,
  fit,
  lock = false,
}: {
  place: Place;
  seat: Seat;
  wide: boolean;
  fit?: number;
  lock?: boolean;
}) {
  const customerSeat = seat !== "ours" || place === "person";
  const guest = seat === "guest" || place === "guest";
  const inBrain = place !== "house" && !guest;
  const brain = place === "ours" ? HQ : LOJISTIK;
  const colour = place === "ours" || place === "house" ? undefined : brain.colour;
  return (
    <div className={`${wide ? "w-[2570px]" : "w-[1536px]"} border border-grey-2`}>
      <div className="grid h-12 grid-cols-[1fr_auto_1fr] items-center gap-6 px-3">
        <div className="flex min-w-0 items-center gap-2">
          {guest ? (
            <span className="font-medium">Örnek Lojistik A.Ş.</span>
          ) : (
            <>
              {!customerSeat && <Mark className="size-[19px]" />}
              {!customerSeat && <span className="text-grey-5">/</span>}
              {place === "house" ? (
                <span className="font-medium">Ev</span>
              ) : (
                <Picker brains={BRAINS} recent={RECENT} current={brain} customer={customerSeat} />
              )}
              {lock && (
                <Button
                  kind="icon"
                  size="S"
                  icon="lock"
                  label="Kişisel veriler tutuluyor · Ayarlar, Erişim"
                />
              )}
              {inBrain && (
                <span className="lbl inline-flex h-6 items-center border border-grey-2 px-2 text-grey-6">
                  {place === "ours" ? "İyi" : "P3 · İyi"}
                </span>
              )}
            </>
          )}
        </div>
        {!guest && (
          <Tabs
            items={place === "house" ? TABS_HOUSE.slice(0, seat === "ours" ? 4 : 3) : TABS_BRAIN}
            value={place === "house" ? "#bugun" : "#harita"}
            fit={fit}
            label="Yerin sekmeleri"
          />
        )}
        <div className="flex items-center justify-end gap-3">
          {!guest && <Count n={3} word="bekliyor" needs />}
          {!guest && <Button kind="icon" size="S" icon="search" label="Ara" keys="/" />}
          {seat === "ours" && (place === "biz" || place === "onlar") && (
            <span className="lbl inline-flex h-6 items-center border border-grey-2">
              <span
                className={`flex h-full items-center px-2 ${place === "biz" ? "bg-grey-2 text-paper" : "text-grey-5"}`}
              >
                Biz
              </span>
              <span
                className={`flex h-full items-center px-2 ${place === "onlar" ? "bg-grey-2 text-paper" : "text-grey-5"}`}
              >
                Onlar
              </span>
            </span>
          )}
          {!guest && <Button size="S" icon="plus" label="Ekle" />}
          {!guest && <Button size="S" icon="ask" label="Sor" />}
          <Button kind="icon" size="S" icon="menu" label="Hesap" />
        </div>
      </div>
      {colour && <BrainLine colour={colour} />}
    </div>
  );
}

/** The Brain line: 2 px, full width, in the Brain's colour, under the bar. */
export function BrainLine({ colour }: { colour: Colour }) {
  return <i aria-hidden="true" className={`block h-0.5 w-full ${LINE_BG[colour]}`} />;
}

export type StripState =
  | "quiet"
  | "research"
  | "upload"
  | "waiting"
  | "paused"
  | "grown"
  | "pinned"
  | "overflow";

const TEAMS = ["Araştırma", "Okuma", "Yazım", "Denetim", "Satış", "Destek"];

export function StripSample({ state, money }: { state: StripState; money: boolean }) {
  const grown = state === "grown" || state === "pinned";
  return (
    <div className="relative w-[1200px]">
      {grown && (
        <div className="absolute right-0 bottom-8 left-0 grid border border-grey-2 bg-night py-1">
          {Array.from({ length: 13 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed sample lines.
            <p key={i} className="num flex h-6 items-center gap-4 px-3 text-grey-6">
              <span className="text-grey-5">14:{String(32 - i * 2).padStart(2, "0")}</span>
              Örnek {TEAMS[i % TEAMS.length]} ekibi · iş {40 - i} bitti
            </p>
          ))}
        </div>
      )}
      <div
        className={`grid h-8 grid-cols-[1fr_auto_auto] items-center gap-6 border px-3 ${state === "pinned" ? "border-paper" : "border-grey-2"}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {state === "research" && (
            <>
              <span className="live-blink">
                <NeedsMark />
              </span>
              <span className="truncate">
                Araştırma · Oku · tur 2/3 · 9/14 soru{money ? " · 4,10 / 12 $" : ""}
              </span>
            </>
          )}
          {state === "upload" && (
            <>
              <span className="live-blink">
                <NeedsMark />
              </span>
              <span>Yükleme · 12/40 dosya</span>
            </>
          )}
          {state === "quiet" && <span className="text-grey-5">Şu an çalışan iş yok</span>}
        </div>
        <div className="flex items-center gap-4">
          {(state === "overflow" ? TEAMS : TEAMS.slice(0, 4))
            .slice(0, state === "overflow" ? 4 : 4)
            .map((team, i) => (
              <span
                key={team}
                className={`lbl inline-flex items-center gap-1.5 ${state === "paused" && i === 1 ? "text-grey-5" : "text-grey-6"}`}
              >
                {state === "research" && i === 0 && <NeedsMark />}
                {team}
                {state === "waiting" && i === 2 && (
                  <>
                    <NeedsMark />
                    <b className="font-medium text-paper">2</b>
                  </>
                )}
                {state === "paused" && i === 1 && (
                  <span className="text-grey-5">· duraklatıldı</span>
                )}
              </span>
            ))}
          {state === "overflow" && <span className="lbl text-grey-5">+14 ekip</span>}
        </div>
        <span className="num text-grey-5">Son iş 14:32</span>
      </div>
    </div>
  );
}

/** The drop layer: a 2 px paper edge inset 12 and one line. `out`: the drag left; `dropped`: Ekle opens. */
export function DropSample({
  house,
  state,
}: {
  house: boolean;
  state: "over" | "out" | "dropped";
}) {
  return (
    <div className="relative h-[220px] w-[480px] border border-grey-2 bg-night">
      <p className="p-3 text-grey-5">Sayfa</p>
      {state === "over" && (
        <div className="absolute inset-3 grid place-items-center border-2 border-paper bg-night">
          <p className="flex items-center gap-2">
            Bırakın ·{" "}
            {house ? (
              "Beyni sonra seçeceksiniz"
            ) : (
              <>
                <Swatch colour={2} /> Örnek Lojistik Beynine eklenir
              </>
            )}
          </p>
        </div>
      )}
      {state === "dropped" && (
        <div className="absolute right-3 bottom-3">
          <EkleSample house={house} state="count" small />
        </div>
      )}
    </div>
  );
}

export type EkleState = "count" | "sending" | "strip" | "unreadable";

/** The Ekle window: the Brain picker first in the house, the count before sending, "Başlat". */
export function EkleSample({
  house,
  state,
  small = false,
}: {
  house: boolean;
  state: EkleState;
  small?: boolean;
}) {
  return (
    <div className={`${small ? "w-[320px]" : "w-[400px]"} border border-grey-3 bg-night`}>
      <header className="flex h-8 items-center gap-2 border-b border-grey-2 pl-3">
        {house ? (
          <span className="text-grey-5">Beyin seçilmedi</span>
        ) : (
          <>
            <Swatch colour={2} />
            <span className="lbl text-grey-5">Örnek Lojistik</span>
          </>
        )}
        <span className="flex-1 font-medium">Ekle</span>
        <Button kind="icon" icon="close" label="Kapat" keys="Esc" />
      </header>
      <div className="grid gap-3 p-3">
        {house && <Picker brains={BRAINS} recent={RECENT} current={LOJISTIK} />}
        {state === "sending" || state === "strip" ? (
          <ProcessLine
            label="Yükleme"
            steps={[
              { name: "Geldi", state: "done", note: "12" },
              { name: "Okundu", state: "running", note: "12/40 dosya" },
              { name: "Ayrıldı", state: "waiting" },
              { name: "Anlaşıldı", state: "waiting" },
            ]}
          />
        ) : (
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1">
            <dt className="text-grey-6">Dosya</dt>
            <dd className="num">40</dd>
            <dt className="text-grey-6">Okunacak</dt>
            <dd className="num">{state === "unreadable" ? 39 : 40}</dd>
            <dt className="text-grey-6">Beyinde zaten var</dt>
            <dd className="num">0</dd>
            {state === "unreadable" && (
              <>
                <dt className="text-grey-6">Okunamıyor: Örnek Tarama.tif</dt>
                <dd className="num">1</dd>
              </>
            )}
          </dl>
        )}
        {state === "strip" && (
          <p className="text-grey-5">Sayfadan çıkabilirsiniz. Yükleme alttaki şeritte sürüyor.</p>
        )}
        <div className="flex justify-end">
          <Button kind="main" label="Başlat" loading={state === "sending"} />
        </div>
      </div>
    </div>
  );
}
