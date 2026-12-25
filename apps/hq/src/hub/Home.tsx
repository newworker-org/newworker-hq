// Ana sayfa: what waits for the person, the next meeting, the plan and the hours gained, then what happened since the
// last visit. The heading says the state. A block that has nothing to say is not there, so the first day has its note,
// its first meeting and its plan, and looks whole.

import type { HubHome, HubMeetingShort, HubNews, HubProduct, HubWait } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";
import { H1 } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { type HubWindow, stageWindow } from "./address.js";
import { homeQuery, meetingQuery, useAct } from "./api.js";
import { dayMonth, dayName, daysBetween, fullDay, howFar, placeInTime } from "./dates.js";
import { usePageTitle } from "./Frame.js";
import { headline, newsLines } from "./glance.js";
import { Hours } from "./Hours.js";
import { Mark } from "./Mark.js";
import { useNarrow } from "./narrow.js";
import { useHubNav } from "./nav.js";
import { PageLink } from "./PageLink.js";
import { Face, Named, nameOf } from "./People.js";
import { StageDay } from "./Plan.js";
import { ProductName } from "./ProductName.js";
import { isOurs, pageAt } from "./place.js";
import { type Sending, useSending } from "./sending.js";
import { isClosed, lookOf, nextOf } from "./stages.js";
import { Timeline } from "./Timeline.js";
import { useTools } from "./tools.js";
import { WinLink } from "./WinLink.js";
import { Leaf, Quiet, Reading, useFrame } from "./windows/bits.js";
import { W } from "./words.js";

/** Three beside each other on a phone: the words need the room of the padding. */
const third = () => ({ className: "max-rail:px-0! max-rail:whitespace-nowrap", closed: isOurs() });

export function Home() {
  usePageTitle(W.tabs.home);
  const nav = useHubNav();
  const tools = useTools();
  const { today, company, me } = useFrame();
  const query = useQuery({ ...homeQuery, select: tools?.over.home });
  const home = query.data;
  const files = fileWord(useSending());
  const open = (kind: "ask" | "newRequest" | "file") => () => nav.open({ kind });
  const next = home?.next_meeting;
  const day = company.first_day ? daysBetween(company.first_day, today) + 1 : 0;
  const room = next && placeInTime(next.starts_at).day === today ? next.link : null;
  const news = home ? newsLines(home, me.id) : [];
  const left = home && (tools || home.waits.length > 0 || next || news.length > 0);
  const right = home && (tools || home.products.length > 0 || home.hours);
  return (
    <div className="grid gap-6 px-4.5 py-6 max-rail:gap-5 max-rail:p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div className="grid gap-1">
          <H1 className="text-title leading-tight outline-none">
            {home ? (tools?.headline(home) ?? headline(home.waits)) : W.tabs.home}
          </H1>
          <p className="flex flex-wrap gap-x-4 text-grey-5">
            <span>{fullDay(today)}</span>
            {day > 0 && <span>{W.together(day)}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 max-rail:grid max-rail:w-full max-rail:grid-cols-3 max-rail:gap-1.5">
          {room && (
            <Button kind="main" label={W.joinMeet} href={room} className="max-rail:col-span-3" />
          )}
          {tools ? (
            <tools.Actions />
          ) : (
            <>
              <Button label={W.askMeeting} onPress={open("ask")} {...third()} />
              <Button label={W.newRequest} onPress={open("newRequest")} {...third()} />
              <Button label={files} onPress={open("file")} {...third()} />
            </>
          )}
        </div>
      </div>
      {!home ? (
        <Reading query={query} blocks={["h-40 w-full", "h-60 w-full"]} />
      ) : (
        <div
          className={`grid items-start gap-x-6 gap-y-6 ${left && right ? "side:grid-cols-[minmax(340px,5fr)_minmax(0,11fr)]" : ""}`}
        >
          {home.letter && !tools && <Letter letter={home.letter} />}
          {!left && !right && <Quiet>{W.noPlan}</Quiet>}
          {left && (
            // On a narrow page the news come last, under the plan and the hours.
            <div className="grid min-w-0 gap-6 max-side:contents">
              {tools ? (
                <tools.Lead home={home} />
              ) : (
                home.waits.length > 0 && <Waits waits={home.waits} />
              )}
              {next && <NextMeeting meeting={next} />}
              {news.length > 0 && <News lines={news} />}
            </div>
          )}
          {right && (
            <div className="grid min-w-0 gap-6">
              {home.products.length > 0 && <PlanBlock products={home.products} />}
              {home.hours && home.hours.total > 0 && <Hours hours={home.hours} />}
              {tools && <tools.Aside home={home} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The button says how the files are doing while their window is closed. */
function fileWord(files: Sending[]): string {
  if (files.some((one) => one.state === "sending")) return W.filesGoing;
  const failed = files.filter((one) => one.state === "failed" && !one.told).length;
  return failed > 0 ? W.filesFailed(failed) : W.sendFile;
}

/** The personal note of the first day. It stays until the person puts it away. */
function Letter({ letter }: { letter: NonNullable<HubHome["letter"]> }) {
  const { me } = useFrame();
  const put = useAct("put_letter_away");
  return (
    <section
      aria-label={W.letter}
      className="col-span-full flex items-start gap-4 border border-grey-2 bg-grey-1 py-5 pr-3 pl-5 max-rail:pl-4"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div className="grid max-w-[84ch] gap-1.5 text-head leading-snug">
          {me.address_as && <p>{me.address_as},</p>}
          <p className="text-pretty">{letter.text}</p>
        </div>
        <p className="flex items-center gap-2.5 side:pr-6">
          <Face person={letter.signed_by} quiet />
          <span className="grid leading-tight">
            <span className="font-medium">{nameOf(letter.signed_by)}</span>
            <span className="text-grey-5">{letter.signed_by.title}</span>
          </span>
        </p>
      </div>
      {!isOurs() && (
        <Button
          kind="icon"
          icon="close"
          label={W.putAway}
          loading={put.isPending}
          onPress={() => put.mutate({})}
          className="-mt-2"
        />
      )}
    </section>
  );
}

const SHOWN = 4;
/** What waits for me, one row a thing. A row opens the window where it is answered. */
function Waits({ waits }: { waits: HubWait[] }) {
  const [all, setAll] = useState(false);
  const shown = all || waits.length <= SHOWN + 1 ? waits : waits.slice(0, SHOWN);
  return (
    <section aria-label={W.waitsList} className="grid gap-0.5">
      <ul className="grid gap-0.5">
        {shown.map((one) => (
          <li key={`${one.kind}-${one.on.kind}-${one.on.no}`}>
            <WaitRow wait={one} />
          </li>
        ))}
      </ul>
      {shown.length < waits.length && (
        <Button
          label={W.showRest(waits.length - shown.length)}
          onPress={() => setAll(true)}
          className="mt-2 justify-self-start"
        />
      )}
    </section>
  );
}

function WaitRow({ wait: w }: { wait: HubWait }) {
  const { kind, no, name } = w.on;
  const to: HubWindow | null =
    kind === "stage"
      ? { kind, no, step: w.kind === "date" ? "date" : null }
      : kind === "meeting"
        ? { kind, no, step: null }
        : kind === "request"
          ? { kind, no }
          : null;
  return (
    <WaitCard to={to} name={name} product={w.product?.product}>
      {w.date ? (
        <span className="flex items-center gap-1.5">
          <span className="sr-only">{W.newDate} </span>
          {dayMonth(w.date.from)}
          <ArrowRight aria-hidden="true" size={14} strokeWidth={2} />
          <b className="font-medium">{dayMonth(w.date.to)}</b>
        </span>
      ) : (
        <span>{w.due ? W.waitUntil[w.kind](dayMonth(w.due)) : W.waitKind[w.kind]}</span>
      )}
    </WaitCard>
  );
}

/** One thing that waits: its name, its product, and in a word or two what is wanted. Without a window it opens a page. */
export function WaitCard({
  to,
  page = pageAt("plan"),
  name,
  product,
  children,
}: {
  to: HubWindow | null;
  page?: string;
  name: string;
  product?: string;
  children: ReactNode;
}) {
  const inside = (
    <>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="font-medium text-pretty">{name}</span>
        <span className="flex flex-wrap items-center gap-x-3 text-(--nw-wait-word)">
          {product && <ProductName product={product} />}
          {children}
        </span>
      </span>
      <ChevronRight aria-hidden="true" size={18} strokeWidth={2} className="flex-none" />
    </>
  );
  const className =
    "flex items-center gap-3 border border-transparent bg-(--nw-wait-soft) py-3 pr-3 pl-5 text-(--nw-wait-word) hov:border-(--nw-wait-word) prs:border-paper max-rail:pl-4";
  return to ? (
    <WinLink to={to} className={className}>
      {inside}
    </WinLink>
  ) : (
    <PageLink to={page} className={className}>
      {inside}
    </PageLink>
  );
}

/** The next meeting: when, who comes, what is on its agenda. All of it opens its window. */
function NextMeeting({ meeting: m }: { meeting: HubMeetingShort }) {
  const { today } = useFrame();
  const { day, time } = placeInTime(m.starts_at);
  const coming = m.people.filter((one) => one.coming !== "no");
  return (
    <section
      aria-label={W.nextMeeting}
      className="relative grid gap-4 border border-grey-2 bg-grey-1 p-4 hov:border-grey-4"
    >
      <div className="flex items-center gap-4">
        <Leaf day={day} look="meet" />
        <div className="grid min-w-0 flex-1 gap-0.5">
          <WinLink
            to={{ kind: "meeting", no: m.no, step: null }}
            className="text-lead font-medium after:absolute after:inset-0"
          >
            {m.title}
          </WinLink>
          <p className="text-grey-6">
            {dayName(day)} {time}, {W.place[m.place]}
          </p>
          <p className="text-grey-5 rail:hidden">{howFar(day, today)}</p>
        </div>
        <span
          className={`flex-none self-start max-rail:hidden ${day === today ? "bg-(--nw-meet-soft) px-1.5 text-(--nw-meet-word)" : "text-grey-5"}`}
        >
          {howFar(day, today)}
        </span>
      </div>
      {m.points > 0 && <NextAgenda meeting={m} />}
      <ul aria-label={W.invited} className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        {coming.map(({ person }) => (
          <li key={person.id} className="min-w-0">
            <Named person={person} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Lines of the agenda in sight. */
const LINES = [0, 1, 2, 3];
/**
 * What the next meeting is about. Its words are a second question, which may take long or fail: the card stands without
 * them, as tall as it will be, and says how many there are when they do not come.
 */
function NextAgenda({ meeting: m }: { meeting: HubMeetingShort }) {
  // Where it failed it is not asked for again each time the card is drawn anew.
  const { data, isError } = useQuery({ ...meetingQuery(m.no), retryOnMount: false });
  const all = data?.points.length ?? m.points;
  const over = all - LINES.length;
  if (all === 0) return null;
  return (
    <ul
      aria-label={W.agenda}
      aria-busy={!data && !isError}
      className="grid gap-1 border-t border-grey-2 pt-3"
    >
      {isError && !data ? (
        <li className="text-grey-6">{W.count.points(all)}</li>
      ) : (
        <>
          {LINES.slice(0, all).map((i) =>
            data ? (
              <li key={i} className="truncate">
                {data.points[i]?.text}
              </li>
            ) : (
              <li key={i} aria-hidden="true">
                <i className="block w-3/5 bg-grey-2">&nbsp;</i>
              </li>
            ),
          )}
          {over > 0 && <li className="text-grey-5">{W.moreOf(over)}</li>}
        </>
      )}
    </ul>
  );
}

/** Every product on the line of time. On a phone the same as a list: what comes next in each. */
function PlanBlock({ products }: { products: HubProduct[] }) {
  const { today } = useFrame();
  const narrow = useNarrow();
  const title = (
    <h2 className="text-lead font-medium">
      <PageLink to={pageAt("plan")} className="inline-flex items-center gap-1.5 hov:underline">
        {W.tabs.plan}
        <ArrowRight aria-hidden="true" size={16} strokeWidth={2} />
      </PageLink>
    </h2>
  );
  if (!narrow)
    return (
      <section aria-label={W.tabs.plan} className="border border-grey-2 bg-grey-1 px-5 pt-3 pb-1">
        <Timeline products={products} today={today} title={title} />
      </section>
    );
  return (
    <section aria-label={W.tabs.plan} className="grid gap-2 border border-grey-2 bg-grey-1 p-4">
      {title}
      <ul className="divide-y divide-grey-2">
        {products.map((one) => (
          <li key={one.id} className="py-3 last:pb-0">
            <PlanLine product={one} today={today} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function PlanLine({ product: p, today }: { product: HubProduct; today: string }) {
  const next = nextOf(p.stages, today);
  const kept = p.stages.filter((one) => one.state !== "dropped");
  return (
    <div className="grid gap-2">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <ProductName product={p.product} />
        {kept.length > 0 && (
          <span className={next ? "text-grey-5" : "text-(--nw-good-word)"}>
            {next
              ? W.stagesDone(kept.filter(isClosed).length, kept.length)
              : W.ended(dayMonth(p.end ?? today))}
          </span>
        )}
      </p>
      {next && (
        <WinLink to={stageWindow(next)} className="flex items-center gap-3 prs:bg-grey-2">
          <Mark look={lookOf(next, today)} n={next.order} product={p.product} />
          <span className="min-w-0 flex-1 font-medium">{next.name}</span>
          <StageDay stage={next} />
        </WinLink>
      )}
    </div>
  );
}

/** What happened since I was last here. A line leads to its thing once that thing has a place to open. */
function News({ lines }: { lines: HubNews[] }) {
  return (
    <section
      aria-label={isOurs() ? W.lastDays : W.sinceLast}
      className="grid gap-2 max-side:order-last"
    >
      <h2 className="text-lead font-medium">{isOurs() ? W.lastDays : W.sinceLast}</h2>
      <ul className="border-t border-grey-3">
        {lines.map((one) => (
          <li key={`${one.at}-${one.on.kind}-${one.on.no}`} className="border-b border-grey-2">
            <NewsLine line={one} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function NewsLine({ line }: { line: HubNews }) {
  const { today } = useFrame();
  const { day } = placeInTime(line.at);
  const far = daysBetween(day, today);
  const inside: ReactNode = (
    <>
      <span className="grid min-w-0 flex-1">
        <span className="font-medium text-pretty">{line.on.name}</span>
        <span className="text-grey-6">{W.news[line.kind]}</span>
      </span>
      <span className="flex-none text-grey-5">
        {far === 0 ? W.today : far === 1 ? W.yesterday : dayMonth(day)}
      </span>
    </>
  );
  const row = "flex gap-3 py-2.5";
  const press = `${row} hov:bg-grey-1 prs:bg-grey-2`;
  const to: HubWindow | null =
    line.on.kind === "stage" || line.on.kind === "meeting"
      ? { kind: line.on.kind, no: line.on.no, step: null }
      : line.on.kind === "request"
        ? { kind: "request", no: line.on.no }
        : null;
  if (to)
    return (
      <WinLink to={to} className={press}>
        {inside}
      </WinLink>
    );
  if (line.on.kind === "task")
    return (
      <PageLink to={pageAt("plan")} className={press}>
        {inside}
      </PageLink>
    );
  return <div className={row}>{inside}</div>;
}
