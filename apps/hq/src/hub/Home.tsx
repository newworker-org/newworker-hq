// Ana sayfa: what waits for the person, the next meeting, the plan and the hours gained, then what happened since the
// last visit. The heading says the state. A block that has nothing to say is not there, so the first day has its note,
// its first meeting and its plan, and looks whole.

import type { HubHome, HubMeetingShort, HubNews, HubProduct, HubWait } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "../ui/parts/Button.js";
import { Page } from "../work/kit/Page.js";
import { Nothing, Panel } from "../work/kit/Panel.js";
import { Word } from "../work/kit/Say.js";
import { type Column, Table } from "../work/kit/Table.js";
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
import { ProductMark, ProductName } from "./ProductName.js";
import { isOurs, pageAt } from "./place.js";
import { type Sending, useSending } from "./sending.js";
import { isClosed, lookOf, nextOf } from "./stages.js";
import { Timeline } from "./Timeline.js";
import { useTools } from "./tools.js";
import { useWinHref, WinLink } from "./WinLink.js";
import { Leaf, Quiet, Reading, useFrame } from "./windows/bits.js";
import { W } from "./words.js";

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
  const left = home && (next || news.length > 0 || home.products.length > 0);
  const right = home && (tools || home.products.length > 0 || home.hours);
  const acts = tools ? (
    <tools.Actions />
  ) : (
    <>
      {room && <Button kind="main" label={W.joinMeet} href={room} />}
      <Button label={W.askMeeting} onPress={open("ask")} closed={isOurs()} />
      <Button label={files} onPress={open("file")} closed={isOurs()} />
      <Button
        kind={room ? "quiet" : "main"}
        label={W.newRequest}
        onPress={open("newRequest")}
        closed={isOurs()}
      />
    </>
  );
  return (
    <Page
      title={home ? (tools?.headline(home) ?? headline(home.waits)) : W.tabs.home}
      facts={
        <>
          <span>{fullDay(today)}</span>
          {day > 0 && (
            <>
              {" · "}
              <span>{W.together(day)}</span>
            </>
          )}
        </>
      }
      acts={acts}
    >
      {!home ? (
        <Reading query={query} blocks={["h-40 w-full", "h-60 w-full"]} />
      ) : (
        <>
          {home.letter && !tools && <Letter letter={home.letter} />}
          {tools ? <tools.Lead home={home} /> : <Waits waits={home.waits} />}
          {!left && !right && <Quiet>{W.noPlan}</Quiet>}
          <div
            className={`grid items-start gap-6 ${left && right ? "side:grid-cols-[minmax(340px,5fr)_minmax(0,11fr)]" : ""}`}
          >
            {left && (
              // On a narrow page the news come last, under the plan and the hours.
              <div className="grid min-w-0 gap-6 max-side:contents">
                {next ? (
                  <NextMeeting meeting={next} />
                ) : (
                  <Panel title={W.nextMeeting}>
                    <Nothing line={W.noPlanned} />
                  </Panel>
                )}
                {news.length > 0 && <News lines={news} />}
              </div>
            )}
            {right && (
              <div className="grid min-w-0 gap-6">
                {home.products.length > 0 && <PlanBlock products={home.products} />}
                {home.hours && home.hours.total > 0 && (
                  <Panel title={W.hoursTitle} flush={false}>
                    <Hours hours={home.hours} />
                  </Panel>
                )}
                {tools && <tools.Aside home={home} />}
              </div>
            )}
          </div>
        </>
      )}
    </Page>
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
      className="flex items-start gap-4 border border-grey-2 bg-grey-1 py-4 pr-2 pl-4"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div className="grid max-w-[84ch] gap-1 text-lead leading-snug">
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

/** The first look holds this many; the rest is one press away. */
const SHOWN = 5;
/** What waits for me, one row a thing. A row opens the window where it is answered. */
function Waits({ waits }: { waits: HubWait[] }) {
  const { today } = useFrame();
  const nav = useHubNav();
  const href = useWinHref();
  const [all, setAll] = useState(false);
  const shown = all || waits.length <= SHOWN + 1 ? waits : waits.slice(0, SHOWN);
  const columns: Column<HubWait>[] = [
    {
      key: "what",
      head: W.column.what,
      cell: ({ on, product }) => (
        <span className="flex min-w-0 items-center gap-3" title={on.name}>
          {product && <ProductMark product={product.product} className="size-4 flex-none" />}
          <span className="truncate font-medium text-paper">{on.name}</span>
        </span>
      ),
    },
    {
      key: "kind",
      head: W.column.wanted,
      cell: ({ kind }) => <Word tone="waits">{W.waitKind[kind]}</Word>,
      wide: "w-48 max-rail:w-36",
      phone: true,
    },
    {
      key: "date",
      head: W.column.change,
      cell: ({ date }) =>
        date && (
          <span title={date.reason ?? undefined}>
            {dayMonth(date.from)} yerine {dayMonth(date.to)}
          </span>
        ),
      wide: "w-56",
      extra: true,
    },
    {
      key: "due",
      head: W.column.due,
      cell: ({ due }) =>
        due && <span className={due < today ? "text-(--nw-late-word)" : ""}>{dayMonth(due)}</span>,
      wide: "w-28",
      right: true,
    },
  ];
  return (
    <Panel title={W.waitsList} count={waits.length || undefined}>
      {waits.length === 0 ? (
        <Nothing line={W.nothingWaitsLine} />
      ) : (
        <Table
          label={W.waitsList}
          rows={shown}
          columns={
            waits.some((one) => one.date) ? columns : columns.filter((c) => c.key !== "date")
          }
          keyOf={(one) => `${one.kind}-${one.on.kind}-${one.on.no}`}
          to={(one) => {
            const win = windowOf(one);
            const change =
              one.date && `, ${dayMonth(one.date.from)} yerine ${dayMonth(one.date.to)}`;
            const label = `${one.on.name}: ${W.waitKind[one.kind]}${change ?? ""}`;
            return win
              ? { ...href(win), label, open: () => nav.open(win) }
              : { to: pageAt("plan"), label };
          }}
        />
      )}
      {shown.length < waits.length && (
        <div className="border-t border-grey-2 px-4 py-2">
          <Button label={W.showRest(waits.length - shown.length)} onPress={() => setAll(true)} />
        </div>
      )}
    </Panel>
  );
}

/** Where a thing that waits is answered. Null: in the plan, among the tasks. */
function windowOf({ kind: want, on: { kind, no } }: HubWait): HubWindow | null {
  if (kind === "stage") return { kind, no, step: want === "date" ? "date" : null };
  if (kind === "meeting") return { kind, no, step: null };
  return kind === "request" ? { kind, no } : null;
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
    "flex items-center gap-3 border border-grey-2 bg-grey-1 py-2.5 pr-3 pl-4 hov:bg-grey-2 prs:border-grey-3";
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
    <Panel
      title={W.nextMeeting}
      side={<span className="lbl-plain text-grey-5">{howFar(day, today)}</span>}
      className="relative hov:border-grey-3"
    >
      <div className="grid gap-4 p-4">
        <div className="flex items-center gap-4">
          <Leaf day={day} look="meet" />
          <div className="grid min-w-0 flex-1 gap-0.5">
            <WinLink
              to={{ kind: "meeting", no: m.no, step: null }}
              className="font-medium after:absolute after:inset-0"
            >
              {m.title}
            </WinLink>
            <p className="text-grey-6">
              {dayName(day)} {time}, {W.place[m.place]}
            </p>
          </div>
        </div>
        {m.points > 0 && <NextAgenda meeting={m} />}
        <ul aria-label={W.invited} className="grid grid-cols-2 gap-x-4 gap-y-1.5">
          {coming.map(({ person }) => (
            <li key={person.id} className="min-w-0">
              <Named person={person} />
            </li>
          ))}
        </ul>
      </div>
    </Panel>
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
  return (
    <Panel title={W.tabs.plan} link={{ to: pageAt("plan"), label: W.openPlan }}>
      {narrow ? (
        <ul className="divide-y divide-grey-2 px-4">
          {products.map((one) => (
            <li key={one.id} className="py-3">
              <PlanLine product={one} today={today} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="px-4 pt-3 pb-1">
          <Timeline products={products} today={today} />
        </div>
      )}
    </Panel>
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
    <Panel title={isOurs() ? W.lastDays : W.sinceLast} className="max-side:order-last">
      <ul className="divide-y divide-grey-2">
        {lines.map((one) => (
          <li key={`${one.at}-${one.on.kind}-${one.on.no}`}>
            <NewsLine line={one} />
          </li>
        ))}
      </ul>
    </Panel>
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
  const row = "flex gap-3 px-4 py-2";
  const press = `${row} hov:bg-grey-2 prs:bg-grey-2`;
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
