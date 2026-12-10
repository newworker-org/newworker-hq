// Beyinler: our own Brain on its own row, a track of the six phases, and the other Brains in groups
// by phase. A phase, a letter in the search, "Beni bekleyen" and a sector narrow the rows at once.
// Archived Brains are not listed.

import type { BrainCard, Phase } from "@hq/contracts";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useMemo, useState } from "react";
import { brainsQuery, useAsked } from "../api/queries.js";
import { NewResearch } from "../research/StartWindow.js";
import { Page } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Field } from "../ui/parts/Field.js";
import { Menu } from "../ui/parts/Menu.js";
import { colourOf, Swatch } from "../ui/parts/Swatch.js";
import { Unready } from "../ui/states.js";
import { NeedsMark } from "../waiting/Item.js";
import {
  daysSince,
  lastMove,
  listed,
  NO_NARROW,
  narrow,
  sectorsOf,
  waitingOf,
} from "./brains/filters.js";
import { gateWord, groupName, groups, OWNER_WORD, track } from "./brains/track.js";
import { NewBrain } from "./NewBrain.js";

const tr = (n: number) => n.toLocaleString("tr-TR");
const dash = "—";

const head = "lbl h-row px-[7px] text-left font-medium text-grey-5 first:pl-pad last:pr-pad";
const cell = "h-10 px-[7px] first:pl-pad last:pr-pad";
const num = `num whitespace-nowrap text-right text-grey-6 ${cell}`;
const COLUMNS = [
  "Şirket",
  "Sıradaki adım",
  "Bilgi",
  "Bilinmeyen",
  "Dosya",
  "Son hareket",
  "Sizi bekleyen",
];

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
    <span className="flex items-baseline gap-2">
      <span className="truncate text-paper">{word}</span>
      <span className="lbl flex-none border border-grey-3 px-1 text-grey-6">
        {OWNER_WORD[step.owner]}
      </span>
      <span className="num flex-none text-grey-5">{tr(daysSince(step.since, now))} gün</span>
    </span>
  );
}

function Row({ brain, now }: { brain: BrainCard; now: Date }) {
  const waiting = waitingOf(brain);
  return (
    <tr className="relative border-t border-grey-2 -outline-offset-2 outline-paper hover:bg-grey-2 has-[a:focus-visible]:outline-2">
      <td className={`min-w-0 ${cell}`}>
        {/* The whole row opens the Brain. */}
        <span className="flex items-center gap-2.5">
          <Swatch colour={colourOf(brain.id)} />
          <Link
            to="/brains/$slug"
            params={{ slug: brain.slug }}
            className="truncate font-medium outline-none after:absolute after:inset-0"
          >
            {brain.name}
          </Link>
          {brain.sector && <span className="truncate text-grey-5">{brain.sector}</span>}
        </span>
      </td>
      <td className={`min-w-0 ${cell}`}>
        <NextStep brain={brain} now={now} />
      </td>
      <td className={num}>{tr(brain.claims)}</td>
      <td className={num}>{count(brain.holes)}</td>
      <td className={num}>{count(brain.files)}</td>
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

function Own({ brain, now }: { brain: BrainCard; now: Date }) {
  return (
    <div className="relative flex h-12 items-center gap-6 border border-grey-2 bg-night px-pad -outline-offset-2 outline-paper hover:bg-grey-2 has-[a:focus-visible]:outline-2">
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <Swatch colour={colourOf(brain.id)} />
        <Link to="/map" className="truncate font-medium outline-none after:absolute after:inset-0">
          newworker
        </Link>
        <span className="truncate text-grey-5">Kendi Beynimiz</span>
      </span>
      <span className="num text-grey-6">{tr(brain.claims)} bilgi</span>
      <span className="num text-grey-6">{count(brain.files)} dosya</span>
      <span className="text-grey-6">{lastMove(brain.updated_at, now)}</span>
    </div>
  );
}

function Track({
  brains,
  phase,
  onPhase,
}: {
  brains: readonly BrainCard[];
  phase: Phase | null;
  onPhase: (p: Phase | null) => void;
}) {
  return (
    <div className="grid grid-cols-6 border border-grey-2 bg-night">
      {track(brains).map((stop) => (
        <div
          key={stop.phase}
          className="grid content-start gap-1 border-l border-grey-2 p-2 first:border-l-0"
        >
          <Button
            kind="quiet"
            size="S"
            label={`${stop.phase} ${stop.word} ${tr(stop.count)}`}
            onPress={() => onPhase(phase === stop.phase ? null : stop.phase)}
            className={`w-full ${phase === stop.phase ? "border-paper bg-grey-2 text-paper" : ""}`}
          />
          {stop.waiting > 0 && <Needs n={stop.waiting} />}
        </div>
      ))}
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
}: {
  total: number;
  shown: number;
  by: typeof NO_NARROW;
  setBy: (next: typeof NO_NARROW) => void;
  sectors: string[];
  waitingBrains: number;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field
        label="Şirket ara"
        example="Şirket ara"
        value={by.query}
        onChange={(query) => setBy({ ...by, query })}
        className="w-[240px]"
      />
      <Button
        kind="quiet"
        label={`Beni bekleyen · ${tr(waitingBrains)}`}
        onPress={() => setBy({ ...by, needMe: !by.needMe })}
        className={by.needMe ? "border-paper bg-grey-2 text-paper" : ""}
      />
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
      <span className="num pb-1.5 text-grey-5">
        {tr(shown)} / {tr(total)} Beyin
      </span>
    </div>
  );
}

function Table({ brains, now }: { brains: readonly BrainCard[]; now: Date }) {
  const [folded, setFolded] = useState<ReadonlySet<Phase | null>>(new Set());
  const fold = (phase: Phase | null) => {
    const next = new Set(folded);
    if (!next.delete(phase)) next.add(phase);
    setFolded(next);
  };
  return (
    <div className="overflow-x-auto border border-grey-2 bg-night">
      <table className="w-full min-w-[960px] table-fixed">
        <colgroup>
          <col className="w-[24%]" />
          <col className="w-[28%]" />
          <col className="w-[72px]" />
          <col className="w-[96px]" />
          <col className="w-[72px]" />
          <col className="w-[112px]" />
          <col className="w-[104px]" />
        </colgroup>
        <thead>
          <tr>
            {COLUMNS.map((name, i) => (
              <th
                key={name}
                scope="col"
                className={`${head} ${i >= 2 && i <= 4 ? "text-right" : ""}`}
              >
                {name}
              </th>
            ))}
          </tr>
        </thead>
        {groups(brains).map((group) => {
          const closed = folded.has(group.phase);
          return (
            <tbody key={group.phase ?? "none"}>
              <tr className="border-t border-grey-2 bg-grey-1">
                <th scope="rowgroup" colSpan={7} className="h-10 px-pad text-left font-normal">
                  <span className="flex items-center justify-between gap-4">
                    <Button
                      kind="quiet"
                      size="S"
                      icon={closed ? "chevron" : "down"}
                      label={`${groupName(group.phase)} ${tr(group.brains.length)} Beyin`}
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

/** The first day: no Brain but our own. */
function FirstDay() {
  const navigate = useNavigate();
  return (
    <div className="flex h-24 items-center justify-center border border-grey-2 bg-night">
      <Button
        kind="main"
        label="İlk şirketi araştır"
        onPress={() => void navigate({ to: "/brains", search: { arastir: 1 } })}
      />
    </div>
  );
}

const route = getRouteApi("/brains");

export function Brains() {
  const asked = useAsked(brainsQuery);
  const search = route.useSearch();
  const [by, setBy] = useState(NO_NARROW);
  const now = useMemo(() => new Date(), []);
  const all = asked.data?.brains;
  const own = all?.find((b) => b.kind === "own");
  const others = useMemo(() => (all ? listed(all) : undefined), [all]);

  let body: ReactNode;
  if (others === undefined) body = <Unready asked={asked} />;
  else if (own === undefined && others.length === 0)
    body = (
      <p className="leading-normal text-grey-6">
        Henüz Beyin yok. Eklediğiniz Beyinler burada görünür.
      </p>
    );
  else {
    const shown = narrow(others, by);
    body = (
      <>
        {own && <Own brain={own} now={now} />}
        {others.length === 0 ? (
          <FirstDay />
        ) : (
          <>
            <Track brains={others} phase={by.phase} onPhase={(phase) => setBy({ ...by, phase })} />
            <Filters
              total={others.length}
              shown={shown.length}
              by={by}
              setBy={setBy}
              sectors={sectorsOf(others)}
              waitingBrains={others.filter((b) => waitingOf(b) > 0).length}
            />
            {shown.length === 0 ? (
              <p className="leading-normal text-grey-6">Bu süzgece uyan Beyin yok.</p>
            ) : (
              <Table brains={shown} now={now} />
            )}
          </>
        )}
      </>
    );
  }

  return (
    <Page
      title="Beyinler"
      action={
        <div className="flex items-center gap-2">
          <NewResearch startOpen={search.arastir === 1} />
          <NewBrain startOpen={search.yeni === 1} />
        </div>
      }
    >
      {body}
    </Page>
  );
}
