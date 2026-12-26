// Genel bakış: what waits for the person, how the teams stand, what happened (docs/workspace/screens.md, 1). Work starts
// in a team's own row, and no team is named by this file.

import type { WorkHome } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { ProductMark } from "../../hub/ProductName.js";
import { homeQuery } from "../api.js";
import { useWay } from "../crumbs.js";
import { at, L } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Events } from "../kit/Events.js";
import { Page } from "../kit/Page.js";
import { Panel } from "../kit/Panel.js";
import { Bar, Word } from "../kit/Say.js";
import { StartButton } from "../kit/Start.js";
import { type Column, Table } from "../kit/Table.js";
import { Waiting } from "../kit/Waiting.js";
import { useFrame } from "../Shell.js";
import { count, since, usd } from "../say.js";
import { W } from "../words.js";

type Team = WorkHome["teams"][number];
/** The first look holds this many; the rest is one press away. */
const WAITS = 5;
const EVENTS = 6;

export function Home() {
  useWay([{ label: W.pages.home }]);
  const home = useQuery(homeQuery);
  return (
    <Page title={W.pages.home}>
      <Ask of={home} rows={10}>
        {({ waits: all, teams, events }) => {
          const waits = all.filter((one) => one.mine);
          return (
            <>
              <Panel
                title="Sizi bekleyenler"
                count={waits.length || undefined}
                link={
                  waits.length > WAITS
                    ? { to: at.approvals(), label: W.all(waits.length) }
                    : undefined
                }
              >
                <Waiting asks={waits.slice(0, WAITS)} />
              </Panel>
              <Panel title={W.teams}>
                <Teams teams={teams} />
              </Panel>
              <Panel title="Son olaylar" link={{ to: at.log, label: W.pages.log }}>
                <Events events={events.slice(0, EVENTS)} />
              </Panel>
            </>
          );
        }}
      </Ask>
    </Page>
  );
}

function Of({
  value,
  of,
  say,
  unit,
}: {
  value: number;
  of: number | null;
  say: (n: number) => string;
  unit?: string;
}) {
  return (
    <span className="grid gap-1.5 pr-4">
      <span className="text-paper tabular-nums">
        {say(value)}
        {of !== null && <span className="text-grey-5"> / {say(of)}</span>}
        {unit && <span className="text-grey-5"> {unit}</span>}
      </span>
      {of !== null && <Bar value={value} of={of} />}
    </span>
  );
}

function Teams({ teams }: { teams: Team[] }) {
  const { can } = useFrame();
  const columns: Column<Team>[] = [
    {
      key: "team",
      head: "Ekip",
      cell: (team) => (
        <span className="flex min-w-0 items-center gap-3">
          <ProductMark product={team.product} className="size-5" />
          <span className="truncate font-medium text-paper">{team.name}</span>
        </span>
      ),
      wide: "w-60",
    },
    {
      key: "now",
      head: "Şu an",
      cell: (team) =>
        team.running > 0 ? (
          <Word tone="live">{`${team.running} çalışma sürüyor`}</Word>
        ) : (
          "Çalışan iş yok"
        ),
      wide: "w-44",
    },
    {
      key: "files",
      head: "Bu ay biten dosya",
      cell: ({ month }) => <Of value={month.files} of={month.filesPlanned} say={count} />,
      wide: "w-40",
      extra: true,
    },
    {
      key: "money",
      head: "Bu ay harcama",
      cell: ({ month }) => <Of value={month.costUsd} of={month.limitUsd} say={usd} />,
      wide: "w-44",
    },
    {
      key: "last",
      head: "Son sonuç",
      cell: ({ last }) =>
        last ? (
          <span title={last.line}>
            {last.line} <span className="text-grey-5">· {since(last.at)} önce</span>
          </span>
        ) : (
          "Henüz sonuç yok"
        ),
      extra: true,
    },
    ...(can.start
      ? [
          {
            key: "start",
            head: "Başlat",
            cell: (team: Team) => <StartButton team={team.key} />,
            wide: "w-40 max-rail:w-38",
            right: true,
            acts: true,
            phone: true,
          },
        ]
      : []),
  ];
  return (
    <>
      <Table
        label={W.teams}
        rows={teams}
        columns={columns}
        keyOf={(team) => team.key}
        productOf={(team) => team.product}
        to={(team) => ({ to: at.team(team.key), label: team.name })}
        tall
      />
      <div className="flex h-11 items-center border-t border-grey-2 px-4">
        <L to={at.catalogue} className="text-grey-6 hov:text-paper">
          + {W.pages.catalogue}
        </L>
      </div>
    </>
  );
}
