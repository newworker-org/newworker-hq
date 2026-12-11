// Ekipler inside a Brain (designs/4-agent-area.md, step 4c; build plan 2, task A2.1): one card per
// team of this Brain, from GET /api/brains/:slug/teams. On a public Brain our own teams come after,
// drawn apart, as visitors.
//
// What the read does not send yet is not drawn (reported to the lead, 11 Dec): the team's one line,
// its steps (the flow on point), how many of its jobs wait for a person, its last job's time, and
// Duraklatıldı. "Yeni ekip iste" waits for its item kind. The state follows the strip's rule: a team
// is Çalışıyor (yellow) only while a step of its workers runs in this Brain now; with an open job that
// does not run now it is Sırada; with none, Boşta.

import type { BrainCard } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Navigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { brainQuery, brainsQuery, brainTeamsQuery, roundsQuery, useAsked } from "../api/queries.js";
import { frameKind } from "../frame/kind.js";
import { isOpen } from "../research/Rounds.js";
import { workingNow } from "../shell/Deck.js";
import { useLiveState } from "../shell/liveFeed.js";
import { TEAM_WORKERS } from "../shell/teams.js";
import { H1, useTitle } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { cardGrid, TeamCard, type TeamCardData } from "../ui/parts/Card.js";
import { PageEmpty, PageLoading } from "../ui/parts/PageState.js";
import { Unready } from "../ui/states.js";
import { NotFound } from "./Brain.js";

type TeamLine = { key: string; mark: string; name: string; open_jobs: number };

/** A team of this Brain as a card. `running`: the workers with a step running in this Brain now. */
export const teamCard = (team: TeamLine, running: ReadonlySet<string>): TeamCardData => ({
  mark: team.mark,
  name: team.name,
  state:
    team.open_jobs === 0
      ? "idle"
      : (TEAM_WORKERS[team.key] ?? []).some((w) => running.has(w))
        ? "working"
        : "queued",
});

/** The workers with a step running in this Brain now, by the strip's rule (shell/Deck.tsx workingNow). */
function useRunning(slug: string): ReadonlySet<string> {
  const { steps } = useLiveState();
  const now = Date.now();
  return new Set(
    workingNow(
      (steps ?? []).filter((s) => s.brain_slug === slug),
      now,
    ).map((s) => s.worker),
  );
}

/**
 * Our teams on a public Brain: ours minus the ones the Brain has itself. Only Araştırma works on a
 * public Brain: Çalışıyor while a step of it runs here now, Sırada while a round here is open, else
 * Boşta. A visitor with no card yet cannot run, so it is Boşta.
 */
export function visitorCards(
  ours: readonly TeamLine[],
  own: readonly TeamLine[],
  running: ReadonlySet<string>,
  researching: boolean,
): (TeamCardData & { key: string })[] {
  const has = new Set(own.map((t) => t.key));
  return ours
    .filter((t) => !has.has(t.key))
    .map((t) => ({
      key: t.key,
      ...teamCard({ ...t, open_jobs: t.key === "arastirma" && researching ? 1 : 0 }, running),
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
  const brains = useQuery(brainsQuery);
  const ourSlug = brains.data?.brains.find((b) => b.kind === "own")?.slug;
  const read = useQuery({ ...brainTeamsQuery(ourSlug ?? ""), enabled: ourSlug !== undefined });
  const ours = read.data?.teams;
  const rounds = useQuery(roundsQuery(brain.slug)).data?.rounds;
  const running = useRunning(brain.slug);
  // A failed read says so in one line: "no visitors" and "not read" must not look the same.
  if (brains.isError || read.isError)
    return (
      <section aria-label="newworker ekipleri" className="grid justify-items-start gap-3">
        <h2 className="lbl text-grey-5">newworker ekipleri</h2>
        <p role="alert" className="text-grey-6">
          newworker ekipleri okunamadı.
        </p>
        <Button
          label="Tekrar dene"
          loading={brains.isFetching || read.isFetching}
          onPress={() => void (brains.isError ? brains.refetch() : read.refetch())}
        />
      </section>
    );
  if (!ours) return null;
  const cards = visitorCards(ours, own, running, rounds?.some(isOpen) ?? false);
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
  const running = useRunning(brain.slug);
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
              <TeamCard key={team.key} team={teamCard(team, running)} />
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
