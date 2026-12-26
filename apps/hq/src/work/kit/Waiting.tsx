// What waits for the person, as rows: the same on the home page and in a team. A press opens the question whole.

import type { WorkApproval } from "@hq/contracts";
import { ProductMark } from "../../hub/ProductName.js";
import { at } from "../go.js";
import { past, since } from "../say.js";
import { W } from "../words.js";
import { Named } from "./Face.js";
import { Nothing } from "./Panel.js";
import { Word } from "./Say.js";
import { type Column, Table } from "./Table.js";

/** What it is about: a company, or the team itself. On a phone the question stands under it, there is no room beside. */
function About({ ask: { about, team, ask } }: { ask: WorkApproval }) {
  return (
    <span className="grid min-w-0 max-rail:py-2">
      {about ? (
        <Named face={about} />
      ) : (
        <span className="flex min-w-0 items-center gap-3">
          <span className="grid size-6 flex-none place-items-center">
            <ProductMark product={team.product} className="size-4" />
          </span>
          <span className="truncate font-medium text-paper">{team.name}</span>
        </span>
      )}
      <span className="lbl-plain pl-9 whitespace-normal text-grey-5 rail:hidden">{ask}</span>
    </span>
  );
}

export function Waiting({
  asks,
  team = true,
  short = false,
}: {
  asks: WorkApproval[];
  team?: boolean;
  /** In a panel beside others: no reason, no heads. */
  short?: boolean;
}) {
  if (asks.length === 0) return <Nothing line="Sizi bekleyen bir şey yok." />;
  const columns: Column<WorkApproval>[] = [
    {
      key: "about",
      head: "Konu",
      cell: (ask) => <About ask={ask} />,
      wide: short ? undefined : "w-60",
    },
    {
      key: "kind",
      head: "İstenen",
      cell: (ask) => <Word tone={ask.mine ? "waits" : "quiet"}>{W.ask[ask.kind]}</Word>,
      wide: "w-24",
    },
    ...(short
      ? []
      : [
          {
            key: "why",
            head: "Neden",
            cell: (ask: WorkApproval) => (ask.kind === "memory" ? ask.ask : ask.why),
          },
        ]),
    ...(team
      ? [
          {
            key: "team",
            head: "Ekip",
            cell: (ask: WorkApproval) => <span className="text-grey-5">{ask.team.name}</span>,
            wide: "w-40",
            extra: true,
          },
        ]
      : []),
    {
      key: "since",
      head: "Bekliyor",
      cell: (ask) => (
        <Word tone={ask.due && past(ask.due) ? "bad" : "quiet"}>{since(ask.since)}</Word>
      ),
      wide: "w-22 max-rail:w-18",
      right: true,
      phone: true,
    },
  ];
  return (
    <Table
      label="Sizi bekleyenler"
      headless={short}
      rows={asks}
      columns={columns}
      keyOf={(ask) => ask.id}
      to={(ask) => ({ to: at.approvals(ask.id), label: `${W.ask[ask.kind]}: ${ask.ask}` })}
    />
  );
}
