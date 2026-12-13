// The frame's rows on the bench (design/README.md 11.1): the bar per seat and place, the Brain line
// in six colours, the strip, the drop layer and the Ekle window. The bar and the HQ menu are drawn
// from the real parts (S3.1b); the rest are static samples drawn from the parts.

import type { Phase } from "@hq/contracts";
import { useState } from "react";
import { BarZones, MarkBox, menuPages, Slash, Waiting } from "../frame/Bar.js";
import { PHASE_LIST, PHASE_WORD } from "../frame/kind.js";
import { type Tab, tabsFor } from "../frame/scope.js";
import { Tabs } from "../frame/Tabs.js";
import { Icon } from "../shell/icons.js";
import {
  type StripBrain,
  type StripJobs,
  type StripList,
  type StripNumbers,
  type StripPlace,
  StripView,
} from "../shell/Strip.js";
import type { StripTeam } from "../shell/teams.js";
import {
  BrainButton,
  type BrainButtonBrain,
  BrainLine,
  DisChip,
  type DisState,
  ShareButton,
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
              {dis?.state === "open" && <ShareButton />}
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
      public: { left: "3 gün" },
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
  | "hq"
  | "brain"
  | "quiet"
  | "running"
  | "stuck"
  | "teams"
  | "overflow"
  | "teams-list"
  | "nums-list"
  | "brain-nums"
  | "big"
  | "customer";

const ago = (min: number) => `${min} dk`;
const team = (
  key: string,
  name: string,
  state: StripTeam["state"],
  line: string | null = null,
): StripTeam => ({ key, name, state, line, company: null, more: 0 });
const OUR_TEAMS: StripTeam[] = [
  team(
    "beyin",
    "Beyin ekibi",
    "working",
    "Eklenen dosyaları okur, sıralar ve Beyni düzenli tutar.",
  ),
  team(
    "arastirma",
    "Araştırma",
    "person",
    "Bir şirketi açık kaynaklardan araştırır, bilgileri kaynağıyla yazar.",
  ),
  team(
    "toplanti",
    "Toplantı",
    "idle",
    "Bir toplantı notundan bilgi çıkarır; onayınızdan sonra Beyne girer.",
  ),
];
const THEIR_TEAMS: StripTeam[] = [
  team("beyin", "Beyin ekibi", "idle", "Eklenen dosyaları okur, sıralar ve Beyni düzenli tutar."),
  team("teklif", "Teklif ekibi", "working", "Gelen talepten teklif taslağı hazırlar."),
  team("sevkiyat", "Sevkiyat ekibi", "paused", "Sevkiyat planını izler."),
];
const MORE_TEAMS: StripTeam[] = [
  ...THEIR_TEAMS,
  team("fatura", "Fatura ekibi", "idle", "Faturaları okur, eksik olanı bulur."),
  team("depo", "Depo ekibi", "idle", "Depo hareketlerini izler."),
  team("musteri", "Müşteri ekibi", "idle", "Müşteri sorularını yanıtlar."),
  team("rota", "Rota ekibi", "idle", "Günlük rotaları planlar."),
  team("satin", "Satın alma ekibi", "idle", "Tedarikçi tekliflerini karşılaştırır."),
];
const LOJISTIK_PLACE: StripPlace = { kind: "brain", name: "Örnek Lojistik", colour: 2 };
const SAMPLE_BRAINS: StripBrain[] = [
  { slug: "ornek-lojistik", name: "Örnek Lojistik", colour: 2, claims: 228, files: 33 },
  { slug: "ornek-hq", name: "newworker", colour: "own", claims: 90, files: 13 },
  { slug: "ornek-market", name: "Örnek Market", colour: 3, claims: 125, files: 0 },
  { slug: "ornek-gida", name: "Örnek Gıda", colour: 5, claims: 214, files: 31 },
];

/** The bottom strip (A6), drawn by the real part from sample reads, one cell a state. */
export function StripSample({ state, money }: { state: StripState; money: boolean }) {
  const [list, setList] = useState<StripList | null>(
    state === "teams-list"
      ? "teams"
      : state === "nums-list" || state === "brain-nums"
        ? "nums"
        : null,
  );
  const inBrain = ["brain", "teams", "overflow", "brain-nums", "customer", "stuck"].includes(state);
  const jobs: StripJobs =
    state === "quiet"
      ? { running: 0, waiting: 0, oldest: null, stuck: 0 }
      : state === "big"
        ? { running: 212, waiting: 288, oldest: ago(4), stuck: 1 }
        : state === "stuck"
          ? { running: 1, waiting: 3, oldest: ago(2), stuck: 1 }
          : state === "hq" || state === "teams-list" || state === "nums-list"
            ? { running: 2, waiting: 14, oldest: ago(2), stuck: 1 }
            : { running: 1, waiting: 6, oldest: ago(2), stuck: 0 };
  const live =
    state === "quiet"
      ? undefined
      : inBrain
        ? state === "stuck"
          ? "Okuyucu · Ek protokol 1.pdf okundu: 4 bilgi"
          : "Teklif ekibi · Fiyatı bul · 2/4 adım"
        : "Okuyucu · Ek protokol 1.pdf okundu: 4 bilgi · Örnek Lojistik";
  const teams =
    state === "overflow"
      ? MORE_TEAMS
      : state === "quiet"
        ? [
            team(
              "beyin",
              "Beyin ekibi",
              "idle",
              "Eklenen dosyaları okur, sıralar ve Beyni düzenli tutar.",
            ),
          ]
        : inBrain
          ? THEIR_TEAMS
          : OUR_TEAMS;
  const numbers: StripNumbers =
    state === "big"
      ? { claims: 124449, files: 9329, clashes: 16, todayUsd: money ? 61.2 : undefined }
      : state === "quiet"
        ? { claims: 125, files: 0, clashes: 1 }
        : inBrain
          ? { claims: 228, files: 33, clashes: 3 }
          : { claims: 657, files: 77, clashes: 6, todayUsd: money ? 2.4 : undefined };
  const grown = list !== null;
  return (
    <div className={`relative w-[1200px] border border-grey-2 ${grown ? "mt-[420px]" : ""}`}>
      <StripView
        jobs={jobs}
        live={live}
        teams={teams}
        place={inBrain || state === "quiet" ? LOJISTIK_PLACE : { kind: "hq" }}
        numbers={numbers}
        brains={inBrain || state === "quiet" ? undefined : SAMPLE_BRAINS}
        list={list}
        onList={setList}
        onJobs={() => {}}
        onKeys={state === "customer" ? undefined : () => {}}
        teamHref={(key) => `#ekip-${key}`}
        onGive={() => setList(null)}
      />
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
