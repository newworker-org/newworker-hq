// A stage in a window: where it stands and by when, what is handed over, the tests with their results, the decisions that
// touch it. The foot is the next thing to do: approve it, say what to correct, or answer a new day. After an answer the
// window says what happens next.

import type { HubPlan, HubStage } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { ArrowDownToLine, ArrowRight, ArrowUpRight, FileText } from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { FIRST } from "../../door/paths.js";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { look, press } from "../../ui/parts/state.js";
import { fileHref, planQuery, sayFailure, stageQuery, useAct } from "../api.js";
import { dayMonth, daysBetween, fullDay, howFar, placeInTime } from "../dates.js";
import { useTyped } from "../kept.js";
import { useHubNav } from "../nav.js";
import { Named } from "../People.js";
import { ProductName } from "../ProductName.js";
import { StageTag } from "../StageTag.js";
import { sizeOf } from "../size.js";
import { isClosed, isLate } from "../stages.js";
import { Edit, useTools } from "../tools.js";
import { WinLink } from "../WinLink.js";
import { W } from "../words.js";
import { Leaf, Part, Quiet, Reading, useFrame } from "./bits.js";
import type { Saying } from "./DateWindow.js";
import { Foot } from "./MeetingWindow.js";

export type StageAnswer = "approved" | "sent_back";
type Answering = Saying & {
  /** What was answered here, once it is sent. */
  answered: StageAnswer | null;
  onAnswered: (answer: StageAnswer) => void;
};

const BLOCKS = ["h-6 w-3/5", "h-48 w-full"];

export function StageBody({ no, saying, answered }: { no: number } & Answering) {
  const tools = useTools();
  const query = useQuery({ ...stageQuery(no), select: tools?.over.stage });
  const stage = query.data;
  if (!stage) return <Reading query={query} blocks={BLOCKS} />;
  if (answered) return <Answered stage={stage} answer={answered} />;
  return <StageView stage={stage} saying={saying} />;
}

export function StageView({ stage, saying = false }: { stage: HubStage; saying?: boolean }) {
  const tools = useTools();
  return (
    <div className="@container" data-product={stage.product.product}>
      <Top stage={stage} />
      {saying && waiting(stage) && <Correction stage={stage} />}
      <div className="grid grid-cols-1 @min-[640px]:grid-cols-2 @min-[940px]:grid-cols-[5fr_6fr_4fr]">
        <Part name={W.deliveries} className="p-6 max-rail:p-4">
          {tools ? <tools.Deliveries stage={stage} /> : <Deliveries stage={stage} />}
        </Part>
        <Part name={W.tests} className="p-6 max-rail:p-4">
          {tools ? <tools.Tests stage={stage} /> : <Tests stage={stage} />}
        </Part>
        <div className="grid content-start gap-8 bg-night p-6 max-rail:p-4 @min-[640px]:col-span-2 @min-[640px]:grid-cols-2 @min-[940px]:col-span-1 @min-[940px]:grid-cols-1">
          <Approvals stage={stage} />
          <StageDecisions stage={stage} />
        </div>
      </div>
      {tools && stage.no > 0 && <tools.StageNotes no={stage.no} />}
    </div>
  );
}

// ---------- where it stands ----------

/** The state in a word, the day, and every day before it with the reason it moved. A day asked for stands beside it. */
function Top({ stage }: { stage: HubStage }) {
  const { today } = useFrame();
  const closed = isClosed(stage);
  const agreed = stage.dates.filter((one) => one.state === "first" || one.state === "accepted");
  const before = agreed.slice(0, -1);
  const asked = stage.dates.find((one) => one.state === "asked");
  const day = stage.closed_on ?? stage.date;
  return (
    <div className="grid gap-3 border-b border-grey-2 px-6 py-5 max-rail:px-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-lead">
        <span className="text-body">
          <Edit what={{ of: "stage", row: stage, field: "state" }}>
            <StageTag stage={stage} mine={stage.can.answer_approval} />
          </Edit>
        </span>
        <span className="font-medium">
          <Edit what={{ of: "stage", row: stage, field: "day" }}>{fullDay(day)}</Edit>
        </span>
        {!closed && (
          <span className={isLate(stage, today) ? "text-(--nw-late-word)" : "text-grey-6"}>
            {isLate(stage, today)
              ? W.daysLate(daysBetween(stage.date, today))
              : howFar(stage.date, today)}
          </span>
        )}
        {stage.state === "working" && (
          <Edit what={{ of: "stage", row: stage, field: "ready" }}>
            <Ready share={stage.ready} />
          </Edit>
        )}
        <span className="text-body rail:hidden">
          <ProductName product={stage.product.product} />
        </span>
      </div>
      {before.map((one, i) => (
        <p key={one.id} className="flex flex-wrap gap-x-3 text-grey-5">
          <span>
            <s>{dayMonth(one.date)}</s>
            <span className="sr-only">, {W.oldDate}</span>
          </span>
          {agreed[i + 1]?.reason && <span>{agreed[i + 1]?.reason}</span>}
        </p>
      ))}
      {stage.dropped_reason && <p>{stage.dropped_reason}</p>}
      {asked && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 bg-(--nw-wait-soft) px-4 py-3 text-(--nw-wait-word)">
          <span className="flex items-center gap-2">
            {W.suggested}
            <s>{dayMonth(stage.date)}</s>
            <ArrowRight aria-hidden="true" size={16} strokeWidth={2} />
            <b className="font-medium">{dayMonth(asked.date)}</b>
          </span>
          {asked.reason && <span>{asked.reason}</span>}
        </div>
      )}
    </div>
  );
}

function Ready({ share }: { share: number }) {
  return (
    <span className="flex items-center gap-2.5 text-body">
      <svg
        viewBox="0 0 100 8"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="h-2 w-30 flex-none"
      >
        <path d="M0 0H100V8H0Z" className="fill-grey-2" />
        <path d={`M0 0H${share}V8H0Z`} className="fill-paper" />
      </svg>
      %{share}
    </span>
  );
}

// ---------- what is handed over ----------

function Deliveries({ stage }: { stage: HubStage }) {
  if (stage.deliveries.length === 0) return <Quiet>{W.noDeliveries}</Quiet>;
  return (
    <ul className="-mt-1 grid">
      {stage.deliveries.map((one) => (
        <li key={one.id} className="border-b border-grey-2 last:border-b-0">
          <Delivery one={one} />
        </li>
      ))}
    </ul>
  );
}

function Delivery({ one }: { one: HubStage["deliveries"][number] }) {
  const { history } = useRouter();
  const { sides } = useFrame();
  const at = one.file
    ? { href: fileHref(one.file.no), download: one.file.name, icon: ArrowDownToLine }
    : one.link
      ? { href: one.link, target: "_blank", rel: "noreferrer", icon: ArrowUpRight }
      : one.page && sides.panel
        ? {
            href: history.createHref(FIRST.panel),
            onClick: (event: MouseEvent) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) return;
              event.preventDefault();
              history.push(FIRST.panel);
            },
            icon: ArrowRight,
          }
        : null;
  const line =
    one.line ??
    (one.file ? sizeOf(one.file.bytes) : one.page ? W.onPanel : W.deliveryState[one.state]);
  const inner = (
    <>
      <FileText
        aria-hidden="true"
        size={20}
        strokeWidth={1.6}
        className={`mt-0.5 flex-none ${at ? "text-(--p-word)" : "text-grey-4"}`}
      />
      <span className="grid min-w-0 flex-1">
        <span className={at ? "font-medium" : ""}>{one.name}</span>
        <span className="text-grey-5">{line}</span>
      </span>
    </>
  );
  if (!at) return <span className="flex gap-3 py-3">{inner}</span>;
  const { icon: Icon, ...link } = at;
  return (
    <a
      {...link}
      onPointerDown={press.onPointerDown}
      className={`-mx-2 flex gap-3 px-2 py-3 hov:bg-night prs:bg-grey-2 ${look.motion} ${look.focus}`}
    >
      {inner}
      <Icon aria-hidden="true" size={18} strokeWidth={1.6} className="mt-1 flex-none" />
    </a>
  );
}

// ---------- the tests ----------

type Test = HubStage["tests"][number];
type Try = Test["results"][number];

function Tests({ stage }: { stage: HubStage }) {
  if (stage.tests.length === 0) return <Quiet>{W.noTests}</Quiet>;
  return (
    <ul className="grid gap-5">
      {stage.tests.map((one) => (
        <li key={one.id}>
          <TestLine test={one} />
        </li>
      ))}
    </ul>
  );
}

const number = (n: number) => n.toLocaleString("tr");

/** The sentence, and its last try against the limit. The tries before it open on a press. */
function TestLine({ test }: { test: Test }) {
  const [open, setOpen] = useState(false);
  const last = test.results.at(-1);
  const before = test.results.slice(0, -1).reverse();
  return (
    <div className="grid gap-2">
      <span className="font-medium">{test.sentence}</span>
      {last ? <TryLine one={last} limit={test.limit} /> : <Quiet>{W.notTried}</Quiet>}
      {before.length > 0 && (
        <Button
          label={W.tries(before.length)}
          expanded={open}
          onPress={() => setOpen(!open)}
          className="justify-self-start"
        />
      )}
      {open && before.map((one) => <TryLine key={one.id} one={one} limit={test.limit} quiet />)}
    </div>
  );
}

export function TryLine({
  one,
  limit,
  quiet = false,
}: {
  one: Try;
  limit: number | null;
  quiet?: boolean;
}) {
  const tone = one.passed ? "text-(--nw-good-word)" : "text-(--nw-late-word)";
  const share = one.result !== null && one.out_of ? (one.result / one.out_of) * 100 : null;
  return (
    <div className="grid gap-1.5">
      <span className="flex flex-wrap items-baseline gap-x-3">
        {one.result !== null && (
          <b className={`font-medium ${quiet ? "" : "text-head leading-none"}`}>
            {number(one.result)}
            {one.out_of !== null && (
              <span className="text-body font-normal text-grey-5"> / {number(one.out_of)}</span>
            )}
          </b>
        )}
        <span className={tone}>{one.passed ? W.passed : W.failedTest}</span>
        {limit !== null && one.result !== null && !quiet && (
          <span className="text-grey-5">{W.limit(number(limit))}</span>
        )}
        <span className="ml-auto text-grey-5">{dayMonth(one.on)}</span>
      </span>
      {share !== null && !quiet && (
        <svg
          viewBox="0 0 100 10"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="h-2.5 w-full"
        >
          <path d="M0 2H100V8H0Z" className="fill-grey-2" />
          <path
            d={`M0 2H${share}V8H0Z`}
            className={one.passed ? "fill-(--nw-good-word)" : "fill-risk"}
          />
          {limit !== null && one.out_of !== null && (
            <path
              d={`M${(limit / one.out_of) * 100} 0V10`}
              className="stroke-paper stroke-2 [vector-effect:non-scaling-stroke]"
            />
          )}
        </svg>
      )}
    </div>
  );
}

// ---------- who approves, and what was decided ----------

function Approvals({ stage }: { stage: HubStage }) {
  const answered = stage.approvals.filter((one) => one.answer !== null).reverse();
  const tools = useTools();
  if (!stage.approver && answered.length === 0 && !tools) return null;
  return (
    <Part name={answered.length > 0 ? W.approval : W.approver}>
      {answered.length === 0 && (
        <Edit what={{ of: "stage", row: stage, field: "approver" }}>
          {stage.approver && <Named person={stage.approver} />}
        </Edit>
      )}
      {answered.map((one) => (
        <div key={one.id} className="grid gap-1.5">
          {one.answered_by && <Named person={one.answered_by} />}
          <span className="text-grey-6">
            {one.answer === "approved" ? W.approvedStage : W.sentBackOn}
            {one.answered_at && `, ${dayMonth(placeInTime(one.answered_at).day)}`}
          </span>
          {one.note && <span>{one.note}</span>}
        </div>
      ))}
    </Part>
  );
}

function StageDecisions({ stage }: { stage: HubStage }) {
  if (stage.decisions.length === 0) return null;
  return (
    <Part name={W.decisions} count={stage.decisions.length}>
      <ul className="grid gap-3">
        {stage.decisions.map((one) => {
          const day = dayMonth(placeInTime(one.at).day);
          const words = (
            <>
              <span>{one.text}</span>
              <span className="text-grey-5">{day}</span>
            </>
          );
          return (
            <li key={one.id}>
              {one.meeting ? (
                <WinLink
                  to={{ kind: "meeting", no: one.meeting, step: null }}
                  className="grid hov:underline"
                >
                  {words}
                </WinLink>
              ) : (
                <span className="grid">{words}</span>
              )}
            </li>
          );
        })}
      </ul>
    </Part>
  );
}

// ---------- the answer ----------

const waiting = (stage: HubStage) => stage.approvals.find((one) => one.answer === null);

/** What can be done here now. A stage somebody else approves, or one still at work, has no button. */
export function stageStep(
  stage: HubStage | undefined,
  plan: HubPlan | undefined,
): "approve" | "date" | "next" | null {
  if (!stage) return null;
  if (stage.can.answer_approval && waiting(stage)) return "approve";
  if (stage.can.answer_date) return "date";
  return stage.state === "done" && nextStage(plan, stage) ? "next" : null;
}

/** The words for "Düzeltme iste" stand over the rest: one line, and what was handed over is still in sight under it. */
function Correction({ stage }: { stage: HubStage }) {
  const { me } = useFrame();
  const [text, setText] = useTyped(`${me.id}.fix.${waiting(stage)?.id ?? ""}`);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.querySelector("input")?.focus(), []);
  return (
    <div ref={box} className="border-b border-grey-2 px-6 py-5 max-rail:px-4">
      <Field label={W.whatToFix} value={text} onChange={setText} keepOnEsc max={1000} />
    </div>
  );
}

/** The next stage of the same product that is still open, from the plan. */
export function nextStage(plan: HubPlan | undefined, stage: HubStage) {
  const all = plan?.products.find((one) => one.id === stage.product.id)?.stages ?? [];
  return all.find((one) => one.order > stage.order && !isClosed(one));
}

function Answered({ stage, answer }: { stage: HubStage; answer: StageAnswer }) {
  const { data: plan } = useQuery(planQuery);
  const next = nextStage(plan, stage);
  const yes = answer === "approved";
  return (
    <div className="grid gap-5 p-6 max-rail:p-4">
      <p role="status" className={`text-lead font-medium ${yes ? "text-(--nw-good-word)" : ""}`}>
        {yes ? W.approvedStage : W.sentBack}
      </p>
      {!yes && <p>{W.comesAgain}</p>}
      {yes && plan && !next && <p>{W.allDone}</p>}
      {yes && next && (
        <section aria-label={W.nextStage} className="grid gap-3 border-t border-grey-2 pt-5">
          <h3 className="text-grey-5">{W.nextStage}</h3>
          <WinLink
            to={{ kind: "stage", no: next.no, step: null }}
            className="flex items-center gap-4 hov:bg-night"
          >
            <Leaf day={next.date} />
            <span className="grid gap-0.5">
              <span className="font-medium">{next.name}</span>
              <span className="text-grey-5">{fullDay(next.date)}</span>
            </span>
          </WinLink>
        </section>
      )}
    </div>
  );
}

export function StageFoot({ no, saying, say, answered, onAnswered }: { no: number } & Answering) {
  const { data: stage } = useQuery(stageQuery(no));
  const { data: plan } = useQuery(planQuery);
  const { me } = useFrame();
  const nav = useHubNav();
  const act = useAct("answer_approval");
  const open = stage && waiting(stage);
  const [text, setText] = useTyped(`${me.id}.fix.${open?.id ?? ""}`);
  const step = stageStep(stage, plan);
  const tools = useTools();
  if (stage && tools) return <tools.StageFoot stage={stage} />;
  if (!stage || answered || step === null) return null;
  if (step === "next") {
    const next = nextStage(plan, stage);
    return next ? (
      <Foot>
        <Button
          label={`${W.nextStage}: ${next.name}`}
          onPress={() => nav.open({ kind: "stage", no: next.no, step: null })}
        />
      </Foot>
    ) : null;
  }
  if (step === "date")
    return (
      <Foot sum={W.dateWaits}>
        <Button
          kind="main"
          label={W.answerDate}
          onPress={() => nav.open({ kind: "stage", no, step: "date" })}
        />
      </Foot>
    );
  const send = (answer: StageAnswer, note?: string) => {
    if (!open || act.isPending) return;
    act.mutate(
      { approval_id: open.id, answer, ...(note ? { note } : {}) },
      {
        // Before the new state is there: it takes this button away.
        taken: () => {
          setText("");
          say(false);
          onAnswered(answer);
        },
      },
    );
  };
  const failed: ReactNode = act.error && (
    <span role="alert" className="text-(--nw-late-word)">
      {sayFailure(act.error)}
    </span>
  );
  return saying ? (
    <Foot sum={failed}>
      <Button label={W.giveUp} onPress={() => say(false)} />
      <Button
        kind="main"
        label={W.send}
        closed={text.trim() === ""}
        loading={act.isPending}
        onPress={() => send("sent_back", text.trim())}
      />
    </Foot>
  ) : (
    <Foot sum={failed}>
      <Button label={W.sendBack} closed={act.isPending} onPress={() => say(true)} />
      <Button
        kind="main"
        label={W.approve}
        loading={act.isPending}
        onPress={() => send("approved")}
      />
    </Foot>
  );
}
