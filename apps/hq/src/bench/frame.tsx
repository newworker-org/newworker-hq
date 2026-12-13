// The frame's rows on the bench (design/README.md 11.1): the bar per seat and place, the Brain line
// in six colours, the strip, the drop layer and the Ekle window. Static samples drawn from the
// parts; the real frame is task 4.3.

import { useState } from "react";
import {
  type StripBrain,
  type StripJobs,
  type StripList,
  type StripNumbers,
  type StripPlace,
  StripView,
} from "../shell/Strip.js";
import type { StripTeam } from "../shell/teams.js";
import { Mark } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Count } from "../ui/parts/Chip.js";
import { Picker } from "../ui/parts/Picker.js";
import { type Colour, LINE_BG, Swatch } from "../ui/parts/Swatch.js";
import { Tabs } from "../ui/parts/Tabs.js";
import { FlowSample } from "./flows.js";
import { RECENT, type Seat, sampleBrains, TABS_BRAIN, TABS_HOUSE } from "./samples.js";

export type Place = "house" | "ours" | "public" | "biz" | "onlar" | "person" | "guest";

const BRAINS = sampleBrains(30);
/** Tabs a Brain may grow later, to show the row overflowing into "Daha ⌄". */
const EXTRA_TABS = [
  { label: "Örnek Sekme 1", href: "#ek-1" },
  { label: "Örnek Sekme 2", href: "#ek-2" },
  { label: "Örnek Sekme 3", href: "#ek-3" },
];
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
  width = 1536,
  scale = "",
  overflow = false,
  lock = false,
}: {
  place: Place;
  seat: Seat;
  width?: 1536 | 2570;
  /** A [zoom:…] class: the whole bar, made smaller to fit the bench's box. */
  scale?: string;
  /** More tabs than fit: the last ones go into "Daha ⌄". */
  overflow?: boolean;
  lock?: boolean;
}) {
  const customerSeat = seat !== "ours" || place === "person";
  const guest = seat === "guest" || place === "guest";
  const inBrain = place !== "house" && !guest;
  const brain = place === "ours" ? HQ : LOJISTIK;
  const colour = place === "ours" || place === "house" ? undefined : brain.colour;
  return (
    <div
      className={`${width === 2570 ? "w-[2570px]" : "w-[1536px]"} ${scale} border border-grey-2`}
    >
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
            items={
              overflow
                ? [...(place === "house" ? TABS_HOUSE : TABS_BRAIN), ...EXTRA_TABS]
                : place === "house"
                  ? TABS_HOUSE.slice(0, seat === "ours" ? 4 : 3)
                  : TABS_BRAIN
            }
            value={place === "house" ? "#bugun" : "#harita"}
            fit={overflow ? (place === "house" ? TABS_HOUSE : TABS_BRAIN).length - 1 : undefined}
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
