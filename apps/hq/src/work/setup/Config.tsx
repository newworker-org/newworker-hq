// The team's settings for good: the sections as a list, one of them open beside it, and over both the draft while there
// is one. The same sections as in a start. Somebody without the right reads the same page.

import type { WorkConfig, WorkPatch, WorkTeam } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Select } from "../../ui/parts/Select.js";
import { at, L, useGo } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Panel } from "../kit/Panel.js";
import { StartButton } from "../kit/Start.js";
import { useFrame } from "../Shell.js";
import { TeamFrame, useTeamKey } from "../team/TeamFrame.js";
import { Agents } from "./Agents.js";
import { configQuery, useDraft } from "./calls.js";
import { DraftLine } from "./Draft.js";
import { applied, changesIn, problemOf, type SectionKey, without } from "./patch.js";
import { SetupRoom } from "./Setup.js";
import { sectionsOf } from "./sections.js";
import { Versions } from "./Versions.js";

export function Config() {
  const key = useTeamKey();
  const config = useQuery(configQuery(key));
  return (
    // One main button a page: with a draft it is "Yayımla".
    <TeamFrame tab="config" acts={config.data?.draft ? <span /> : <StartButton team={key} />}>
      {({ team }) => (
        <Ask of={config} rows={10}>
          {(data) => <Room key={key} team={team} config={data} />}
        </Ask>
      )}
    </TeamFrame>
  );
}

const NONE: WorkPatch = {};
type Item = { key: string; name: string; n: string; changed: boolean; body: ReactNode };

function Room({ team, config }: { team: WorkTeam["team"]; config: WorkConfig }) {
  const { can } = useFrame();
  const go = useGo();
  const { section } = useParams({ strict: false }) as { section?: string };
  const draft = useDraft(team.key, config);
  // Who may not change them reads what is in use, not what somebody else is still trying.
  const patch = can.configure ? draft.patch : NONE;
  const base = config.live;
  const now = applied(base, patch);
  const own: Item[] = sectionsOf(base, false).map((one) => ({
    ...{ key: one.key, name: one.name, n: one.n(now) },
    changed: changesIn(patch, one.key) > 0,
    body: <one.Body />,
  }));
  const items: Item[] = [
    ...own,
    ...(base.agents.length > 0
      ? [
          {
            ...{ key: "ajanlar", name: "Ajanlar", n: String(base.agents.length) },
            ...{ changed: false, body: <Agents /> },
          },
        ]
      : []),
    {
      ...{ key: "surumler", name: "Sürümler", n: String(config.versions.length), changed: false },
      body: <Versions team={team.key} config={config} onRestored={draft.take} />,
    },
  ];
  const here = items.find((one) => one.key === section) ?? items[0];
  if (!here) return null;
  return (
    <SetupRoom
      base={base}
      patch={patch}
      put={draft.change}
      edit={can.configure}
      once={false}
      words={team.words}
    >
      {/* A column and not a grid: the line of the draft can only stay in sight within what holds it. */}
      <div className="flex flex-col gap-4">
        {can.configure ? (
          <DraftLine
            team={team.key}
            config={config}
            draft={draft}
            problem={problemOf(now)}
            words={team.words}
          />
        ) : (
          <p className="text-grey-5">
            Bu ayarları okuyabilirsiniz. Değiştirmek için yönetici yetkisi gerekir.
          </p>
        )}
        <div className="flex items-start gap-8 max-bar:grid max-bar:grid-cols-1 max-bar:gap-4">
          <nav aria-label="Bölümler" className="sticky top-18 grid w-60 flex-none max-bar:hidden">
            {items.map((item) => (
              <L
                key={item.key}
                to={at.config(team.key, item.key)}
                here={item === here}
                className={`-ml-2 flex h-9 items-center justify-between gap-2 px-2 ${item === here ? "bg-grey-2 text-paper" : "text-grey-6 hov:bg-grey-2 hov:text-paper"}`}
              >
                <span className="truncate">{item.name}</span>
                <span className="lbl-plain flex-none text-grey-5 tabular-nums">
                  {item.changed ? <span className="text-paper">Değiştirildi</span> : item.n}
                </span>
              </L>
            ))}
          </nav>
          <div className="bar:hidden">
            <Select
              label="Bölüm"
              wide
              options={items.map((item) => ({
                key: item.key,
                name: item.changed ? `${item.name}, değiştirildi` : item.name,
              }))}
              value={here.key}
              onChange={(next) => go.to(at.config(team.key, next))}
            />
          </div>
          <Panel
            title={here.name}
            className="flex-1 bar:max-w-220"
            side={
              here.changed &&
              can.configure && (
                <Button
                  size="S"
                  label="Varsayılana dön"
                  onPress={() => draft.change(without(patch, here.key as SectionKey))}
                />
              )
            }
          >
            {/* Lines that go to the edges stand right under the head. */}
            <div
              key={here.key}
              className="p-4 has-[>[data-edge]:first-child]:pt-0 [&>[data-edge]:first-child]:border-t-0"
            >
              {here.body}
            </div>
          </Panel>
        </div>
      </div>
    </SetupRoom>
  );
}
