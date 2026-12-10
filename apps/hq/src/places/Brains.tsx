// Beyinler: a status line, a track of the six phases as tiles, our own Brain pinned on top of the table, and the other Brains in groups
// by phase. A phase, a letter in the search, "Beni bekleyen" and a sector narrow the rows at once.
// Archived Brains are not listed.

import type { BrainCard, Phase } from "@hq/contracts";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { brainsQuery, useAsked } from "../api/queries.js";
import { NewResearch } from "../research/StartWindow.js";
import { Page } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Field } from "../ui/parts/Field.js";
import { Menu } from "../ui/parts/Menu.js";
import { PageEmpty } from "../ui/parts/PageState.js";
import { colourOf, Swatch } from "../ui/parts/Swatch.js";
import { Tile } from "../ui/parts/Tile.js";
import { Unready } from "../ui/states.js";
import { NeedsMark } from "../waiting/Item.js";
import {
  daysSince,
  lastMove,
  listed,
  type Narrow,
  NO_NARROW,
  narrow,
  sectorsOf,
  waitingOf,
} from "./brains/filters.js";
import { gateWord, groupName, groups, noPhase, OWNER_WORD, track } from "./brains/track.js";
import { NewBrain } from "./NewBrain.js";

const tr = (n: number) => n.toLocaleString("tr-TR");
const dash = "—";

const head = "lbl h-row px-[7px] text-left font-medium text-grey-5 first:pl-pad last:pr-pad";
const cell = "h-10 px-[7px] first:pl-pad last:pr-pad";
const num = `num whitespace-nowrap text-right text-grey-6 ${cell}`;
const COLUMNS = [
  "Şirket",
  "Sektör",
  "Bilgi",
  "Bilinmeyen",
  "Dosya",
  "Sıradaki adım",
  "Son hareket",
  "Sizi bekleyen",
];
const RIGHT = new Set([2, 3, 4]);

/** "N karar bekliyor", the one yellow thing: decisions waiting for me. */
function Needs({ n }: { n: number }) {
  return (
    <span className="num inline-flex items-center gap-1.5 whitespace-nowrap text-grey-6">
      <NeedsMark />
      <b className="font-medium text-paper">{tr(n)}</b> karar bekliyor
    </span>
  );
}

const count = (n: number | undefined) => (n === undefined ? dash : tr(n));

function NextStep({ brain, now }: { brain: BrainCard; now: Date }) {
  const step = brain.next_step;
  const word = step ? gateWord(step.item) : null;
  if (!step || word === null) return <>{dash}</>;
  return (
    <span className="flex items-center gap-2">
      <span className="truncate text-paper">{word}</span>
      {step.owner === "us" && <NeedsMark />}
      <span className="lbl flex-none border border-grey-3 px-1 text-grey-6">
        {OWNER_WORD[step.owner]}
      </span>
      <span className="num flex-none text-grey-5">{tr(daysSince(step.since, now))} gün</span>
    </span>
  );
}

/** One row. Our own Brain is the same row, pinned first, and opens the Map. */
function Row({ brain, now, own = false }: { brain: BrainCard; now: Date; own?: boolean }) {
  const waiting = waitingOf(brain);
  const link = "truncate font-medium outline-none after:absolute after:inset-0";
  return (
    <tr className="relative border-t border-grey-2 -outline-offset-2 outline-paper hover:bg-grey-2 has-[a:focus-visible]:outline-2">
      <td className={`min-w-0 ${cell}`}>
        {/* The whole row opens the Brain. */}
        <span className="flex items-center gap-2.5">
          <Swatch colour={colourOf(brain.id)} />
          {own ? (
            <Link to="/map" className={link}>
              newworker
            </Link>
          ) : (
            <Link to="/brains/$slug" params={{ slug: brain.slug }} className={link}>
              {brain.name}
            </Link>
          )}
        </span>
      </td>
      <td className={`truncate text-grey-5 ${cell}`}>
        {own ? "Kendi Beynimiz" : (brain.sector ?? dash)}
      </td>
      <td className={num}>{tr(brain.claims)}</td>
      <td className={num}>{own ? dash : count(brain.holes)}</td>
      <td className={num}>{count(brain.files)}</td>
      <td className={`min-w-0 ${cell}`}>
        <NextStep brain={brain} now={now} />
      </td>
      <td className={`whitespace-nowrap text-grey-6 ${cell}`}>{lastMove(brain.updated_at, now)}</td>
      <td className={`whitespace-nowrap text-grey-6 ${cell}`}>
        {waiting > 0 ? (
          <span className="inline-flex items-center gap-1.5">
            <NeedsMark />
            <b className="font-medium text-paper">{tr(waiting)}</b> karar
          </span>
        ) : (
          dash
        )}
      </td>
    </tr>
  );
}

function Track({
  brains,
  phase,
  onPhase,
  live = true,
  showWaiting,
}: {
  brains: readonly BrainCard[];
  phase: Narrow["phase"];
  onPhase: (p: Narrow["phase"]) => void;
  /** False on the first day: the tiles are drawn empty and cannot be pressed. */
  live?: boolean;
  showWaiting: boolean;
}) {
  const none = noPhase(brains);
  const toggle = (p: Narrow["phase"]) => onPhase(phase === p ? null : p);
  const note = (n: number) => (showWaiting && n > 0 ? <Needs n={n} /> : undefined);
  return (
    <div className="grid grid-flow-col auto-cols-fr gap-2">
      {track(brains).map((stop) => (
        <Tile
          key={stop.phase}
          code={stop.phase}
          word={stop.word}
          count={stop.count}
          note={note(stop.waiting)}
          pressed={phase === stop.phase}
          disabled={!live}
          onPress={() => toggle(stop.phase)}
        />
      ))}
      {none.count > 0 && (
        <Tile
          word="Aşaması yok"
          count={none.count}
          note={note(none.waiting)}
          pressed={phase === "none"}
          onPress={() => toggle("none")}
        />
      )}
    </div>
  );
}

function Filters({
  total,
  shown,
  by,
  setBy,
  sectors,
  waitingBrains,
  showWaiting,
}: {
  total: number;
  shown: number;
  by: Narrow;
  setBy: (next: Narrow) => void;
  sectors: string[];
  waitingBrains: number;
  showWaiting: boolean;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field
        label="Şirket ara"
        hideLabel
        icon="search"
        example="Şirket ara"
        value={by.query}
        onChange={(query) => setBy({ ...by, query })}
        className="w-[240px]"
      />
      {showWaiting && (
        <Button
          kind="quiet"
          label={`Beni bekleyen · ${tr(waitingBrains)}`}
          pressed={by.needMe}
          onPress={() => setBy({ ...by, needMe: !by.needMe })}
        />
      )}
      {sectors.length > 0 && (
        <Menu
          label={`Sektör: ${by.sector ?? "hepsi"}`}
          items={[
            {
              label: "Hepsi",
              current: by.sector === null,
              onPick: () => setBy({ ...by, sector: null }),
            },
            ...sectors.map((sector) => ({
              label: sector,
              current: by.sector === sector,
              onPick: () => setBy({ ...by, sector }),
            })),
          ]}
        />
      )}
      <span className="num pb-1.5 text-grey-5">
        {tr(shown)} / {tr(total)} Beyin
      </span>
    </div>
  );
}

function Table({
  brains,
  own,
  now,
  searching,
}: {
  brains: readonly BrainCard[];
  own: BrainCard | undefined;
  now: Date;
  /** While a search is typed, a folded group still shows its matches. */
  searching: boolean;
}) {
  const [folded, setFolded] = useState<ReadonlySet<Phase | null>>(new Set());
  const fold = (phase: Phase | null) => {
    const next = new Set(folded);
    if (!next.delete(phase)) next.add(phase);
    setFolded(next);
  };
  return (
    <div className="overflow-x-auto border border-grey-2 bg-night">
      <table className="w-full min-w-[1120px] table-fixed">
        <colgroup>
          <col className="w-[18%]" />
          <col className="w-[10%]" />
          <col className="w-[72px]" />
          <col className="w-[96px]" />
          <col className="w-[72px]" />
          <col className="w-[26%]" />
          <col className="w-[112px]" />
          <col className="w-[120px]" />
        </colgroup>
        <thead>
          <tr>
            {COLUMNS.map((name, i) => (
              <th key={name} scope="col" className={`${head} ${RIGHT.has(i) ? "text-right" : ""}`}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        {own && (
          <tbody>
            <Row brain={own} now={now} own />
          </tbody>
        )}
        {groups(brains).map((group) => {
          const closed = folded.has(group.phase) && !searching;
          return (
            <tbody key={group.phase ?? "none"}>
              <tr className="border-t border-grey-2 bg-grey-1">
                <th
                  scope="rowgroup"
                  colSpan={COLUMNS.length}
                  className="h-10 px-pad text-left font-normal"
                >
                  <span className="flex items-center justify-between gap-4">
                    <Button
                      kind="quiet"
                      size="S"
                      icon={closed ? "chevron" : "down"}
                      label={`${groupName(group.phase)} ${tr(group.brains.length)} Beyin`}
                      expanded={!closed}
                      onPress={() => fold(group.phase)}
                      className="w-auto border-transparent"
                    />
                    {group.waiting > 0 && <Needs n={group.waiting} />}
                  </span>
                </th>
              </tr>
              {!closed &&
                group.brains.map((brain) => <Row key={brain.id} brain={brain} now={now} />)}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

const route = getRouteApi("/brains");

/** `now` as it is, moved on every minute so bugün, dün and "N gün" stay right. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function Brains() {
  const asked = useAsked(brainsQuery);
  const search = route.useSearch();
  const navigate = useNavigate();
  const [by, setBy] = useState<Narrow>(NO_NARROW);
  const now = useNow();
  const all = asked.data?.brains;
  const own = all?.find((b) => b.kind === "own");
  const others = useMemo(() => (all ? listed(all) : undefined), [all]);

  let body: ReactNode;
  let status: ReactNode = null;
  if (others === undefined) body = <Unready asked={asked} />;
  else if (own === undefined && others.length === 0)
    body = (
      <p className="leading-normal text-grey-6">
        Henüz Beyin yok. Eklediğiniz Beyinler burada görünür.
      </p>
    );
  else {
    const shown = narrow(others, by);
    const everyone = own ? [own, ...others] : others;
    // A card that never sends `waiting` has nothing to count: the button and the marks stay away.
    const showWaiting = everyone.some((b) => b.waiting !== undefined);
    const companies = others.filter((b) => b.kind === "company");
    const waitingCompanies = companies.filter((b) => waitingOf(b) > 0).length;
    if (companies.length > 0)
      status = (
        <p className="num text-grey-6">
          {tr(companies.length)} şirket yolda.
          {showWaiting &&
            waitingCompanies > 0 &&
            ` ${tr(waitingCompanies)} tanesi kararınızı bekliyor.`}
        </p>
      );
    body = (
      <>
        <Track
          brains={others}
          phase={by.phase}
          onPhase={(phase) => setBy({ ...by, phase })}
          live={others.length > 0}
          showWaiting={showWaiting}
        />
        {others.length === 0 ? (
          <>
            <PageEmpty
              line="Henüz başka Beyin yok."
              action={
                <Button
                  kind="main"
                  label="İlk şirketi araştır"
                  onPress={() => void navigate({ to: "/brains", search: { arastir: 1 } })}
                />
              }
            />
            {own && <Table brains={[]} own={own} now={now} searching={false} />}
          </>
        ) : (
          <>
            <Filters
              total={others.length}
              shown={shown.length}
              by={by}
              setBy={setBy}
              sectors={sectorsOf(others)}
              waitingBrains={everyone.filter((b) => waitingOf(b) > 0).length}
              showWaiting={showWaiting}
            />
            {shown.length === 0 ? (
              <>
                {own && <Table brains={[]} own={own} now={now} searching={false} />}
                <PageEmpty
                  line="Bu süzgece uyan Beyin yok."
                  action={<Button label="Süzgeci temizle" onPress={() => setBy(NO_NARROW)} />}
                />
              </>
            ) : (
              <Table brains={shown} own={own} now={now} searching={by.query.trim() !== ""} />
            )}
          </>
        )}
      </>
    );
  }

  return (
    <Page
      wide
      title="Beyinler"
      action={
        <div className="flex items-center gap-2">
          <NewResearch startOpen={search.arastir === 1} />
          <NewBrain startOpen={search.yeni === 1} />
        </div>
      }
    >
      {status}
      {body}
    </Page>
  );
}
