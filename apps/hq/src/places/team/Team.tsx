// One team in one Brain (designs/4-agent-area.md, step 4c; build plan 2, task A2.2): its mark, name and
// line, "Başlat" on top when a screen can start its job here, and two tabs. İşler: its jobs, newest first.
// Akış: its flow drawn from the team file; a step opens its agent's card. The tab and the open step live
// in the address (?sekme=akis&adim=<step id>).
//
// Not drawn yet: Ayarlar and Duraklat (they wait for the team settings and A1.3), and Sonuç (A7).

import type { BrainCard, brainTeamLine } from "@hq/contracts";
import { isClosedLife } from "@hq/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import type { z } from "zod";
import { brainQuery, brainTeamsQuery, useAsked } from "../../api/queries.js";
import { frameKind } from "../../frame/kind.js";
import { useView } from "../../frame/View.js";
import { StartWindow } from "../../research/StartWindow.js";
import { words as researchWords } from "../../research/words.js";
import { H1, Note, useTitle } from "../../ui/bits.js";
import { Button } from "../../ui/parts/Button.js";
import { PageLoading } from "../../ui/parts/PageState.js";
import { Tabs } from "../../ui/parts/Tabs.js";
import { Unready } from "../../ui/states.js";
import { openEkle } from "../../upload/ekleWindow.js";
import { NotFound } from "../Brain.js";
import { TeamFlow } from "./TeamFlow.js";
import { AllBrainsJobs, TeamJobs } from "./TeamJobs.js";
import { W } from "./words.js";

export type TeamLine = z.infer<typeof brainTeamLine>;
export type TeamTab = "isler" | "akis";

/**
 * What "Başlat" opens for a team in a Brain, by its starts_on: Araştırma starts a round in the flow
 * window (on our own Brain a new company, on a company Brain that company); a team that starts from an
 * upload opens the Brain's Ekle window. A team no screen can start has no Başlat: no button that does
 * nothing.
 */
export function startOf(
  team: TeamLine,
  brain: BrainCard,
  view: "our" | "their" = "our",
): "research" | "add" | null {
  if (isClosedLife(brain.life)) return null;
  const kind = frameKind(brain);
  // As on the Brain's page: a company Brain is researched only in Biz.
  if (team.key === "arastirma" && (kind === "own" || (brain.kind === "company" && view === "our")))
    return "research";
  if (team.starts.includes("upload")) return "add";
  return null;
}

function Start({ team, brain }: { team: TeamLine; brain: BrainCard }) {
  const [view] = useView(brain.slug);
  const how = startOf(team, brain, frameKind(brain) === "customer" ? view : "our");
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState("");
  const navigate = useNavigate();
  if (how === null) return null;
  const own = frameKind(brain) === "own";
  return (
    <>
      <Button
        kind="main"
        icon="go"
        label={W.start}
        onPress={() => {
          if (how === "research") return setOpen(true);
          openEkle(brain.slug);
          void navigate({ to: "/brains/$slug", params: { slug: brain.slug } });
        }}
      />
      <div className="sr-only">
        <Note live>{said}</Note>
      </div>
      {how === "research" && (
        <StartWindow
          open={open}
          // On our own Brain a round researches a new company; on a company Brain, that company.
          brain={own ? null : { slug: brain.slug, name: brain.name }}
          onClose={() => setOpen(false)}
          onStarted={(done) => {
            setSaid(researchWords.started(done.word, done.questions));
            // The cards' open jobs and last job's time move with it.
            void queries.invalidateQueries({ queryKey: ["brains", brain.slug, "teams"] });
          }}
          onOpen={
            own
              ? (slug) => {
                  setOpen(false);
                  void navigate({ to: "/brains/$slug", params: { slug } });
                }
              : undefined
          }
        />
      )}
    </>
  );
}

function TeamOf({
  brain,
  team,
  tab,
  step,
}: {
  brain: BrainCard;
  team: TeamLine;
  tab: TeamTab;
  step: string | undefined;
}) {
  const navigate = useNavigate();
  const kind = frameKind(brain);
  useTitle(`${team.name} · ${kind === "own" ? "newworker" : brain.name}`);
  const base = `/brains/${brain.slug}/teams/${team.key}`;
  const tabs = [
    { label: W.jobs, href: base },
    { label: W.flow, href: `${base}?sekme=akis` },
  ];
  return (
    <div className="grid w-full content-start gap-gutter p-gutter">
      <header className="flex items-start gap-4">
        <span
          aria-hidden="true"
          className="num grid size-10 flex-none place-items-center border border-grey-3 font-medium text-grey-6"
        >
          {team.mark}
        </span>
        <div className="grid min-w-0 flex-1 gap-1">
          <H1 className="text-title leading-[1.1] font-medium">{team.name}</H1>
          {team.line && <p className="text-grey-6">{team.line}</p>}
        </div>
        <Start team={team} brain={brain} />
      </header>
      <Tabs
        label={`${team.name} sekmeleri`}
        items={tabs}
        value={tab === "akis" ? `${base}?sekme=akis` : base}
        onChange={(href) =>
          void navigate({
            to: "/brains/$slug/teams/$key",
            params: { slug: brain.slug, key: team.key },
            search: href === base ? {} : { sekme: "akis" },
          })
        }
      />
      {tab === "akis" ? (
        <TeamFlow brain={brain} team={team} step={step} />
      ) : (
        <>
          <TeamJobs brain={brain} team={team} />
          {/* Our teams work in the Brains they serve: our own Brain's İşler is near empty without this. */}
          {kind === "own" && <AllBrainsJobs team={team} />}
        </>
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className="grid w-full content-start gap-gutter p-gutter">
      <H1 className="sr-only">Ekip</H1>
      <PageLoading blocks={["h-10 w-80", "h-6 w-40", "h-8 w-full", "h-8 w-full", "h-8 w-full"]} />
    </div>
  );
}

/** /brains/<slug>/teams/<key> */
export function TeamPage() {
  const { slug, key } = useParams({ from: "/brains/$slug/teams/$key" });
  const search = useSearch({ from: "/brains/$slug/teams/$key" });
  const brain = useAsked(brainQuery(slug));
  const teams = useAsked(brainTeamsQuery(slug));
  if (brain.code === "not_found" || teams.code === "not_found") return <NotFound />;
  if (brain.data === undefined || teams.data === undefined) {
    // A read that failed is said before one still on its way.
    const failed =
      brain.code !== null
        ? brain
        : teams.code !== null
          ? teams
          : brain.data === undefined
            ? brain
            : teams;
    if (failed.code === null) return <Loading />;
    return (
      <div className="p-gutter">
        <H1 className="sr-only">Ekip</H1>
        <Unready asked={failed} />
      </div>
    );
  }
  const team = teams.data.teams.find((t) => t.key === key);
  if (!team) return <NotFound />;
  return (
    <TeamOf
      key={`${slug}/${key}`}
      brain={brain.data.brain}
      team={team}
      tab={search.sekme === "akis" ? "akis" : "isler"}
      step={search.adim}
    />
  );
}
