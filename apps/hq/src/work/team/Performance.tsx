// Performans: is the team worth its money, and what would one change? (screens.md, 5e). Figures, gates, money, what
// was advised beside what was decided, where the findings came from, and the tests of quality.

import type { WorkPerformance } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { BareButton } from "../../ui/parts/Bare.js";
import { performanceQuery, teamQuery } from "../api.js";
import { at } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Nothing, Panel } from "../kit/Panel.js";
import { Bar, Word } from "../kit/Say.js";
import { type Column, Table } from "../kit/Table.js";
import { count, date, share, usd } from "../say.js";
import { TeamFrame, useTeamKey } from "./TeamFrame.js";

export function Performance() {
  return <TeamFrame tab="performance">{() => <Body />}</TeamFrame>;
}

function Body() {
  const key = useTeamKey();
  const asked = useQuery(performanceQuery(key));
  return (
    <Ask of={asked} rows={10}>
      {(data) => <Report data={data} />}
    </Ask>
  );
}

function Report({ data }: { data: WorkPerformance }) {
  return (
    <>
      <p className="text-grey-5">
        {data.period.name}: {date(data.period.from)} ile {date(data.period.to)} arası.
      </p>
      <Figures figures={data.figures} />
      <Gates gates={data.gates} />
      <div className="grid grid-cols-2 items-start gap-6 max-bar:grid-cols-1">
        <Weeks weeks={data.cost.byWeek} />
        <Stages stages={data.cost.byStage} />
      </div>
      <Agreement agreement={data.agreement} />
      <Sources sources={data.sources} />
      <Tests tests={data.tests} />
    </>
  );
}

/** Under this many cases a share says little. */
const FEW = 5;
/** Whether the largest number of "2 kararın 1’i" is that small. */
export const fewIn = (of: string) => {
  const numbers = (of.match(/\d[\d.]*/g) ?? []).map((n) => Number(n.replaceAll(".", "")));
  return numbers.length > 0 && Math.max(...numbers) < FEW;
};

function Figures({ figures }: { figures: WorkPerformance["figures"] }) {
  const [how, setHow] = useState<string | null>(null);
  const open = figures.find((one) => one.key === how);
  if (figures.length === 0) return null;
  return (
    <section aria-label="Ana sayılar" className="border border-grey-2 bg-grey-1">
      <div className="grid grid-cols-4 max-bar:grid-cols-2">
        {figures.map((figure) => (
          <div key={figure.key} className="grid min-w-0 content-start gap-1 p-4">
            <BareButton
              expanded={how === figure.key}
              label={`${figure.name}: nasıl sayılır`}
              onPress={() => setHow(how === figure.key ? null : figure.key)}
              className="lbl-plain max-w-full justify-self-start truncate text-left text-grey-5 underline decoration-grey-4 underline-offset-3 hov:text-paper"
            >
              {figure.name}
            </BareButton>
            <span className="text-head font-medium text-paper tabular-nums">{figure.value}</span>
            {figure.of && (
              <span className="lbl-plain whitespace-normal text-grey-6">
                {figure.of}
                {fewIn(figure.of) && ". Az örnek var, kesin sayılmaz."}
              </span>
            )}
            {figure.before && <span className="lbl-plain text-grey-5">önceki {figure.before}</span>}
          </div>
        ))}
      </div>
      {open && (
        <p className="border-t border-grey-2 px-4 py-3 text-grey-6">
          <span className="text-paper">{open.name}: </span>
          {open.how}
        </p>
      )}
    </section>
  );
}

type Gate = WorkPerformance["gates"][number];

function Gates({ gates }: { gates: Gate[] }) {
  const columns: Column<Gate>[] = [
    {
      key: "name",
      head: "Kapı",
      cell: (g) => <span className="text-paper">{g.name}</span>,
      wide: "w-32",
    },
    { key: "seen", head: "Gelen", cell: (g) => count(g.seen), wide: "w-20", right: true },
    {
      key: "passed",
      head: "Geçen",
      cell: (g) => (
        <span className="flex items-center gap-3">
          <Bar value={g.passed} of={g.seen} className="min-w-0 flex-1" />
          <span className="w-18 flex-none text-right tabular-nums">
            {count(g.passed)} <span className="text-grey-5">{share(g.passed, g.seen)}</span>
          </span>
        </span>
      ),
      wide: "w-56 max-rail:w-36",
      phone: true,
    },
    { key: "stopped", head: "Duran", cell: (g) => count(g.stopped), wide: "w-18", right: true },
    {
      key: "asked",
      head: "Size sorulan",
      cell: (g) => count(g.asked),
      wide: "w-28",
      right: true,
      extra: true,
    },
    {
      key: "why",
      head: "En sık neden",
      // A reason stands only where something stopped or was asked.
      cell: (g) =>
        g.stopped + g.asked > 0 ? (
          <span className="pl-4" title={g.topReason ?? undefined}>
            {g.topReason ?? <Word>Neden yazılmamış</Word>}
          </span>
        ) : null,
      extra: true,
    },
  ];
  return (
    <Panel title="Kapılar">
      {gates.length === 0 ? (
        <Nothing line="Bu dönemde bir kapıdan geçen olmadı." />
      ) : (
        <Table label="Kapılar" rows={gates} columns={columns} keyOf={(g) => g.key} />
      )}
    </Panel>
  );
}

/** A name, a bar as long as its share of the largest, and the number. */
function Bars({ rows }: { rows: { name: string; value: number; says: string }[] }) {
  const most = Math.max(0, ...rows.map((row) => row.value));
  return (
    <ul>
      {rows.map((row) => (
        <li
          key={row.name}
          className="grid grid-cols-[104px_minmax(0,1fr)_auto] items-center gap-3 border-b border-grey-2 px-4 py-2 last:border-b-0"
        >
          <span className="truncate text-grey-6" title={row.name}>
            {row.name}
          </span>
          <Bar value={row.value} of={most} />
          <span className="min-w-28 text-right text-paper tabular-nums">{row.says}</span>
        </li>
      ))}
    </ul>
  );
}

function Weeks({ weeks }: { weeks: WorkPerformance["cost"]["byWeek"] }) {
  return (
    <Panel title="Haftalara göre maliyet">
      {weeks.length === 0 ? (
        <Nothing line="Bu dönemde harcama olmadı." />
      ) : (
        <Bars
          rows={weeks.map((week) => ({
            name: date(week.from),
            value: week.usd,
            says: `${usd(week.usd)} · ${count(week.files)} dosya`,
          }))}
        />
      )}
    </Panel>
  );
}

function Stages({ stages }: { stages: WorkPerformance["cost"]["byStage"] }) {
  return (
    <Panel title="Aşamalara göre maliyet">
      {stages.length === 0 ? (
        <Nothing line="Bu dönemde harcama olmadı." />
      ) : (
        <Bars rows={stages.map((s) => ({ name: s.name, value: s.usd, says: usd(s.usd) }))} />
      )}
    </Panel>
  );
}

type Pair = WorkPerformance["agreement"]["rows"][number];

/** The service counts the pairs and does not name their cases: a row leads to the list, at the decision's own stage. */
function Agreement({ agreement }: { agreement: WorkPerformance["agreement"] }) {
  const key = useTeamKey();
  const stages = useQuery(teamQuery(key)).data?.stages ?? [];
  const columns: Column<Pair>[] = [
    {
      key: "advice",
      head: "Ekibin önerisi",
      cell: (r) => <span className="text-paper">{r.advice}</span>,
    },
    { key: "decision", head: "Verilen karar", cell: (r) => r.decision, phone: true },
    {
      key: "same",
      head: "Uyum",
      cell: (r) => <Word tone={r.same ? "quiet" : "plain"}>{r.same ? "Aynı" : "Farklı"}</Word>,
      wide: "w-24",
    },
    { key: "n", head: "Kaç kez", cell: (r) => count(r.n), wide: "w-24", right: true, phone: true },
  ];
  return (
    <Panel
      title="Öneri ve karar"
      side={
        agreement.decided > 0 && (
          <span className="lbl-plain text-grey-5">
            {count(agreement.decided)} karardan {count(agreement.same)} tanesi öneriyle aynı
          </span>
        )
      }
    >
      {agreement.rows.length === 0 ? (
        <Nothing line="Bu dönemde bir karar verilmedi." />
      ) : (
        <Table
          label="Öneri ve karar"
          rows={agreement.rows}
          columns={columns}
          keyOf={(r) => `${r.advice}/${r.decision}`}
          to={(r) => ({
            to: at.cases(key),
            search: { asama: stages.find((stage) => stage.name === r.decision)?.key },
            label: `${r.decision} dosyaları`,
          })}
        />
      )}
    </Panel>
  );
}

type Family = WorkPerformance["sources"][number];

function Sources({ sources }: { sources: Family[] }) {
  const columns: Column<Family>[] = [
    {
      key: "family",
      head: "Kaynak türü",
      cell: (s) => <span className="text-paper">{s.family}</span>,
    },
    { key: "pages", head: "Okunan sayfa", cell: (s) => count(s.pages), wide: "w-32", right: true },
    {
      key: "shut",
      head: "Açılmayan",
      cell: (s) => count(s.shut),
      wide: "w-28",
      right: true,
      extra: true,
    },
    { key: "claims", head: "Bulgu", cell: (s) => count(s.claims), wide: "w-20", right: true },
    {
      key: "held",
      head: "Doğrulanan",
      cell: (s) => (
        <span className="tabular-nums">
          {count(s.held)} <span className="text-grey-5">{share(s.held, s.claims)}</span>
        </span>
      ),
      wide: "w-32",
      right: true,
      phone: true,
    },
  ];
  return (
    <Panel title="Kaynak verimi">
      {sources.length === 0 ? (
        <Nothing line="Bu dönemde bir sayfa okunmadı." />
      ) : (
        <Table label="Kaynak verimi" rows={sources} columns={columns} keyOf={(s) => s.family} />
      )}
    </Panel>
  );
}

type Test = WorkPerformance["tests"][number];

function Tests({ tests }: { tests: Test[] }) {
  const columns: Column<Test>[] = [
    {
      key: "name",
      head: "Test",
      cell: (t) => <span className="text-paper">{t.name}</span>,
      wide: "w-52",
    },
    {
      key: "asks",
      head: "Neye bakar",
      cell: (t) => <span title={t.asks}>{t.asks}</span>,
      extra: true,
    },
    {
      key: "value",
      head: "Sonuç",
      cell: (t) =>
        t.value === null ? (
          <Word>Henüz ölçülmedi</Word>
        ) : (
          <span title={t.on ? date(t.on) : undefined}>
            <Word tone={t.ok === null ? "plain" : t.ok ? "good" : "bad"}>
              {t.value}
              {t.ok !== null && (t.ok ? ", tutuyor" : ", tutmuyor")}
            </Word>
          </span>
        ),
      wide: "w-44 max-rail:w-32",
      phone: true,
    },
    { key: "target", head: "Hedef", cell: (t) => t.target, wide: "w-32", right: true },
  ];
  return (
    <Panel title="Kalite testleri">
      {tests.length === 0 ? (
        <Nothing line="Bu ekip için bir test tanımlanmadı." />
      ) : (
        <Table label="Kalite testleri" rows={tests} columns={columns} keyOf={(t) => t.key} />
      )}
    </Panel>
  );
}
