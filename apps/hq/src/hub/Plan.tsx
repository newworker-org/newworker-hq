// Plan: all products on one line of time, then each product with its stages, then the open tasks of both sides. One
// product can be picked alone; the address keeps it (?urun=newshift).

import type { HubPlan, HubStageShort, HubTask } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { H1 } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Pick } from "../ui/parts/Pick.js";
import { stageWindow } from "./address.js";
import { planQuery } from "./api.js";
import { dayMonth, daysBetween, howFar, placeInTime } from "./dates.js";
import { usePageTitle } from "./Frame.js";
import { Mark } from "./Mark.js";
import { useNarrow } from "./narrow.js";
import { useHere, useHubNav } from "./nav.js";
import { nameOf } from "./People.js";
import { ProductName } from "./ProductName.js";
import { StageTag } from "./StageTag.js";
import { dayOf, isClosed, isLate, isSoon, lookOf } from "./stages.js";
import { Tasks } from "./Tasks.js";
import { Timeline } from "./Timeline.js";
import { Edit, useTools } from "./tools.js";
import { WinLink } from "./WinLink.js";
import { Part, Quiet, Reading, useFrame } from "./windows/bits.js";
import { W } from "./words.js";

type Product = HubPlan["products"][number];
type Stage = Product["stages"][number];

export function Plan() {
  usePageTitle(W.tabs.plan);
  const { today } = useFrame();
  const { urun } = useHere();
  const nav = useHubNav();
  const narrow = useNarrow();
  const tools = useTools();
  const query = useQuery({ ...planQuery, select: tools?.over.plan });
  const all = query.data?.products ?? [];
  const keys = [...new Set(all.map((one) => one.product))];
  const alone = urun !== undefined && keys.includes(urun) ? urun : undefined;
  const products = alone ? all.filter((one) => one.product === alone) : all;
  const headed = products.find((one) => alone !== undefined || !isFinished(one));
  return (
    <div className="grid gap-6 px-4.5 py-6 max-rail:gap-5 max-rail:p-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <H1 className="text-title outline-none">{W.tabs.plan}</H1>
        {query.data && <Glance products={products} today={today} />}
        {keys.length > 1 && (
          // biome-ignore lint/a11y/useSemanticElements: on and off buttons, one of them is on.
          <div role="group" aria-label={W.product} className="flex flex-wrap gap-1.5 rail:ml-auto">
            <Pick
              on={!alone}
              label={W.toAllStages}
              onPress={() => nav.pick(undefined)}
              className="h-9 px-3"
            >
              {W.toAllStages}
            </Pick>
            {keys.map((key) => (
              <Pick
                key={key}
                on={alone === key}
                label={key}
                onPress={() => nav.pick(key)}
                className="h-9 px-3"
              >
                <ProductName product={key} />
              </Pick>
            ))}
          </div>
        )}
      </div>
      {!query.data ? (
        <Reading query={query} blocks={["h-60 w-full", "h-60 w-full"]} />
      ) : (
        <>
          {products.length === 0 && <Quiet>{W.noPlan}</Quiet>}
          {/* On a phone the stages below say the same as a list. */}
          {products.length > 0 && !narrow && (
            <div className="border border-grey-2 bg-grey-1 px-5 pt-3 pb-1">
              <Timeline products={products} today={today} />
            </div>
          )}
          <div className="grid gap-9">
            {products.map((one) => (
              <ProductStages
                heads={one === headed}
                key={`${one.id}${alone}`}
                product={one}
                today={today}
                whole={alone !== undefined}
              />
            ))}
          </div>
          <OpenTasks tasks={query.data.tasks} />
        </>
      )}
    </div>
  );
}

/** What is late, what waits and what comes within two weeks, in numbers. What there is none of is not said. */
function Glance({ products, today }: { products: Product[]; today: string }) {
  const stages = products.flatMap((one) => one.stages);
  const wait = stages.filter((one) => lookOf(one, today) === "wait").length;
  const late = stages.filter((one) => isLate(one, today)).length;
  const soon = stages.filter((one) => isSoon(one, today)).length;
  return (
    <p className="flex flex-wrap gap-2">
      {late > 0 && (
        <span className="bg-(--nw-late-soft) px-2 py-0.5 text-(--nw-late-word)">
          {W.look.late(late)}
        </span>
      )}
      {wait > 0 && (
        <span className="bg-(--nw-wait-soft) px-2 py-0.5 text-(--nw-wait-word)">
          {W.look.wait(wait)}
        </span>
      )}
      {soon > 0 && <span className="bg-grey-2 px-2 py-0.5">{W.look.soon(soon)}</span>}
    </p>
  );
}

const isFinished = (p: Product) => p.stages.length > 0 && p.stages.every(isClosed);

/** One product. Its finished stages are one line until they are asked for: the line of time shows them already. */
function ProductStages({
  product: p,
  today,
  whole,
  heads,
}: {
  product: Product;
  today: string;
  whole: boolean;
  /** It is the first with its rows open: the names of the columns stand above them. */
  heads: boolean;
}) {
  const tools = useTools();
  const finished = isFinished(p);
  const done = p.stages.filter((one) => one.state === "done").length;
  const [open, setOpen] = useState(whole && finished);
  const fold = done > 0 && (
    <Button
      icon={open ? "down" : "chevron"}
      label={W.stagesFinished(done)}
      expanded={open}
      onPress={() => setOpen(!open)}
    />
  );
  const edge = `border-t ${fold && !finished ? "border-grey-2" : "border-grey-3"}`;
  const row = (stage: Stage) => <StageRow stage={stage} product={p.product} today={today} />;
  const shown = open ? p.stages : p.stages.filter((one) => one.state !== "done");
  return (
    <section aria-label={p.product} className="grid gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <h2 className="text-head">
          <ProductName product={p.product} />
        </h2>
        {p.line && <span className="text-grey-6">{p.line}</span>}
        <span className="flex items-center gap-4 text-grey-6 rail:ml-auto">
          {p.end && (
            <span className={finished ? "text-(--nw-good-word)" : ""}>
              {finished ? dayMonth(p.end) : W.ends(dayMonth(p.end))}
            </span>
          )}
          {finished && fold}
        </span>
      </div>
      {(open || !finished) && (tools || p.stages.length > 0) && (
        <div>
          {heads && <Heads />}
          {fold && !finished && (
            <div className="flex items-center gap-x-4 border-t border-grey-3 px-2 py-2">
              <Mark look="done" n={0} product={p.product} />
              {fold}
            </div>
          )}
          {tools ? (
            <tools.Stages product={p} shown={shown} className={edge} row={row} />
          ) : (
            <ol className={edge}>
              {shown.map((stage) => (
                <li key={stage.id} className="border-b border-grey-2">
                  {row(stage)}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}

const COLUMNS =
  "side:grid-cols-[34px_minmax(0,5fr)_minmax(150px,3fr)_minmax(170px,3fr)_minmax(0,3fr)_minmax(0,6fr)]";

/** What the columns are, once above the first of them. On a narrow page the rows need no heads. */
function Heads() {
  // On our side the rows end with two buttons.
  const room = useTools() ? "pl-2 pr-20" : "px-2";
  return (
    <div
      aria-hidden="true"
      className={`grid gap-x-4 pb-1.5 text-grey-5 max-side:hidden ${room} ${COLUMNS}`}
    >
      <span className="col-start-2">{W.column.stage}</span>
      <span>{W.column.state}</span>
      <span>{W.column.day}</span>
      <span>{W.approver}</span>
      <span>{W.deliveries}</span>
    </div>
  );
}

function StageRow({ stage, product, today }: { stage: Stage; product: string; today: string }) {
  const closed = isClosed(stage);
  const late = isLate(stage, today);
  const look = lookOf(stage, today);
  const tools = useTools();
  const mark = <Mark look={look} n={stage.order} product={product} />;
  const grid = `grid grid-cols-[34px_minmax(0,1fr)_fit-content(50%)] items-center gap-x-4 gap-y-1 px-2 py-2.5 ${COLUMNS} ${closed ? "text-grey-6" : ""}`;
  const cells = (
    <>
      <span className={`min-w-0 wrap-anywhere max-side:col-span-2 ${closed ? "" : "font-medium"}`}>
        <Edit what={{ of: "stage", row: stage, field: "name" }}>{stage.name}</Edit>
      </span>
      <span className="max-side:col-start-2 max-side:row-start-2">
        <Edit what={{ of: "stage", row: stage, field: "state" }}>
          <StageTag stage={stage} />
        </Edit>
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 max-side:col-start-3 max-side:row-start-2 max-side:justify-end">
        <Edit what={{ of: "stage", row: stage, field: "day" }}>
          <StageDay stage={stage} />
        </Edit>
        {(late || isSoon(stage, today)) && (
          <span
            className={
              late ? "text-(--nw-late-word)" : "bg-(--nw-meet-soft) px-1.5 text-(--nw-meet-word)"
            }
          >
            {late ? W.daysLate(daysBetween(stage.date, today)) : howFar(stage.date, today)}
          </span>
        )}
      </span>
      <span className="truncate text-grey-6 max-side:hidden">
        <Edit what={{ of: "stage", row: stage, field: "approver" }}>
          {stage.approver && nameOf(stage.approver)}
        </Edit>
      </span>
      <span className="truncate text-grey-6 max-side:col-span-2 max-side:col-start-2">
        {stage.deliveries.map((one) => one.name).join(", ")}
      </span>
    </>
  );
  // A link holds no words that can be pressed on their own, so on our side its mark is the link.
  if (tools)
    return (
      <div className={grid}>
        <WinLink to={stageWindow(stage)}>
          {mark}
          <span className="sr-only">{stage.name}</span>
        </WinLink>
        {cells}
      </div>
    );
  return (
    <WinLink to={stageWindow(stage)} className={`${grid} hov:bg-grey-1 prs:bg-grey-2`}>
      {mark}
      {cells}
    </WinLink>
  );
}

/** The agreed day, the day of the plan struck out when it moved, and the day asked for behind an arrow. */
export function StageDay({ stage }: { stage: HubStageShort }) {
  const day = dayOf(stage);
  return (
    <span className="flex flex-wrap items-center gap-x-2 max-side:justify-end">
      {stage.first_date !== stage.date && (
        <s className="text-grey-5">
          <span className="sr-only">{W.firstPlan} </span>
          {dayMonth(stage.first_date)}
        </s>
      )}
      <span className={isClosed(stage) ? "" : "font-medium"}>{dayMonth(day)}</span>
      {stage.asked_date && (
        <span className="flex items-center gap-1.5 bg-(--nw-wait-soft) px-1.5 text-(--nw-wait-word)">
          <ArrowRight aria-hidden="true" size={14} strokeWidth={2} />
          <span className="sr-only">{W.suggested} </span>
          {dayMonth(stage.asked_date)}
        </span>
      )}
    </span>
  );
}

/** Theirs at the left, ours at the right. One that was ticked today stays in sight until tomorrow. */
function OpenTasks({ tasks }: { tasks: HubTask[] }) {
  const { today, company } = useFrame();
  const shown = tasks.filter(
    (one) => one.done_at === null || placeInTime(one.done_at).day === today,
  );
  if (shown.length === 0) return null;
  const of = (side: "theirs" | "ours") => shown.filter((one) => one.owner.side === side);
  return (
    <section aria-label={W.openTasks} className="grid gap-4 border-t border-grey-3 pt-6">
      <h2 className="text-head font-medium">{W.openTasks}</h2>
      <div className="grid gap-x-12 gap-y-8 side:grid-cols-2">
        {of("theirs").length > 0 && (
          <Part name={company.name}>
            <Tasks tasks={of("theirs")} />
          </Part>
        )}
        {of("ours").length > 0 && (
          <Part name={W.us}>
            <Tasks tasks={of("ours")} />
          </Part>
        )}
      </div>
    </section>
  );
}
