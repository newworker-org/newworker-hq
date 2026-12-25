// What our side adds to the main page: what waits for us, what waits for the customer, and what the customer does not see.

import type { HubHome, HubOursDraft, HubOursWait, HubWait } from "@hq/contracts";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import type { HubWindow } from "../address.js";
import { dayMonth, daysBetween, placeInTime } from "../dates.js";
import { WaitCard } from "../Home.js";
import { PageLink } from "../PageLink.js";
import { nameOf } from "../People.js";
import { ProductName } from "../ProductName.js";
import { pageAt } from "../place.js";
import { WinLink } from "../WinLink.js";
import { useFrame } from "../windows/bits.js";
import { homeMarks } from "./api.js";
import { Notes } from "./Notes.js";
import { O } from "./words.js";

export const headline = (home: HubHome) => {
  const n = homeMarks(home)?.waits.length ?? 0;
  return n === 0 ? O.nothingWaits : O.waitUs(n);
};

export function Lead({ home }: { home: HubHome }) {
  const marks = homeMarks(home);
  if (!marks) return null;
  const { waits, drafts, hidden, notes } = marks;
  return (
    <>
      {waits.length > 0 && (
        <section aria-label={O.waitsUs}>
          <ul className="grid gap-0.5">
            {waits.map((one) => (
              <li key={`${one.kind}-${one.on?.kind}-${one.on?.no}`}>
                <OurWait wait={one} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {home.waits.length > 0 && (
        <List name={O.waitsThem}>
          {home.waits.map((one) => (
            <li key={`${one.kind}-${one.on.kind}-${one.on.no}`}>
              <TheirWait wait={one} />
            </li>
          ))}
        </List>
      )}
      {drafts.length + hidden.length > 0 && (
        <List name={O.unseen}>
          {drafts.map((one) => (
            <li key={one.id}>
              <Draft draft={one} home={home} />
            </li>
          ))}
          {hidden.map((one) => (
            <li key={`${one.kind}-${one.no}`}>
              <Line to={windowOf(one)} name={one.name} line={O.hidden[one.kind]} />
            </li>
          ))}
        </List>
      )}
      <Notes notes={notes} />
      {home.letter && (
        <section aria-label={O.letter} className="grid gap-2 border border-grey-2 bg-grey-1 p-4">
          <h2 className="text-lead font-medium">{O.letter}</h2>
          <p className="text-pretty">{home.letter.text}</p>
          <p className="text-grey-5">{nameOf(home.letter.signed_by)}</p>
        </section>
      )}
    </>
  );
}

function List({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section aria-label={name} className="grid gap-2">
      <h2 className="text-lead font-medium">{name}</h2>
      <ul className="divide-y divide-grey-2 border-y border-t-grey-3 border-b-grey-2">
        {children}
      </ul>
    </section>
  );
}

const windowOf = ({ kind, no }: { kind: string; no: number }): HubWindow | null =>
  kind === "stage" || kind === "meeting"
    ? { kind, no, step: null }
    : kind === "request"
      ? { kind, no }
      : null;

/** "28 Aralık 14.00", in the customer's hours. */
const moment = (at: string) => {
  const { day, time } = placeInTime(at);
  return `${dayMonth(day)} ${time}`;
};

function OurWait({ wait: w }: { wait: HubOursWait }) {
  const { today } = useFrame();
  const day = w.at && dayMonth(placeInTime(w.at).day);
  const said = {
    late: () => [w.on?.name, w.day && O.late(daysBetween(w.day, today))],
    answer: () => [
      w.on?.name,
      w.at && (Date.parse(w.at) < Date.now() ? O.answerLate : O.answerUntil)(moment(w.at)),
    ],
    sent_back: () => [w.on?.name, day && O.sentBack(day)],
    no_meeting: () => [O.noMeeting, day ? O.lastMeeting(day) : O.neverMet],
    away: () => [O.away, day ? O.lastVisit(day) : O.neverHere],
  }[w.kind]();
  const inside = <span>{said[1]}</span>;
  // The two that are about the customer as a whole lead to the page where it is changed.
  if (!w.on)
    return (
      <WaitCard
        to={null}
        page={pageAt(w.kind === "no_meeting" ? "gorusmeler" : "kisiler")}
        name={said[0] ?? ""}
      >
        {inside}
      </WaitCard>
    );
  return (
    <WaitCard to={windowOf(w.on)} name={said[0] ?? ""} product={w.product?.product}>
      {inside}
    </WaitCard>
  );
}

function TheirWait({ wait: w }: { wait: HubWait }) {
  const words = w.date
    ? `${dayMonth(w.date.from)} yerine ${dayMonth(w.date.to)}`
    : w.due && O.until(dayMonth(w.due));
  return (
    <Line
      to={windowOf(w.on)}
      name={w.on.name}
      line={[O.theirKind[w.kind], words].filter(Boolean).join(", ")}
      product={w.product?.product}
    />
  );
}

/** A change that is not published: what it is about, and whose it is. */
function Draft({ draft: d, home }: { draft: HubOursDraft; home: HubHome }) {
  const stage = home.products.flatMap((one) => one.stages).find((one) => one.no === d.stage);
  const what = O.draft[d.object] ?? O.change;
  return (
    <Line
      to={d.stage === null ? null : { kind: "stage", no: d.stage, step: null }}
      name={stage?.name ?? what}
      line={`${stage ? what : O.change}, ${O.notPublished(d.by ? nameOf(d.by) : "newworker")}`}
    />
  );
}

/** One row that opens its thing; without a window it opens the plan. */
function Line({
  to,
  name,
  line,
  product,
}: {
  to: HubWindow | null;
  name: string;
  line?: string;
  product?: string;
}) {
  const inside = (
    <>
      <span className="grid min-w-0 flex-1">
        <span className="font-medium text-pretty">{name}</span>
        <span className="flex flex-wrap gap-x-3 text-grey-6">
          {product && <ProductName product={product} />}
          {line}
        </span>
      </span>
      <ChevronRight
        aria-hidden="true"
        size={18}
        strokeWidth={2}
        className="flex-none text-grey-5"
      />
    </>
  );
  const className = "flex items-center gap-3 py-2.5 hov:bg-grey-1 prs:bg-grey-2";
  return to ? (
    <WinLink to={to} className={className}>
      {inside}
    </WinLink>
  ) : (
    <PageLink to={pageAt("plan")} className={className}>
      {inside}
    </PageLink>
  );
}
