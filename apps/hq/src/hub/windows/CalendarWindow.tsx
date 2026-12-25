// "Takvim adresi": the private address a calendar program reads all meetings from. It is shown once, when it is made; a
// new one stops the one before.

import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { calendarQuery, sayFailure, useAct } from "../api.js";
import { fullDay, placeInTime } from "../dates.js";
import { inText } from "../WinLink.js";
import { W } from "../words.js";
import { Reading } from "./bits.js";
import { Foot } from "./MeetingWindow.js";

export function CalendarBody({ address }: { address: string | null }) {
  const query = useQuery(calendarQuery);
  if (address) return <Address path={address} />;
  if (!query.data) return <Reading query={query} blocks={["h-12 w-full"]} />;
  const { since } = query.data;
  return (
    <div className="grid gap-2 p-6 max-rail:p-4">
      {since ? (
        <>
          <p>{W.calendarSince(fullDay(placeInTime(since).day))}</p>
          <p className="text-grey-6">{W.calendarRenews}</p>
        </>
      ) : (
        <p>{W.calendarWhat}</p>
      )}
    </div>
  );
}

function Address({ path }: { path: string }) {
  const whole = new URL(path, window.location.origin).href;
  const text = useRef<HTMLParagraphElement>(null);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(whole);
      setCopied(true);
    } catch {
      // No clipboard: the address is marked, ready for the keys.
      if (text.current) window.getSelection()?.selectAllChildren(text.current);
    }
  };
  return (
    <div className="grid gap-3 p-6 max-rail:p-4">
      <p ref={text} className="select-all border border-grey-3 bg-grey-1 p-3 break-all">
        {whole}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <Button
          kind="main"
          label={W.copy}
          done={copied ? W.copied : undefined}
          onPress={() => void copy()}
        />
        <a href={whole.replace(/^https?:/, "webcal:")} className={inText}>
          {W.openInCalendar}
        </a>
      </div>
      <p className="text-grey-6">{W.calendarOnce}</p>
    </div>
  );
}

export function CalendarFoot({
  has,
  onAddress,
}: {
  has: boolean;
  onAddress: (path: string) => void;
}) {
  const make = useAct("new_calendar");
  return (
    <Foot>
      <Button
        kind="main"
        label={has ? W.newAddress : W.makeAddress}
        loading={make.isPending}
        error={make.error ? sayFailure(make.error) : undefined}
        onPress={() => make.mutate({}, { taken: (answer) => onAddress(answer.path) })}
      />
    </Foot>
  );
}
