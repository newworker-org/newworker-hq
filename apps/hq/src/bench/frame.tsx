// The frame's rows on the bench (design/README.md 11.1): the bar per seat and place, the Brain line
// in six colours, the strip, the drop layer and the Ekle window. The bar and the HQ menu are drawn
// from the real parts (S3.1b); the rest are static samples drawn from the parts.

import type { Phase } from "@hq/contracts";
import { BarZones, MarkBox, menuPages, Slash, Waiting } from "../frame/Bar.js";
import { PHASE_LIST, PHASE_WORD } from "../frame/kind.js";
import { type Tab, tabsFor } from "../frame/scope.js";
import { Tabs } from "../frame/Tabs.js";
import { Icon } from "../shell/icons.js";
import {
  BrainButton,
  type BrainButtonBrain,
  BrainLine,
  DisChip,
  type DisState,
} from "../ui/parts/BrainButton.js";
import { HqButton, HqMenu } from "../ui/parts/HqMenu.js";
import { type MenuBrain, menuRows } from "../ui/parts/hqMenuRows.js";
import { Swatch } from "../ui/parts/Swatch.js";
import { NeedsMark } from "../waiting/Item.js";
import { FlowSample } from "./flows.js";
import { type Seat, sampleBrains } from "./samples.js";

export { BrainLine };

export type Place =
  | "house"
  | "ours"
  | "public"
  | "draft"
  | "live"
  | "last"
  | "biz"
  | "ready"
  | "onlar"
  | "person"
  | "guest";

/** The screen book's Brains (config/sample-company.json): newworker, Örnek Lojistik, Örnek Market. */
const LOJISTIK: BrainButtonBrain = {
  name: "Örnek Lojistik",
  colour: 2,
  ours: false,
  phase: 4,
  word: PHASE_WORD.P4,
};
const MARKET: BrainButtonBrain = {
  name: "Örnek Market",
  colour: 3,
  ours: false,
  phase: 1,
  word: PHASE_WORD.P1,
};
const OURS: BrainButtonBrain = {
  name: "newworker",
  colour: null,
  ours: true,
  phase: null,
  word: "",
};

/** The Dış Beyin chip's states the data gives: taslak, approved, and a link made in this visit. */
const DIS: Partial<Record<Place, DisState>> = {
  draft: { state: "draft" },
  public: { state: "open" },
  live: { state: "open", left: "3 gün", days: 3 },
  last: { state: "open", left: "5 saat", days: 1, last: true },
};

const noop = () => {};

/** The bar, 48 high, full width, three zones (A1), drawn from the real parts. */
export function BarSample({
  place,
  seat,
  width = 1536,
  scale = "",
  lock = false,
}: {
  place: Place;
  seat: Seat;
  width?: 1536 | 2570;
  /** A [zoom:…] class: the whole bar, made smaller to fit the bench's box. */
  scale?: string;
  /** The level 3 row: the lock after the name. */
  lock?: boolean;
}) {
  const guest = seat === "guest" || place === "guest";
  const person = seat === "customer" || place === "person";
  const their = place === "onlar" || person;
  const house = place === "house";
  const dis = DIS[place];
  const brain: BrainButtonBrain =
    place === "ours" ? OURS : dis ? MARKET : { ...LOJISTIK, ready: place === "ready" };
  const customer = place === "biz" || place === "ready" || place === "onlar";
  const tabs: Tab[] = house
    ? tabsFor({ type: "hq" }, "our")
    : tabsFor(
        { type: "brain", slug: "ornek", kind: customer || person ? "customer" : "public" },
        their ? "their" : "our",
      );
  return (
    <div
      className={`${width === 2570 ? "w-[2570px]" : "w-[1536px]"} ${scale} relative border border-grey-2 bg-night`}
    >
      {guest ? (
        <div className="flex h-bar items-center px-4 text-lead font-medium">
          Örnek Lojistik A.Ş.
        </div>
      ) : (
        <BarZones
          left={
            <>
              <MarkBox link={!their} />
              {!their && <HqButton current={house} open={false} />}
              {!house && !their && <Slash />}
              {!house &&
                (their ? (
                  <BrainButton brain={brain} nameOnly />
                ) : (
                  <BrainButton brain={brain} onPress={noop} />
                ))}
              {lock && (
                <span className="ml-2 text-grey-5">
                  <Icon name="lock" />
                </span>
              )}
              {dis && <DisChip dis={dis} />}
            </>
          }
          middle={<Tabs tabs={tabs} active={house ? 0 : 1} />}
          right={
            <>
              {!their && <Waiting n={house ? 3 : place === "ours" ? 0 : 2} to="/bench" />}
              {customer && (
                <span className="mx-1 flex h-8 border border-grey-3 text-body font-medium">
                  <span
                    className={`flex items-center px-3 ${place === "onlar" ? "text-grey-5" : "bg-grey-3 text-paper"}`}
                  >
                    Biz
                  </span>
                  <span
                    className={`flex items-center border-l border-grey-3 px-3 ${place === "onlar" ? "bg-grey-3 text-paper" : "text-grey-5"}`}
                  >
                    Onlar
                  </span>
                </span>
              )}
              <span className="grid size-8 place-items-center text-grey-6">
                <Icon name="find" />
              </span>
              <span className="ml-1 flex size-8 items-center justify-center border border-grey-3 text-body font-medium">
                Ö
              </span>
            </>
          }
        />
      )}
      {!house && !their && !guest && brain.colour !== null && (
        <span className="absolute inset-x-0 top-full -mt-px block">
          <BrainLine colour={brain.colour} />
        </span>
      )}
    </div>
  );
}

/** The HQ menu's sample Brains: the screen book's four, or a hundred. */
export function menuSample(n: 4 | 100): MenuBrain[] {
  const four: MenuBrain[] = [
    {
      id: "nw",
      slug: "newworker",
      name: "newworker",
      ours: true,
      colour: null,
      phase: null,
      word: "Bizim Beyin",
    },
    {
      id: "om",
      slug: "ornek-market",
      name: "Örnek Market",
      ours: false,
      colour: 3,
      phase: 1,
      word: PHASE_WORD.P1,
    },
    {
      id: "og",
      slug: "ornek-gida",
      name: "Örnek Gıda",
      ours: false,
      colour: 5,
      phase: 2,
      word: PHASE_WORD.P2,
      health: "izle",
    },
    {
      id: "ol",
      slug: "ornek-lojistik",
      name: "Örnek Lojistik",
      ours: false,
      colour: 2,
      phase: 4,
      word: PHASE_WORD.P4,
    },
  ];
  if (n === 4) return four;
  const more = sampleBrains(97)
    .slice(1)
    .map((b, i): MenuBrain => {
      const phase = i % 6;
      return {
        id: `x${i}`,
        slug: `ornek-x${i}`,
        name: b.name,
        ours: false,
        colour: b.colour,
        phase,
        word: PHASE_WORD[PHASE_LIST[phase] as Phase],
        health: i % 11 === 3 ? "zayif" : i % 7 === 2 ? "izle" : null,
      };
    });
  return [...four, ...more];
}

export type MenuState = "4" | "100" | "typing" | "none" | "keys";

/** The HQ menu open, from the HQ or from a Brain, drawn from the real part. */
export function MenuSample({ from, state }: { from: "hq" | "brain"; state: MenuState }) {
  const brains = menuSample(state === "100" ? 100 : 4);
  const pages = menuPages(state === "100" ? 15 : 3, brains.length);
  const recent =
    state === "100"
      ? ["ornek-lojistik", "ornek-x1", "ornek-market", "ornek-x9"]
      : ["ornek-lojistik", "ornek-market"];
  const rows = (text: string) =>
    menuRows({
      pages,
      brains,
      recent,
      text,
      here: from === "hq" ? { page: "/today" } : { brain: "ornek-lojistik" },
      phaseWords: PHASE_LIST.map((p) => PHASE_WORD[p]),
    });
  const text = state === "typing" ? "örnek l" : state === "none" ? "örnek zz" : "";
  return (
    <div className="relative h-[640px] w-[440px] border border-grey-2 bg-night">
      <div className="flex h-bar items-center">
        <MarkBox link />
        <HqMenu
          rows={rows}
          current={from === "hq"}
          onGo={noop}
          defaultOpen
          defaultText={text}
          {...(state === "keys" ? { defaultAt: 2 } : {})}
        />
      </div>
    </div>
  );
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
    <div
      className={`relative border border-grey-2 bg-night ${state === "dropped" ? "h-[784px] w-[1240px]" : "h-[220px] w-[720px]"}`}
    >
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
        <div className="absolute top-1/2 left-1/2 -translate-1/2">
          <FlowSample flow="ekle" state="step-1" />
        </div>
      )}
    </div>
  );
}
