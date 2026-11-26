// Brains: every Brain but our own, grouped by where the company stands with us.

import type { BrainCard } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { brainsQuery } from "../api/queries.js";
import { NoAnswer, Note, Page } from "../ui/bits.js";
import { NewBrain } from "./NewBrain.js";

const GROUPS = [
  { state: "customer", label: "CUSTOMERS" },
  { state: "prospect", label: "PROSPECTS" },
  { state: "target", label: "TARGETS" },
  { state: "sector", label: "SECTOR BRAINS" },
] as const;

const dayParts = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** "2026-12-03" becomes "Thu 3 Dec". */
export function shortDay(day: string): string {
  const parts = dayParts.formatToParts(new Date(`${day}T00:00:00Z`));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("weekday")} ${part("day")} ${part("month")}`;
}

// On the phone a row is two lines: the name and sector, then the numbers with their words.
// From the desk width up it is a table row.
const cell = "desk:h-9 desk:px-[7px] desk:first:pl-pad desk:last:pr-pad";
const head = `lbl h-row px-[7px] text-left font-medium text-faint first:pl-pad last:pr-pad`;
const number = `num whitespace-nowrap text-quiet max-desk:row-start-2 ${cell}`;

function Row({ brain }: { brain: BrainCard }) {
  return (
    <tr className="relative border-t border-line -outline-offset-1 hover:bg-hover has-[a:focus-visible]:outline has-[a:focus-visible]:outline-violet max-desk:grid max-desk:grid-cols-[11px_minmax(0,1fr)_auto_auto] max-desk:items-center max-desk:gap-x-2.5 max-desk:gap-y-2 max-desk:px-pad max-desk:py-2.5">
      <td className={cell}>
        <i
          aria-hidden="true"
          className={`block size-square border ${brain.state === "customer" ? "border-text bg-text" : "border-quiet"}`}
        />
      </td>
      <td className={`min-w-0 ${cell}`}>
        <Link
          to="/brains/$slug"
          params={{ slug: brain.slug }}
          className="block truncate font-semibold outline-none after:absolute after:inset-0"
        >
          {brain.name}
        </Link>
      </td>
      <td
        className={`truncate text-quiet max-desk:col-span-2 max-desk:max-w-[40vw] max-desk:justify-self-end ${cell}`}
      >
        {brain.sector}
      </td>
      <td className={`max-desk:col-start-3 ${number}`}>
        {brain.claims}
        <span className="desk:hidden">{brain.claims === 1 ? " claim" : " claims"}</span>
      </td>
      <td className={`max-desk:col-start-4 ${number}`}>
        {brain.gaps}
        <span className="desk:hidden">{brain.gaps === 1 ? " gap" : " gaps"}</span>
      </td>
      <td className={`truncate text-quiet max-desk:col-start-2 max-desk:row-start-2 ${cell}`}>
        {brain.next_meeting && shortDay(brain.next_meeting)}
      </td>
    </tr>
  );
}

function Table({ brains }: { brains: readonly BrainCard[] }) {
  return (
    <div className="border border-line bg-panel">
      <table className="w-full table-fixed max-desk:block">
        <colgroup className="max-desk:hidden">
          <col className="w-[30px]" />
          <col />
          <col className="w-[24%]" />
          <col className="w-[78px]" />
          <col className="w-[62px]" />
          <col className="w-[20%]" />
        </colgroup>
        <thead className="max-desk:sr-only">
          <tr>
            <td />
            <th scope="col" className={head}>
              BRAIN
            </th>
            <th scope="col" className={head}>
              SECTOR
            </th>
            <th scope="col" className={head}>
              CLAIMS
            </th>
            <th scope="col" className={head}>
              GAPS
            </th>
            <th scope="col" className={head}>
              NEXT MEETING
            </th>
          </tr>
        </thead>
        {GROUPS.map((group) => {
          const rows = brains.filter((b) => b.state === group.state);
          if (rows.length === 0) return null;
          return (
            <tbody key={group.state} className="max-desk:block">
              <tr className="border-t border-line bg-band max-desk:flex max-desk:[tbody:first-of-type>&]:border-t-0">
                <th
                  colSpan={5}
                  scope="rowgroup"
                  className={`${head} max-desk:flex-1 max-desk:pt-2.5`}
                >
                  {group.label}
                </th>
                <td className="num pr-pad text-right text-faint max-desk:pt-2.5">{rows.length}</td>
              </tr>
              {rows.map((brain) => (
                <Row key={brain.id} brain={brain} />
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

export function Brains() {
  const brains = useQuery(brainsQuery);
  // Our own Brain is Home. It is never a row here.
  const others = brains.data?.brains.filter(
    (b) => b.kind !== "own" && GROUPS.some((g) => g.state === b.state),
  );
  return (
    <Page title="Brains" action={<NewBrain />}>
      {brains.isError ? (
        <NoAnswer onRetry={() => void brains.refetch()} />
      ) : others === undefined ? null : others.length === 0 ? (
        <Note>No Brains yet.</Note>
      ) : (
        <Table brains={others} />
      )}
    </Page>
  );
}
