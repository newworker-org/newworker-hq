// One run (screens.md, 9): its stages and gates in the order they happen. A stage opens its steps, a gate its checks.
// The two things a person may do, stop it or let it go on, are asked again where the button stands.

import type { WorkRun } from "@hq/contracts";
import { workRun } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { refusalOf, runQuery, useSend } from "../api.js";
import { useWay } from "../crumbs.js";
import { at, useGo } from "../go.js";
import { AnswerButtons } from "../kit/Answer.js";
import { Ask } from "../kit/Ask.js";
import { Logo } from "../kit/Face.js";
import { Page } from "../kit/Page.js";
import { Panel } from "../kit/Panel.js";
import { RUN_TONE } from "../kit/Runs.js";
import { Word } from "../kit/Say.js";
import { useFrame } from "../Shell.js";
import { count, lasted, usdOf, when } from "../say.js";
import { failure, W } from "../words.js";
import { Stages } from "./Stages.js";

/** While it moves, ask often; once it has ended, no more. */
const LIVE = new Set<WorkRun["state"]>(["waiting", "running", "asks"]);

export function RunPage() {
  const { team, id } = useParams({ strict: false }) as { team: string; id: string };
  const asked = useQuery({
    ...runQuery(team, id),
    refetchInterval: (query) =>
      query.state.data && !LIVE.has(query.state.data.state) ? false : 5000,
  });
  const go = useGo();
  const { can, teams } = useFrame();
  const known = teams.find((one) => one.key === team);
  const data = asked.data;
  const title = data ? `Çalışma ${data.no}${data.about ? ` · ${data.about.name}` : ""}` : "";
  useWay([
    { label: known?.name ?? "", to: at.team(team) },
    { label: "Çalışmalar", to: at.runs(team) },
    { label: title, to: at.run(team, id) },
  ]);
  const [asks, setAsks] = useState<"stop" | "go-on" | null>(null);
  return (
    <div data-product={known?.product}>
      <Page
        title={title}
        mark={data?.about && <Logo face={data.about} size="head" />}
        facts={data && <Facts run={data} />}
        acts={
          data && (
            <>
              {data.about && (
                <Button
                  label="Dosyayı aç"
                  onPress={() => go.to(at.case(team, data.about?.no ?? 0))}
                />
              )}
              {can.decide && data.can.stop && !data.waits && (
                <Button label="Durdur" expanded={asks === "stop"} onPress={() => setAsks("stop")} />
              )}
              {can.decide && data.can.goOn && !data.waits && (
                <Button
                  label="Devam ettir"
                  expanded={asks === "go-on"}
                  onPress={() => setAsks("go-on")}
                />
              )}
            </>
          )
        }
      >
        <Ask of={asked} rows={10}>
          {(run) => (
            <>
              {asks && <Sure team={team} id={id} what={asks} onClose={() => setAsks(null)} />}
              {run.waits && <Waiting ask={run.waits} />}
              <div className="grid grid-cols-[minmax(0,1fr)_280px] items-start gap-6 max-bar:grid-cols-1">
                <Panel title="Aşamalar">
                  <Stages run={run} team={team} />
                </Panel>
                <Plan run={run} />
              </div>
            </>
          )}
        </Ask>
      </Page>
    </div>
  );
}

function Facts({ run }: { run: WorkRun }) {
  return (
    <>
      <Word tone={RUN_TONE[run.state]}>{W.run[run.state]}</Word>
      {run.ms !== null && ` · ${lasted(run.ms)}`}
      {` · ${usdOf(run.costUsd, run.limitUsd)}`}
      {run.line && !run.waits && <span title={run.line}>{` · ${run.line}`}</span>}
    </>
  );
}

const SURE = {
  stop: {
    ask: "Çalışma durdurulsun mu? Bulunanlar dosyada kalır.",
    yes: "Durdur",
  },
  "go-on": { ask: "Çalışma kaldığı yerden sürsün mü?", yes: "Devam ettir" },
};

function Sure({
  team,
  id,
  what,
  onClose,
}: {
  team: string;
  id: string;
  what: keyof typeof SURE;
  onClose: () => void;
}) {
  const send = useSend(
    workRun,
    () => `teams/${team}/runs/${id}/${what}`,
    "POST",
    () => undefined,
  );
  return (
    <section
      aria-label={SURE[what].yes}
      className="flex flex-wrap items-center gap-3 border border-grey-3 bg-grey-1 px-4 py-3"
    >
      <p className="min-w-0 flex-1 text-paper">{SURE[what].ask}</p>
      <Button label="Vazgeç" onPress={onClose} />
      <Button
        kind={what === "stop" ? "danger" : "main"}
        label={SURE[what].yes}
        loading={send.isPending}
        error={send.error ? failure(refusalOf(send.error)) : undefined}
        onPress={() => send.mutate(id, { onSuccess: onClose })}
      />
    </section>
  );
}

function Waiting({ ask }: { ask: NonNullable<WorkRun["waits"]> }) {
  return (
    <section
      aria-label="Sizi bekliyor"
      className="flex flex-wrap items-center gap-3 border border-grey-2 bg-grey-1 px-4 py-3"
    >
      <div className="grid min-w-0 flex-1 basis-80 gap-0.5">
        <p className="text-lead text-paper">{ask.ask}</p>
        <p className="text-grey-5">{ask.why}</p>
        <dl className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-0.5">
          {ask.facts.map((fact) => (
            <div key={fact.label} className="col-span-2 grid grid-cols-subgrid">
              <dt className="text-grey-5">{fact.label}</dt>
              <dd className="text-grey-7">{fact.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="flex items-center gap-2">
        <AnswerButtons ask={ask} />
      </div>
    </section>
  );
}

function Plan({ run }: { run: WorkRun }) {
  const rows: [string, string][] = [
    ["İstenen", run.goal],
    ["Başlatan", run.by],
    ["Başladı", run.startedAt ? when(run.startedAt) : "Sırada"],
    ["Ekibin sürümü", String(run.version)],
    ["Aramalar", count(run.totals.searches)],
    ["Okunan sayfa", count(run.totals.pages)],
    ["Açılamayan sayfa", count(run.totals.shut)],
    ["Bulgu", count(run.totals.claims)],
    ["Doğrulanan", count(run.totals.held)],
    ["Elenen", count(run.totals.dropped)],
  ];
  return (
    <Panel title="Plan" flush={false}>
      <dl className="grid gap-1.5">
        {rows.map(([name, value]) => (
          <div key={name} className="flex justify-between gap-3">
            <dt className="text-grey-5">{name}</dt>
            <dd className="min-w-0 truncate text-right text-paper tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 border-t border-grey-2 pt-3">
        <h3 className="lbl-plain pb-1 font-normal text-grey-5">Bu çalışmada değişen</h3>
        {run.changes.length === 0 ? (
          <p className="text-grey-6">Ekibin ayarları olduğu gibi kullanıldı.</p>
        ) : (
          <ul className="grid gap-1 text-grey-7">
            {run.changes.map((change) => (
              <li key={change}>{change}</li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}
