// The one window of the hub: what the address names (address.ts), drawn by the window layer of ui/parts/Window.tsx.
// Its inside is replaced as the person goes on, so there is never a window over a window.

import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { type Win, type WinSize, windows } from "../ui/parts/Window.js";
import type { HubWindow } from "./address.js";
import {
  calendarQuery,
  meetingQuery,
  peopleQuery,
  planQuery,
  requestQuery,
  stageQuery,
} from "./api.js";
import { fullDay, placeInTime } from "./dates.js";
import { useHere, useHubNav } from "./nav.js";
import { ProductName } from "./ProductName.js";
import { atEnd, outbox, useSending } from "./sending.js";
import { isClosed } from "./stages.js";
import { useTools } from "./tools.js";
import { AskBody, AskFoot } from "./windows/AskWindow.js";
import { CalendarBody, CalendarFoot } from "./windows/CalendarWindow.js";
import { DateBody, DateFoot, doable } from "./windows/DateWindow.js";
import { FileBody, FileFoot } from "./windows/FileWindow.js";
import { MeetingBody, MeetingFoot } from "./windows/MeetingWindow.js";
import { RequestBody, RequestFoot } from "./windows/RequestWindow.js";
import { canReply, SentRequestBody, SentRequestFoot } from "./windows/SentRequest.js";
import { type StageAnswer, StageBody, StageFoot, stageStep } from "./windows/StageWindow.js";
import { W } from "./words.js";

const ID = "hub";
/** Three sizes, for a question, a form and a thing to read. As tall as what is in them. */
const SMALL: WinSize = { w: 480, h: "auto" };
const MEDIUM: WinSize = { w: 680, h: "auto" };
const LARGE: WinSize = { w: 1120, h: "auto", wl: 1240 };

/**
 * `now`: what it shows (still reading, a form, the answer). When that changes its height does too, and it is placed again.
 * Each inside names all of these: what the one before it said must not stay.
 */
export type Inside = { [K in "title" | "sub" | "size" | "focus" | "body" | "foot"]: Win[K] } & {
  now: string;
};

/** What a window says and holds. `ac` tells one inside from the next: what was sent or begun in one stays there. */
export function useInside(
  win: HubWindow | null,
  ac: string | undefined,
  steps: number,
): Inside | null {
  const meeting = useQuery({
    ...meetingQuery(win?.kind === "meeting" ? win.no : 0),
    enabled: win?.kind === "meeting",
  }).data;
  const tools = useTools();
  const stage = useQuery({
    ...stageQuery(win?.kind === "stage" ? win.no : 0),
    select: tools?.over.stage,
    enabled: win?.kind === "stage",
  }).data;
  const asked = useQuery({
    ...requestQuery(win?.kind === "request" ? win.no : 0),
    enabled: win?.kind === "request",
  }).data;
  // What comes after a stage stands in the plan.
  const plan = useQuery({ ...planQuery, enabled: win?.kind === "stage" }).data;
  const asks = win?.kind === "ask" || (win?.kind === "meeting" && win.step === "next");
  const people = useQuery({ ...peopleQuery, enabled: asks }).data;
  const calendar = useQuery({ ...calendarQuery, enabled: win?.kind === "calendar" }).data;
  /** The path of an address made in this window: it is told once. */
  const [address, onAddress] = useState<string | null>(null);
  const [saying, say] = useState(false);
  const [sent, onSent] = useState<string[] | null>(null);
  const [request, onRequest] = useState<number | null>(null);
  const [replied, onReplied] = useState(false);
  const files = useSending();
  const [answered, onAnswered] = useState<StageAnswer | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another inside starts anew.
  useEffect(() => {
    say(false);
    onSent(null);
    onAddress(null);
    onRequest(null);
    onReplied(false);
    onAnswered(null);
    if (win?.kind !== "file") return;
    outbox.open();
    return outbox.leave;
  }, [ac]);

  // One of our side's own is drawn there (ours/OursWindows.tsx).
  if (!win || win.kind === "ours") return null;
  if (win.kind === "stage" && win.step === null) {
    const answering = { no: win.no, saying, say, answered, onAnswered };
    return {
      now: stage ? (answered ?? (saying ? "saying" : "read")) : "reading",
      title: stage?.name ?? W.stage,
      sub: stage && !answered && (
        <span className="max-rail:hidden">
          <ProductName product={stage.product.product} />
        </span>
      ),
      size: answered ? SMALL : LARGE,
      focus: "window",
      body: <StageBody key={ac} {...answering} />,
      foot:
        !answered && (stageStep(stage, plan) || (tools && stage && !isClosed(stage)))
          ? { actions: <StageFoot {...answering} /> }
          : undefined,
    };
  }
  if (win.kind === "stage")
    return {
      now: stage ? (doable(stage) ?? "answered") : "reading",
      title: W.newDate,
      sub: stage?.name,
      size: SMALL,
      focus: "window",
      body: <DateBody key={ac} no={win.no} saying={saying} say={say} />,
      foot: doable(stage)
        ? { actions: <DateFoot no={win.no} saying={saying} say={say} /> }
        : undefined,
    };
  if (win.kind === "request") {
    const replying = { no: win.no, replied, onReplied };
    const asks = !replied && canReply(asked);
    return {
      now: asked ? (replied ? "replied" : asks ? "form" : "read") : "reading",
      title: asked?.title ?? W.request,
      sub: undefined,
      size: replied ? SMALL : MEDIUM,
      focus: asked?.state === "waits_for_you" && asks ? "field" : "window",
      body: <SentRequestBody key={ac} {...replying} />,
      foot: asks ? { actions: <SentRequestFoot {...replying} /> } : undefined,
    };
  }
  if (win.kind === "calendar") {
    const now = address ? "made" : calendar ? (calendar.since ? "has" : "none") : "reading";
    return {
      now,
      title: W.calendarAddress,
      sub: undefined,
      size: SMALL,
      focus: "window",
      body: <CalendarBody key={ac} address={address} />,
      foot:
        now === "has" || now === "none"
          ? { actions: <CalendarFoot has={now === "has"} onAddress={onAddress} /> }
          : undefined,
    };
  }
  if (win.kind === "newRequest") {
    const requesting = { sent: request, onSent: onRequest };
    return {
      now: request === null ? "form" : "sent",
      title: W.newRequest,
      sub: undefined,
      size: request === null ? MEDIUM : SMALL,
      focus: "field",
      body: <RequestBody key={ac} {...requesting} />,
      foot: request === null ? { actions: <RequestFoot {...requesting} /> } : undefined,
    };
  }
  if (win.kind === "file") {
    const ended = atEnd(files);
    return {
      now: ended ? "sent" : "form",
      title: W.sendFile,
      sub: undefined,
      size: ended ? SMALL : MEDIUM,
      focus: "field",
      body: <FileBody key={ac} />,
      foot: ended ? undefined : { actions: <FileFoot /> },
    };
  }
  if (win.kind === "ask" || win.step === "next") {
    const asking = { after: win.kind === "ask" ? null : win.no, sent, onSent };
    return {
      now: sent ? "sent" : people ? "form" : "reading",
      title: win.kind === "ask" ? W.askMeeting : W.nextMeeting,
      sub: undefined,
      size: MEDIUM,
      focus: "field",
      body: <AskBody key={ac} {...asking} />,
      foot: sent ? undefined : { actions: <AskFoot {...asking} /> },
    };
  }
  return {
    now: meeting ? "read" : "reading",
    title: meeting?.title ?? W.meeting,
    sub: meeting && (
      <span className="flex items-center gap-3 max-rail:hidden">
        {meeting.state !== "planned" && fullDay(placeInTime(meeting.starts_at).day)}
        {meeting.product && <ProductName product={meeting.product.product} />}
      </span>
    ),
    size: LARGE,
    // Reached from another one ("5 Ocak gündemine ekle"): the line to write in is under the hand.
    focus: steps > 1 && meeting?.state === "planned" ? "field" : "window",
    body: <MeetingBody key={ac} no={win.no} />,
    foot: { actions: <MeetingFoot no={win.no} /> },
  };
}

export function HubWindows() {
  const { win, ac, steps } = useHere();
  useShown(useInside(win, ac, steps));
  return null;
}

/** Shows an inside in the one window of the address. */
export function useShown(inside: Inside | null) {
  const { ac, steps, deep } = useHere();
  const nav = useHubNav();
  /** Closed by hand: the address still names it for a moment, and it must not come back. */
  const leaving = useRef(false);

  // Runs after every draw on purpose: the window shows what this part says now.
  useEffect(() => {
    if (!ac || !inside) {
      leaving.current = false;
      windows.close(ID, "page");
      return;
    }
    if (leaving.current) return;
    const { now, ...shown } = inside;
    windows.open({
      ...shown,
      id: ID,
      mode: "odak",
      over: "all",
      step: `${ac} ${now}`,
      back: steps > 1 || (deep && steps > 0) ? { label: W.back, run: nav.back } : undefined,
      onClose: (why) => {
        if (why === "page") return;
        leaving.current = true;
        nav.close();
      },
    });
  });
  // Another person, another frame: nothing of it stays.
  useEffect(() => () => windows.remove(ID), []);
}
