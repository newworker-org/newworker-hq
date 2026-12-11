// Ekipler inside a Brain (designs/4-agent-area.md, step 4c; build plan 2, task A2.1): one card per
// team of this Brain, from GET /api/brains/:slug/teams. On a public Brain our own teams come after,
// drawn apart, as visitors.
//
// What the read does not send yet is not drawn (reported to the lead, 11 Dec): the team's one line,
// its steps (the flow on point), how many of its jobs wait for a person, its last job's time, and
// Duraklatıldı. "Yeni ekip iste" waits for its item kind. Until a step can wait for a person, a team
// with an open job is Çalışıyor, and one with none is Boşta.

import type { BrainCard } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Navigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { brainQuery, brainsQuery, brainTeamsQuery, roundsQuery, useAsked } from "../api/queries.js";
import { frameKind } from "../frame/kind.js";
import { isOpen } from "../research/Rounds.js";
import { H1, useTitle } from "../ui/bits.js";
import { cardGrid, TeamCard, type TeamCardData } from "../ui/parts/Card.js";
import { PageEmpty, PageLoading } from "../ui/parts/PageState.js";
import { Unready } from "../ui/states.js";
import { NotFound } from "./Brain.js";

type TeamLine = { key: string; mark: string; name: string; open_jobs: number };

/** A team of this Brain as a card: the state from its open jobs. */
export const teamCard = (team: TeamLine): TeamCardData => ({
  mark: team.mark,
  name: team.name,
  state: team.open_jobs > 0 ? "working" : "idle",
});

/**
 * Our teams on a public Brain: ours minus the ones the Brain has itself. What runs there is only
 * known for Araştırma, by its open rounds; a visitor with no card yet cannot run, so it is Boşta.
 */
export function visitorCards(
  ours: readonly TeamLine[],
  own: readonly TeamLine[],
  researching: boolean,
): (TeamCardData & { key: string })[] {
  const has = new Set(own.map((t) => t.key));
  return ours
    .filter((t) => !has.has(t.key))
    .map((t) => ({
      key: t.key,
      mark: t.mark,
      name: t.name,
      state: t.key === "arastirma" && researching ? "working" : "idle",
    }));
}

function Grid({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="grid gap-3">
      <div className={cardGrid}>{children}</div>
    </section>
  );
}

/** Our own teams, as visitors on a public Brain. */
function Visitors({ brain, own }: { brain: BrainCard; own: readonly TeamLine[] }) {
  const ourSlug = useQuery(brainsQuery).data?.brains.find((b) => b.kind === "own")?.slug;
  const ours = useQuery({ ...brainTeamsQuery(ourSlug ?? ""), enabled: ourSlug !== undefined }).data
    ?.teams;
  const rounds = useQuery(roundsQuery(brain.slug)).data?.rounds;
  if (!ours) return null;
  const cards = visitorCards(ours, own, rounds?.some(isOpen) ?? false);
  if (cards.length === 0) return null;
  return (
    <section aria-label="newworker ekipleri" className="grid gap-3">
      <h2 className="lbl text-grey-5">newworker ekipleri</h2>
      <div className={cardGrid}>
        {cards.map((team) => (
          <TeamCard key={team.key} team={team} visitor />
        ))}
      </div>
    </section>
  );
}

function TeamsOf({ brain }: { brain: BrainCard }) {
  const asked = useAsked(brainTeamsQuery(brain.slug));
  const kind = frameKind(brain);
  useTitle(`Ekipler · ${kind === "own" ? "newworker" : brain.name}`);
  const teams = asked.data?.teams;
  let body: ReactNode;
  if (teams === undefined)
    body =
      asked.code === null ? (
        <PageLoading
          blocks={["h-[160px] w-[320px]", "h-[160px] w-[320px]", "h-[160px] w-[320px]"]}
        />
      ) : (
        <Unready asked={asked} />
      );
  else
    body = (
      <>
        {teams.length === 0 ? (
          <PageEmpty line="Bu Beyinde henüz ekip yok." />
        ) : (
          <Grid label="Ekipler">
            {teams.map((team) => (
              <TeamCard key={team.key} team={teamCard(team)} />
            ))}
          </Grid>
        )}
        {kind === "public" && <Visitors brain={brain} own={teams} />}
      </>
    );
  return (
    <div className="grid content-start gap-6 p-gutter">
      <H1 className="sr-only">Ekipler</H1>
      {body}
    </div>
  );
}

/** /brains/<slug>/teams */
export function Teams({ slug }: { slug: string }) {
  const asked = useAsked(brainQuery(slug));
  if (asked.data === undefined) {
    if (asked.code === "not_found") return <NotFound />;
    return (
      <div className="p-gutter">
        <Unready asked={asked} />
      </div>
    );
  }
  return <TeamsOf key={slug} brain={asked.data.brain} />;
}

/** "/teams", the HQ's old address of the teams: our own Brain's Ekipler. */
export function OurTeams() {
  const asked = useAsked(brainsQuery);
  const own = asked.data?.brains.find((b) => b.kind === "own");
  if (!own)
    return (
      <div className="p-gutter">
        {asked.data ? (
          <PageEmpty line="Kendi Beynimiz henüz burada değil." />
        ) : (
          <Unready asked={asked} />
        )}
      </div>
    );
  return <Navigate to="/brains/$slug/$tab" params={{ slug: own.slug, tab: "teams" }} replace />;
}
