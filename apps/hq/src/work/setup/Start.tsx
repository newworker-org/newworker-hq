// Starting work: at the left everything the run will do, each part closed with its default in one line; at the right the
// plan, which stays. What is changed here changes this one start and nothing else.

import type { WorkSettings, WorkTeam } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ProductMark } from "../../hub/ProductName.js";
import { Button } from "../../ui/parts/Button.js";
import { Fold } from "../../ui/parts/Fold.js";
import { caseQuery, settingsQuery, teamQuery } from "../api.js";
import { useWay } from "../crumbs.js";
import { at, useGo, useSearch } from "../go.js";
import { Ask, Waits } from "../kit/Ask.js";
import { Box } from "../kit/Box.js";
import { Page } from "../kit/Page.js";
import { Nothing } from "../kit/Panel.js";
import { useFrame } from "../Shell.js";
import { useTeamKey, useTeamName } from "../team/TeamFrame.js";
import { sentenceOf, usePlan, useStart } from "./calls.js";
import { Before, PlanBody, planLine, Renewing } from "./Plan.js";
import { applied, changesIn, problemOf, without } from "./patch.js";
import { type Aim, aimed, isOut, Scope } from "./Scope.js";
import { SetupRoom } from "./Setup.js";
import { sectionsOf } from "./sections.js";

const TITLE = "Çalışma başlat";

export function Start() {
  const key = useTeamKey();
  const name = useTeamName(key);
  const { can, teams } = useFrame();
  const { dosya } = useSearch();
  const go = useGo();
  const settings = useQuery(settingsQuery(key));
  const team = useQuery(teamQuery(key));
  const about = useQuery({ ...caseQuery(key, Number(dosya)), enabled: Boolean(dosya) });
  useWay([{ label: name, to: at.team(key) }, { label: TITLE }]);
  const product = teams.find((one) => one.key === key)?.product;
  const ready = team.data && (!dosya || !about.isPending);
  return (
    <div data-product={product}>
      <Page
        title={TITLE}
        mark={product && <ProductMark product={product} className="size-7" />}
        facts={
          <>
            {name}
            {settings.data && `, Sürüm ${settings.data.version}`}
            <span className="max-rail:hidden">
              . Buradaki değişiklikler yalnız bu çalışma için geçerlidir.
            </span>
          </>
        }
      >
        {can.start ? (
          <Ask of={settings} rows={9}>
            {(base) =>
              ready ? (
                <Order
                  base={base}
                  team={team.data.team}
                  first={{ name: about.data?.name ?? "", address: about.data?.address ?? "" }}
                />
              ) : team.error ? (
                <Ask of={team}>{() => null}</Ask>
              ) : (
                <Waits rows={9} />
              )
            }
          </Ask>
        ) : (
          <div className="max-w-190 border border-grey-2 bg-grey-1">
            <Nothing line="Çalışma başlatma yetkiniz yok. Bunu bir karar veren ya da yönetici yapabilir.">
              <Button label="Ekibe dön" onPress={() => go.to(at.team(key))} />
            </Nothing>
          </div>
        )}
      </Page>
    </div>
  );
}

function Order({
  base,
  team,
  first,
}: {
  base: WorkSettings;
  team: WorkTeam["team"];
  first: { name: string; address: string };
}) {
  const go = useGo();
  const { words } = team;
  const [patch, setPatch] = useState({});
  const [open, setOpen] = useState<string | null>("kapsam");
  const [sheet, setSheet] = useState(false);
  const [aim, setAim] = useState<Aim>({ mode: base.modes[0]?.key ?? "", list: "", ...first });
  const takes = base.modes.find((one) => one.key === aim.mode)?.takes;
  const now = useMemo(() => applied(base, patch), [base, patch]);
  const about = aimed(aim, takes);
  const empty = takes !== "none" && about.length === 0;
  const problem = problemOf(now);
  const { plan, old } = usePlan(team.key, { mode: aim.mode, about, patch }, !problem);
  const start = useStart(team.key);
  const found = empty ? [] : (plan.data?.cases ?? []);
  const nobody = !empty && takes !== "none" && found.length > 0 && found.every(isOut);
  const stops = plan.data?.notes.some((note) => note.kind === "stops");
  const mayStart = !(empty || problem || old || nobody || stops || plan.error || !plan.data);
  const one = words.case.toLocaleLowerCase("tr");
  const send = () => {
    if (!mayStart) return;
    start.mutate(
      { mode: aim.mode, about, patch },
      {
        onSuccess: ({ runs }) => {
          const [only] = runs;
          go.to(runs.length === 1 && only ? at.run(team.key, only.id) : at.runs(team.key));
        },
      },
    );
  };
  const button = (
    <Button
      kind="main"
      // While something is missing the button names it.
      label={empty ? `Önce ${one} seçin` : "Başlat"}
      closed={!mayStart}
      loading={start.isPending}
      error={start.error ? sentenceOf(start.error) : undefined}
      onPress={send}
      className="bar:w-full"
    />
  );
  const inside = problem ? (
    <div className="grid justify-items-start gap-3">
      <p className="text-paper">{problem.line}</p>
      {(sheet || open !== problem.section) && (
        <Button
          label="Bölümü aç"
          onPress={() => {
            setSheet(false);
            setOpen(problem.section);
          }}
        />
      )}
    </div>
  ) : empty && plan.error ? (
    <p className="text-grey-5">{words.case} seçilince plan burada görünür.</p>
  ) : (
    <Ask of={plan} rows={8}>
      {(data) => (
        <PlanBody
          plan={data}
          empty={empty}
          words={words}
          gates={now.gates}
          onGate={() => {
            setSheet(false);
            setOpen("kapilar");
          }}
        />
      )}
    </Ask>
  );
  return (
    <SetupRoom base={base} patch={patch} put={setPatch} edit once words={words}>
      <div className="flex items-start gap-8">
        <div className="min-w-0 flex-1 border border-grey-2 bg-grey-1 bar:max-w-190">
          <Fold
            head
            name="Kapsam"
            line={
              takes === "none"
                ? base.modes.find((one) => one.key === aim.mode)?.name
                : about.length === 1
                  ? about[0]?.name
                  : empty
                    ? `Henüz ${words.case.toLocaleLowerCase("tr")} seçilmedi`
                    : `${about.length} ${words.case.toLocaleLowerCase("tr")}`
            }
            open={open === "kapsam"}
            onOpen={(next) => setOpen(next ? "kapsam" : null)}
          >
            <Scope
              settings={base}
              aim={aim}
              onAim={setAim}
              found={found}
              words={words}
              team={team.key}
            />
          </Fold>
          {sectionsOf(base, true).map((section) => {
            const changed = changesIn(patch, section.key) > 0;
            const here = open === section.key;
            return (
              <Fold
                key={section.key}
                head
                name={section.name}
                line={section.line(now)}
                side={
                  changed &&
                  (here ? (
                    <Button
                      size="S"
                      label="Varsayılana dön"
                      onPress={() => setPatch(without(patch, section.key))}
                    />
                  ) : (
                    <span className="lbl-plain text-paper">Değiştirildi</span>
                  ))
                }
                open={here}
                onOpen={(next) => setOpen(next ? section.key : null)}
              >
                <section.Body />
              </Fold>
            );
          })}
        </div>
        <aside
          aria-label="Çalışma planı"
          className="sticky top-6 flex max-h-[calc(100vh-180px)] w-80 flex-none flex-col border border-grey-2 bg-grey-1 max-bar:hidden"
        >
          <h2 className="flex h-11 flex-none items-center border-b border-grey-2 px-4 text-lead font-medium">
            Çalışma planı
          </h2>
          <Renewing on={old && !problem} />
          <div className="min-h-0 flex-1 overflow-y-auto p-4 [scrollbar-color:var(--color-grey-3)_transparent] [scrollbar-width:thin]">
            {inside}
          </div>
          <footer className="grid flex-none gap-3 border-t border-grey-2 p-4">
            {plan.data && !problem && !empty && <Before plan={plan.data} />}
            {button}
          </footer>
        </aside>
      </div>
      <div className="sticky bottom-0 -mx-8 -mb-16 flex min-h-14 items-center max-rail:flex-wrap gap-3 border-t border-grey-2 bg-grey-1 px-8 py-2 bar:hidden max-rail:-mx-4 max-rail:px-4">
        <span className="grid min-w-0 flex-1 text-grey-6 max-rail:basis-full">
          <span>{problem ? problem.line : plan.data && planLine(plan.data, empty, words)}</span>
          {!problem &&
            !empty &&
            plan.data?.notes
              .filter((note) => note.kind === "warns")
              .map((note) => (
                <span key={note.text} className="lbl-plain whitespace-normal text-paper">
                  {note.text}
                </span>
              ))}
        </span>
        <Button label="Planı gör" onPress={() => setSheet(true)} />
        {button}
      </div>
      <Box open={sheet} onClose={() => setSheet(false)} title="Çalışma planı">
        <div className="grid grid-cols-1 gap-4">
          {inside}
          {plan.data && !problem && <Before plan={plan.data} />}
        </div>
      </Box>
    </SetupRoom>
  );
}
