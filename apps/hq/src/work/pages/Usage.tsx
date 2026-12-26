// Kullanım: the month's money by team with its limit, by day, and the runs that cost most.

import type { WorkUsage } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { ProductMark } from "../../hub/ProductName.js";
import { usageQuery } from "../api.js";
import { useWay } from "../crumbs.js";
import { at } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Page } from "../kit/Page.js";
import { Nothing, Panel } from "../kit/Panel.js";
import { RunRows } from "../kit/Runs.js";
import { Bar } from "../kit/Say.js";
import { type Column, Table } from "../kit/Table.js";
import { count, date, usd, usdOf } from "../say.js";
import { W } from "../words.js";

type Team = WorkUsage["teams"][number];

export function Usage() {
  useWay([{ label: W.pages.usage }]);
  const usage = useQuery(usageQuery);
  return (
    <Page title={W.pages.usage} facts={usage.data?.month.name}>
      <Ask of={usage} rows={8}>
        {(data) => (
          <>
            <Teams teams={data.teams} />
            <Days days={data.byDay} />
            <Panel title="En çok harcayan çalışmalar">
              <RunRows runs={data.runs} empty="Bu ay bir çalışma olmadı." />
            </Panel>
          </>
        )}
      </Ask>
    </Page>
  );
}

function Teams({ teams }: { teams: Team[] }) {
  const columns: Column<Team>[] = [
    {
      key: "team",
      head: "Ekip",
      cell: (t) => (
        <span className="flex min-w-0 items-center gap-3">
          <ProductMark product={t.product} className="size-5" />
          <span className="truncate font-medium text-paper">{t.name}</span>
        </span>
      ),
      wide: "w-60",
    },
    { key: "runs", head: "Çalışma", cell: (t) => count(t.runs), wide: "w-24", right: true },
    { key: "files", head: "Biten dosya", cell: (t) => count(t.files), wide: "w-28", right: true },
    {
      key: "cost",
      head: "Harcama",
      cell: (t) => (
        <span className="flex items-center gap-4 pl-6 max-rail:pl-0">
          {t.limitUsd !== null && (
            <Bar value={t.costUsd} of={t.limitUsd} className="min-w-0 flex-1 max-rail:hidden" />
          )}
          <span className="ml-auto flex-none text-paper tabular-nums">
            {t.limitUsd === null ? usd(t.costUsd) : usdOf(t.costUsd, t.limitUsd)}
          </span>
        </span>
      ),
      phone: true,
    },
  ];
  return (
    <Panel title="Ekiplere göre">
      {teams.length === 0 ? (
        <Nothing line="Henüz bir ekip yok." />
      ) : (
        <Table
          label="Ekiplere göre harcama"
          rows={teams}
          columns={columns}
          keyOf={(t) => t.key}
          productOf={(t) => t.product}
          to={(t) => ({ to: at.team(t.key), label: t.name })}
          tall
        />
      )}
    </Panel>
  );
}

/** A bar a day, as tall as its share of the dearest day. Each says its own sum. */
function Days({ days }: { days: WorkUsage["byDay"] }) {
  const most = Math.max(0, ...days.map((day) => day.usd));
  if (most === 0)
    return (
      <Panel title="Güne göre">
        <Nothing line="Bu ay henüz harcama olmadı." />
      </Panel>
    );
  const width = 100 / days.length;
  return (
    <Panel
      title="Güne göre"
      side={<span className="lbl-plain text-grey-5">En pahalı gün {usd(most)}</span>}
      flush={false}
    >
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        role="img"
        aria-label={`Güne göre harcama, en pahalı gün ${usd(most)}`}
        className="block h-28 w-full"
      >
        {days.map((day, i) => (
          <rect
            key={day.on}
            x={i * width + width * 0.15}
            width={width * 0.7}
            y={40 - Math.max((day.usd / most) * 40, day.usd > 0 ? 1 : 0.4)}
            height={Math.max((day.usd / most) * 40, day.usd > 0 ? 1 : 0.4)}
            className={day.usd > 0 ? "fill-grey-6" : "fill-grey-3"}
          >
            <title>{`${date(day.on)}: ${usd(day.usd)}`}</title>
          </rect>
        ))}
      </svg>
      <div className="lbl-plain flex justify-between pt-2 text-grey-5">
        <span>{date(days[0]?.on ?? "")}</span>
        <span>{date(days.at(-1)?.on ?? "")}</span>
      </div>
    </Panel>
  );
}
