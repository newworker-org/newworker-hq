// Beyinler: our own Brain first, then the others grouped by where the company stands with us.
// Archived Brains are not listed.

import type { BrainCard } from "@hq/contracts";
import { isClosedLife } from "@hq/contracts";
import { getRouteApi, Link } from "@tanstack/react-router";
import { brainsQuery, useAsked } from "../api/queries.js";
import { NewResearch } from "../research/StartWindow.js";
import { Page } from "../ui/bits.js";
import { shortDay } from "../ui/dates.js";
import { Empty, Unready } from "../ui/states.js";
import { NewBrain } from "./NewBrain.js";

const GROUPS = [
  { state: "ours", label: "Bizim Beynimiz" },
  { state: "customer", label: "Müşteriler" },
  { state: "prospect", label: "Adaylar" },
  { state: "target", label: "Hedefler" },
  { state: "sector", label: "Sektör Beyinleri" },
] as const;

const tr = (n: number) => n.toLocaleString("tr-TR");

// On the phone a row is two lines: the name and sector, then the numbers with their words.
// From the desk width up it is a table row.
const cell = "desk:h-9 desk:px-[7px] desk:first:pl-pad desk:last:pr-pad";
const head = "lbl h-row px-[7px] text-left font-medium text-grey-5 first:pl-pad last:pr-pad";
const number = `num whitespace-nowrap text-grey-6 max-desk:row-start-2 ${cell}`;

function Row({ brain }: { brain: BrainCard }) {
  return (
    <tr className="relative border-t border-grey-2 -outline-offset-2 outline-paper hover:bg-grey-2 has-[a:focus-visible]:outline-2 max-desk:grid max-desk:grid-cols-[11px_minmax(0,1fr)_auto_auto] max-desk:items-baseline max-desk:gap-x-2.5 max-desk:gap-y-2 max-desk:px-pad max-desk:py-2.5">
      <td className={cell}>
        <i
          aria-hidden="true"
          className={`block size-square border ${brain.state === "customer" ? "border-paper bg-paper" : "border-grey-5"}`}
        />
      </td>
      <td className={`min-w-0 ${cell}`}>
        {/* The whole row opens the Brain. On the phone a long name wraps, it is never cut. */}
        {brain.kind === "own" ? (
          <Link
            to="/map"
            className="block font-medium outline-none after:absolute after:inset-0 max-desk:break-words desk:truncate"
          >
            newworker
          </Link>
        ) : (
          <Link
            to="/brains/$slug"
            params={{ slug: brain.slug }}
            className="block font-medium outline-none after:absolute after:inset-0 max-desk:break-words desk:truncate"
          >
            {brain.name}
          </Link>
        )}
      </td>
      <td
        className={`truncate text-grey-6 max-desk:col-span-2 max-desk:max-w-[40vw] max-desk:justify-self-end ${cell}`}
      >
        {brain.sector}
      </td>
      <td className={`max-desk:col-start-3 max-desk:justify-self-end ${number}`}>
        {tr(brain.claims)}
        <span className="desk:hidden"> bilgi</span>
      </td>
      <td className={`max-desk:col-start-4 max-desk:justify-self-end ${number}`}>
        {brain.holes === undefined ? (
          "–"
        ) : (
          <>
            {tr(brain.holes)}
            <span className="desk:hidden"> boşluk</span>
          </>
        )}
      </td>
      <td className={`truncate text-grey-6 max-desk:col-start-2 max-desk:row-start-2 ${cell}`}>
        {brain.next_meeting && shortDay(brain.next_meeting)}
      </td>
    </tr>
  );
}

function Table({ brains }: { brains: readonly BrainCard[] }) {
  return (
    <div className="border border-grey-2 bg-night">
      <table className="w-full table-fixed max-desk:block">
        <colgroup className="max-desk:hidden">
          <col className="w-[30px]" />
          <col />
          <col className="w-[24%]" />
          <col className="w-[78px]" />
          <col className="w-[84px]" />
          <col className="w-[20%]" />
        </colgroup>
        <thead className="max-desk:sr-only">
          <tr>
            <td />
            {["Beyin", "Sektör", "Bilgi", "Boşluk", "Sonraki görüşme"].map((name) => (
              <th key={name} scope="col" className={head}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        {GROUPS.map((group) => {
          const rows = brains.filter((b) => b.state === group.state);
          if (rows.length === 0) return null;
          return (
            <tbody key={group.state} className="max-desk:block">
              <tr className="border-t border-grey-2 bg-grey-1 max-desk:flex max-desk:[tbody:first-of-type>&]:border-t-0">
                <th
                  colSpan={5}
                  scope="rowgroup"
                  className={`${head} max-desk:flex-1 max-desk:pt-2.5`}
                >
                  {group.label}
                </th>
                <td className="num pr-pad text-right text-grey-5 max-desk:pt-2.5">
                  {tr(rows.length)}
                </td>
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

const route = getRouteApi("/brains");

export function Brains() {
  const asked = useAsked(brainsQuery);
  const search = route.useSearch();
  // Our own Brain is the first group. A closed Brain (archived, or to be deleted) is not listed.
  const others = asked.data?.brains.filter(
    (b) => !isClosedLife(b.life) && GROUPS.some((g) => g.state === b.state),
  );
  return (
    <Page
      title="Beyinler"
      action={
        <div className="flex items-center gap-2">
          <NewResearch startOpen={search.arastir === 1} />
          <NewBrain startOpen={search.yeni === 1} />
        </div>
      }
    >
      {others === undefined ? (
        <Unready asked={asked} />
      ) : others.length === 0 ? (
        <Empty what="Henüz Beyin yok. Eklediğiniz Beyinler burada görünür." />
      ) : (
        <Table brains={others} />
      )}
    </Page>
  );
}
