// The windows about one stage on our side: another day, an approval, giving it up, and a stage that is not published yet.
// Each writes a draft. The customer is asked when it is published.

import type { HubStage } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { Pick } from "../../ui/parts/Pick.js";
import { planQuery, stageQuery } from "../api.js";
import { monthFrom, weeksOf } from "../Calendar.js";
import { addDays, dayNumber, daysBetween, fullDay, monthOf, yearOf } from "../dates.js";
import { useHubNav } from "../nav.js";
import { Named } from "../People.js";
import { isClosed } from "../stages.js";
import type { Inside } from "../Windows.js";
import { Leaf, Part, Quiet, useFrame } from "../windows/bits.js";
import { Foot } from "../windows/MeetingWindow.js";
import { StageView } from "../windows/StageWindow.js";
import { W } from "../words.js";
import { useDrafts, useOursAct } from "./api.js";
import { dayFrom, written } from "./days.js";
import { changesOf, madeWhole, planOver, stageOverWhole } from "./drafts.js";
import { Edit } from "./Edit.js";
import { Body, FOOT, InFoot, useDone, Wrong } from "./inside.js";
import { O } from "./words.js";

/** The stage a window is about, by its id: one of the plan, or one that is only a draft. */
function useStage(id: string): HubStage | null {
  const { data: plan } = useQuery(planQuery);
  const no = plan?.products.flatMap((one) => one.stages).find((one) => one.id === id)?.no;
  const { data: stage } = useQuery({
    ...stageQuery(no ?? 0),
    enabled: no !== undefined,
    select: stageOverWhole,
  });
  return no === undefined ? madeWhole(plan, id) : (stage ?? null);
}

// ---------- another day ----------

/** `about`: the stage, and the day a mark was taken to ("<id>-2027-01-14"). */
export function DayWindow({ about }: { about: string }) {
  const stage = useStage(about.slice(0, 36));
  return stage && <Day key={about} stage={stage} first={about.slice(37)} />;
}

function Day({ stage, first }: { stage: HubStage; first: string }) {
  const { today } = useFrame();
  const drafts = useDrafts();
  const done = useDone();
  const act = useOursAct("edit");
  const made = stage.no === 0;
  const draft = changesOf(drafts, "stage_date").find((one) => one.change.stage_id === stage.id);
  const start = first || stage.asked_date || stage.date;
  const [said, setSaid] = useState(written(start, today));
  const [why, setWhy] = useState(draft?.change.reason ?? "");
  const day = dayFrom(said, today);
  const past = day !== null && day < today;
  const same = day === stage.date;
  // Back on the agreed day nothing is asked, and what was going to be asked is not.
  const ready =
    day !== null && !past && (made ? !same : same ? draft !== undefined : why.trim() !== "");
  const send = () => {
    if (!ready || day === null) return;
    const body = made
      ? { object: "stage" as const, id: stage.id, change: { day } }
      : {
          object: "stage_date" as const,
          change: { stage_id: stage.id, day, reason: why.trim() || (draft?.change.reason ?? "-") },
        };
    act.mutate(body, { taken: done });
  };
  // Come with its day (a mark was dragged): what is left to write is why.
  const form = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!first) return;
    const at = requestAnimationFrame(() => form.current?.querySelectorAll("input")[1]?.focus());
    return () => cancelAnimationFrame(at);
  }, [first]);
  const apart = day ? daysBetween(stage.date, day) : 0;
  return (
    <div ref={form}>
      <Body>
        <div className="flex items-center gap-4">
          <Leaf day={stage.date} look="quiet" />
          <ArrowRight aria-hidden="true" size={20} strokeWidth={1.6} className="text-grey-5" />
          {day ? (
            <Leaf day={day} look={made || same ? "plain" : "wait"} />
          ) : (
            <Quiet>{O.badDay}</Quiet>
          )}
          {day && !same && (
            <span className="grid">
              <span className="font-medium">{fullDay(day)}</span>
              <span className="text-grey-5">{apart > 0 ? W.later(apart) : W.earlier(-apart)}</span>
            </span>
          )}
        </div>
        <Field
          label={O.day}
          value={said}
          onChange={setSaid}
          onSend={send}
          keepOnEsc
          error={past ? O.passedDay : undefined}
        />
        {!made && !same && (
          <Field label={O.why} value={why} onChange={setWhy} onSend={send} max={1000} keepOnEsc />
        )}
        <Month day={day ?? start} today={today} onPick={(next) => setSaid(written(next, today))} />
      </Body>
      <InFoot>
        <Foot sum={act.error ? <Wrong error={act.error} /> : made ? null : O.askedWhenPublished}>
          <Button label={W.giveUp} onPress={done} />
          <Button
            kind="main"
            label={made || same ? O.save : O.askThem}
            closed={!ready}
            loading={act.isPending}
            onPress={send}
          />
        </Foot>
      </InFoot>
    </div>
  );
}

/** A month to pick a day from. The arrow keys go from day to day. */
function Month({
  day,
  today,
  onPick,
}: {
  day: string;
  today: string;
  onPick: (day: string) => void;
}) {
  const [month, setMonth] = useState(day.slice(0, 7));
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => setMonth(day.slice(0, 7)), [day]);
  const by: Record<string, number> = {
    ...{ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 },
  };
  const keys = (event: KeyboardEvent) => {
    const n = by[event.key];
    if (n === undefined) return;
    event.preventDefault();
    const next = addDays(day, n);
    if (next < today) return;
    onPick(next);
    requestAnimationFrame(() =>
      grid.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.focus(),
    );
  };
  const held = day.startsWith(month)
    ? day
    : weeksOf(month)
        .flat()
        .find((one) => one && one >= today);
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between">
        <span aria-live="polite" className="font-medium">
          {monthOf(`${month}-01`)} {yearOf(`${month}-01`)}
        </span>
        <span className="flex gap-1">
          <Button
            {...{ kind: "icon", glyph: ChevronLeft, label: W.prevMonth }}
            onPress={() => setMonth(monthFrom(month, -1))}
          />
          <Button
            {...{ kind: "icon", glyph: ChevronRight, label: W.nextMonth }}
            onPress={() => setMonth(monthFrom(month, 1))}
          />
        </span>
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the days in it are the buttons. */}
      <div ref={grid} onKeyDown={keys} className="grid grid-cols-7 gap-1">
        {W.weekdays.map((one) => (
          <span key={one.long} aria-hidden="true" className="text-center text-grey-5">
            {one.short}
          </span>
        ))}
        {weeksOf(month).flatMap((week, i) =>
          week.map((one, j) =>
            one ? (
              <Pick
                key={one}
                on={one === day}
                label={fullDay(one)}
                closed={one < today}
                tab={one === held ? 0 : -1}
                onPress={() => onPick(one)}
                className="h-8 justify-center"
              >
                <span className="num">{dayNumber(one)}</span>
              </Pick>
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: an empty place has nothing but its place.
              <span key={`${i}.${j}`} />
            ),
          ),
        )}
      </div>
    </div>
  );
}

// ---------- an approval ----------

const lastOf = (stage: HubStage) => stage.tests.map((one) => ({ one, last: one.results.at(-1) }));

export function ApprovalWindow({ about }: { about: string }) {
  const stage = useStage(about);
  const done = useDone();
  const act = useOursAct("edit");
  if (!stage) return null;
  const tests = lastOf(stage);
  const failed = tests.filter(({ last }) => last && !last.passed).length;
  const left = tests.filter(({ last }) => !last).length;
  return (
    <>
      <Body>
        <Part name={O.handedOver}>
          {stage.deliveries.length === 0 ? (
            <Quiet>{W.noDeliveries}</Quiet>
          ) : (
            <ul className="divide-y divide-grey-2 border-y border-grey-2">
              {stage.deliveries.map((one) => (
                <li key={one.id} className="flex justify-between gap-4 py-2">
                  <span className="min-w-0">{one.name}</span>
                  <span className={one.state === "ready" ? "text-(--nw-good-word)" : "text-grey-5"}>
                    {W.deliveryState[one.state]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Part>
        {tests.length > 0 && (
          <Part name={O.lastTests}>
            <ul className="divide-y divide-grey-2 border-y border-grey-2">
              {tests.map(({ one, last }) => (
                <li key={one.id} className="flex justify-between gap-4 py-2">
                  <span className="min-w-0">{one.sentence}</span>
                  <span
                    className={`flex-none ${!last ? "text-grey-5" : last.passed ? "text-(--nw-good-word)" : "text-(--nw-late-word)"}`}
                  >
                    {!last ? W.notTried : last.passed ? W.passed : W.failedTest}
                  </span>
                </li>
              ))}
            </ul>
            {failed > 0 && <p className="text-(--nw-late-word)">{O.testFailed(failed)}</p>}
            {left > 0 && <p className="text-grey-6">{O.testsLeft(left)}</p>}
          </Part>
        )}
        <Part name={W.approver}>
          {!stage.approver && <p className="text-(--nw-late-word)">{O.noApprover}</p>}
          <span>
            <Edit what={{ of: "stage", row: stage, field: "approver" }}>
              {stage.approver && <Named person={stage.approver} />}
            </Edit>
          </span>
        </Part>
      </Body>
      <InFoot>
        <Foot sum={act.error ? <Wrong error={act.error} /> : O.askedWhenPublished}>
          <Button label={W.giveUp} onPress={done} />
          <Button
            kind="main"
            label={O.askThem}
            closed={!stage.approver}
            loading={act.isPending}
            onPress={() =>
              act.mutate({ object: "approval", change: { stage_id: stage.id } }, { taken: done })
            }
          />
        </Foot>
      </InFoot>
    </>
  );
}

// ---------- giving it up ----------

export function DropWindow({ about }: { about: string }) {
  const stage = useStage(about);
  return stage && <Drop stage={stage} />;
}
function Drop({ stage }: { stage: HubStage }) {
  const done = useDone();
  const act = useOursAct("edit");
  const [why, setWhy] = useState(stage.dropped_reason ?? "");
  const send = () => {
    const reason = why.trim();
    if (!reason) return;
    act.mutate(
      { object: "stage", id: stage.id, change: { state: "dropped", reason } },
      { taken: done },
    );
  };
  return (
    <>
      <Body>
        <Field label={O.why} value={why} onChange={setWhy} onSend={send} max={1000} keepOnEsc />
      </Body>
      <InFoot>
        <Foot sum={<Wrong error={act.error} />}>
          <Button label={W.giveUp} onPress={done} />
          <Button
            {...{ kind: "main", label: O.drop, closed: !why.trim(), loading: act.isPending }}
            onPress={send}
          />
        </Foot>
      </InFoot>
    </>
  );
}

// ---------- the window of a stage ----------

/** One that is not published yet has the same window as the others. */
export function MadeWindow({ about }: { about: string }) {
  const stage = useStage(about);
  if (!stage) return <Body>{W.gone}</Body>;
  return (
    <>
      <StageView stage={stage} />
      <InFoot>
        <MadeFoot stage={stage} />
      </InFoot>
    </>
  );
}
function MadeFoot({ stage }: { stage: HubStage }) {
  const back = useOursAct("take_back");
  const done = useDone();
  return (
    <Foot sum={back.error ? <Wrong error={back.error} /> : O.unpublished}>
      <Button
        label={O.remove}
        loading={back.isPending}
        onPress={() => back.mutate({ drafts: [stage.id] }, { taken: done })}
      />
    </Foot>
  );
}

/** What we do with a stage: ask for its approval or another day, or take back what was asked. */
/** Three of them stand beside each other on a phone. */
const tight = { className: "max-rail:px-2" };
export function StageFoot({ stage }: { stage: HubStage }) {
  const nav = useHubNav();
  const drafts = useDrafts();
  const edit = useOursAct("edit");
  const back = useOursAct("take_back");
  // As the customer has it: what is asked there is taken back by a draft, what is only a draft goes.
  const { data: there } = useQuery(stageQuery(stage.no));
  if (!there || isClosed(there)) return null;
  const about = stage.id;
  const mine = drafts.filter((one) => one.stage === stage.no);
  const question = (object: "approval" | "stage_date") => {
    const all = changesOf(mine, object);
    const open =
      object === "approval"
        ? there.approvals.find((one) => one.answer === null)
        : there.dates.find((one) => one.state === "asked");
    const asking = all.find((one) => one.object_id === null);
    const taken = all.find((one) => one.object_id !== null);
    return {
      waits: asking !== undefined || (open !== undefined && !taken),
      /** Asked by us already and taken back in a draft only: asking again is leaving it as it is. */
      again: taken && !asking ? () => back.mutate({ drafts: [taken.id] }) : null,
      stop: () => {
        if (asking) back.mutate({ drafts: [asking.id] });
        else if (open) edit.mutate({ object, id: open.id, change: { taken_back: true } });
      },
    };
  };
  const approval = question("approval");
  const day = question("stage_date");
  const error = edit.error ?? back.error;
  const busy = edit.isPending || back.isPending;
  const open = (name: string) => () => nav.open({ kind: "ours", name, about });
  return (
    <Foot sum={error ? <Wrong error={error} /> : mine.length > 0 ? O.unpublished : null}>
      {day.waits && <Button {...tight} label={O.dayBack} closed={busy} onPress={day.stop} />}
      <Button {...tight} label={O.newDay} onPress={open("tarih")} />
      {approval.waits ? (
        <Button {...tight} label={O.approvalBack} closed={busy} onPress={approval.stop} />
      ) : (
        <Button
          {...tight}
          kind="main"
          label={O.askApproval}
          closed={busy}
          onPress={approval.again ?? open("onay")}
        />
      )}
    </Foot>
  );
}

const SMALL = { w: 480, h: "auto" } as const;
const LARGE = { w: 1120, h: "auto", wl: 1240 } as const;
/** The window of ours that is about a stage, by its name in the address. */
export function useStageWindow(name: string | null, about: string | null): Inside | null {
  const plan = useQuery({ ...planQuery, enabled: name !== null, select: planOver }).data;
  const id = about?.slice(0, 36);
  const stage = plan?.products.flatMap((one) => one.stages).find((one) => one.id === id);
  if (name === null || !about) return null;
  const shown = { sub: stage?.name, foot: FOOT, now: stage ? "read" : "reading" };
  const small = { ...shown, size: SMALL, focus: "field" as const };
  if (name === "tarih") return { ...small, title: O.newDay, body: <DayWindow about={about} /> };
  if (name === "onay")
    return {
      ...{ ...small, focus: "window", title: O.askApproval },
      body: <ApprovalWindow about={about} />,
    };
  if (name === "vazgec") return { ...small, title: O.drop, body: <DropWindow about={about} /> };
  if (name === "asama")
    return {
      ...{ ...shown, sub: undefined, size: LARGE, focus: "window" },
      title: stage?.name ?? W.stage,
      body: <MadeWindow about={about} />,
    };
  return null;
}
