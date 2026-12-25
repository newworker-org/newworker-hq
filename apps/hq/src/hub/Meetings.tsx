// Görüşmeler: the ones to come at the left, the past ones as a list at the right. Each opens in its window.

import type { HubMeetingShort } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { H1 } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { meetingsQuery } from "./api.js";
import { dayName, howFar, placeInTime, yearOf } from "./dates.js";
import { usePageTitle } from "./Frame.js";
import { useHubNav } from "./nav.js";
import { ProductName } from "./ProductName.js";
import { isOurs } from "./place.js";
import { WinLink } from "./WinLink.js";
import { Leaf, Quiet, Reading, useFrame } from "./windows/bits.js";
import { W } from "./words.js";

export function Meetings() {
  usePageTitle(W.tabs.meetings);
  const nav = useHubNav();
  const query = useQuery(meetingsQuery);
  const all = query.data?.meetings ?? [];
  // The next one first; the past from the newest.
  const coming = all.filter((one) => one.state === "planned").reverse();
  const past = all.filter((one) => one.state !== "planned");
  return (
    <div className="grid gap-6 px-4.5 py-6 max-rail:gap-5 max-rail:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <H1 className="text-title outline-none">{W.tabs.meetings}</H1>
        <Button
          kind="main"
          label={W.askMeeting}
          closed={isOurs()}
          onPress={() => nav.open({ kind: "ask" })}
        />
      </div>
      {!query.data ? (
        <Reading query={query} blocks={["h-40 w-full", "h-60 w-full"]} />
      ) : (
        <div className="grid items-start gap-x-10 gap-y-8 side:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
          <section className="grid gap-3">
            <h2 className="text-lead font-medium">{W.planned}</h2>
            {coming.length === 0 && <Quiet>{W.noPlanned}</Quiet>}
            {coming.map((one) => (
              <Coming key={one.id} meeting={one} />
            ))}
          </section>
          <section className="grid gap-3">
            <h2 className="text-lead font-medium">{W.past}</h2>
            {past.length === 0 ? (
              <Quiet>{W.noPast}</Quiet>
            ) : (
              <ul className="border-t border-grey-3">
                {past.map((one) => (
                  <li key={one.id} className="border-b border-grey-2">
                    <Past meeting={one} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function Coming({ meeting: m }: { meeting: HubMeetingShort }) {
  const { today } = useFrame();
  const { day, time } = placeInTime(m.starts_at);
  return (
    <WinLink
      to={{ kind: "meeting", no: m.no, step: null }}
      className="flex items-center gap-4 border border-grey-3 bg-grey-1 p-4 hov:border-paper prs:bg-grey-2"
    >
      <Leaf day={day} look="meet" />
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="text-lead font-medium">{m.title}</span>
        {m.about && <span className="truncate">{m.about}</span>}
        <span className="text-grey-6">
          {dayName(day)} {time}, {W.place[m.place]}
        </span>
        <span className="flex flex-wrap gap-x-4 text-grey-5">
          {m.product && <ProductName product={m.product.product} />}
          <span className="rail:hidden">{howFar(day, today)}</span>
          {m.points > 0 && <span>{W.count.points(m.points)}</span>}
        </span>
      </span>
      <span className="flex-none self-start text-grey-6 max-rail:hidden">{howFar(day, today)}</span>
    </WinLink>
  );
}

function Past({ meeting: m }: { meeting: HubMeetingShort }) {
  const { today } = useFrame();
  const { day } = placeInTime(m.starts_at);
  return (
    <WinLink
      to={{ kind: "meeting", no: m.no, step: null }}
      className="flex items-center gap-4 py-3 pr-3 hov:bg-grey-1 prs:bg-grey-2"
    >
      <Leaf day={day} />
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="font-medium">{m.title}</span>
        {m.about && <span className="truncate text-grey-6">{m.about}</span>}
        <span className="flex flex-wrap gap-x-4 text-grey-5">
          {m.product && <ProductName product={m.product.product} />}
          {yearOf(day) !== yearOf(today) && <span>{yearOf(day)}</span>}
        </span>
      </span>
      <span className="flex-none text-right text-grey-6">
        {m.state === "cancelled" ? (
          W.cancelled
        ) : m.notes === "draft" ? (
          <span className="bg-(--nw-wait-soft) px-2 py-0.5 text-(--nw-wait-word)">
            {W.noteComing}
          </span>
        ) : m.decisions > 0 ? (
          W.count.decisions(m.decisions)
        ) : null}
      </span>
    </WinLink>
  );
}
