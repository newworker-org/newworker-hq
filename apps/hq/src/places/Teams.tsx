// Ekipler inside a Brain (designs/4-agent-area.md, step 4c; build plan 2, tasks A2.1 and A2.2): one card
// per team of this Brain, from GET /api/brains/:slug/teams. A card opens the team's page; it carries the
// team's line, its last job's time, and in yellow how many of its jobs wait for the person (that number
// opens the job that has waited longest). Pointed at, it shows its flow. On a public Brain our own teams
// come after, drawn apart, as visitors; they open on our own Brain, where they live.
//
// Not drawn yet: Duraklatıldı (comes with A1.3) and "Yeni ekip iste" (waits for its item kind). The state
// follows the strip's rule: a team waits for the person (Sizi bekliyor) while a job of it does; it is
// Çalışıyor (yellow) while a step of its workers runs in this Brain now; with an open job that does not
// run now it is Sırada; with none, Boşta.

import type { BrainCard } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Navigate, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { brainQuery, brainsQuery, brainTeamsQuery, roundsQuery, useAsked } from "../api/queries.js";
import { frameKind } from "../frame/kind.js";
import { useView } from "../frame/View.js";
import { isOpen } from "../research/Rounds.js";
import { workingNow } from "../shell/Deck.js";
import { useLiveState } from "../shell/liveFeed.js";
import { TEAM_WORKERS } from "../shell/teams.js";
import { H1, useTitle } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { cardGrid, TeamCard, type TeamCardData } from "../ui/parts/Card.js";
import { PageEmpty, PageLoading } from "../ui/parts/PageState.js";
import { Unready } from "../ui/states.js";
import { workerWord } from "../ui/words.js";
import { NotFound } from "./Brain.js";
import { when } from "./Job.js";

type TeamLine = {
  key: string;
  mark: string;
  name: string;
  open_jobs: number;
  line?: string | null;
  steps?: readonly { worker: string }[];
  waiting?: number;
  oldest_waiting?: { job_id: string } | null;
  last_job_at?: string | null;
};

/** The workers of a team: from the read when it sends its steps, else the fixed copy. */
const workersOf = (team: TeamLine): readonly string[] =>
  team.steps ? team.steps.map((s) => s.worker) : (TEAM_WORKERS[team.key] ?? []);

/**
 * A team of this Brain as a card. `running`: the workers with a step running in this Brain now. What
 * the read does not send is left out.
 */
export const teamCard = (
  team: TeamLine,
  running: ReadonlySet<string>,
  now: Date = new Date(),
): TeamCardData => {
  const waiting = team.waiting ?? 0;
  return {
    mark: team.mark,
    name: team.name,
    ...(team.line ? { line: team.line } : {}),
    state:
      waiting > 0
        ? "person"
        : team.open_jobs === 0
          ? "idle"
          : workersOf(team).some((w) => running.has(w))
            ? "working"
            : "queued",
    ...(team.last_job_at ? { last: `Son iş ${when(team.last_job_at, now)}` } : {}),
    ...(waiting > 0 && team.oldest_waiting
      ? { waiting: { n: waiting, href: `/jobs/${team.oldest_waiting.job_id}` } }
      : {}),
    ...(team.steps && team.steps.length > 0
      ? { flow: team.steps.map((s) => workerWord(s.worker)) }
      : {}),
  };
};

/** The yellow number opens its job inside the app, not by loading the page again. */
const withWaitOpen = (card: TeamCardData, open: (id: string) => void): TeamCardData =>
  card.waiting
    ? {
        ...card,
        waiting: {
          ...card.waiting,
          onOpen: () => open(card.waiting?.href.split("/").pop() ?? ""),
        },
      }
    : card;

/** The address of a team's page in a Brain. */
export const teamHref = (slug: string, key: string) => `/brains/${slug}/teams/${key}`;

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
      // What waits and when it last worked belong to our own Brain, not to this one.
      ...teamCard(
        {
          ...t,
          open_jobs: t.key === "arastirma" && researching ? 1 : 0,
          waiting: 0,
          last_job_at: null,
        },
        running,
      ),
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
  const navigate = useNavigate();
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
          <TeamCard
            key={team.key}
            team={team}
            visitor
            href={ourSlug ? teamHref(ourSlug, team.key) : undefined}
            onOpen={
              ourSlug
                ? () =>
                    void navigate({
                      to: "/brains/$slug/teams/$key",
                      params: { slug: ourSlug, key: team.key },
                    })
                : undefined
            }
          />
        ))}
      </div>
    </section>
  );
}

function TeamsOf({ brain }: { brain: BrainCard }) {
  const asked = useAsked(brainTeamsQuery(brain.slug));
  const running = useRunning(brain.slug);
  const navigate = useNavigate();
  const kind = frameKind(brain);
  // Seen as the customer sees it (Onlar, or their own frame, C2.3): their teams only, never ours as visitors. Their
  // card has no phase, so its kind alone would read as a public Brain.
  const theirs = useView(brain.slug)[0] === "their";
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
              <TeamCard
                key={team.key}
                team={withWaitOpen(
                  teamCard(team, running),
                  (id) => void navigate({ to: "/jobs/$id", params: { id } }),
                )}
                href={teamHref(brain.slug, team.key)}
                onOpen={() =>
                  void navigate({
                    to: "/brains/$slug/teams/$key",
                    params: { slug: brain.slug, key: team.key },
                  })
                }
              />
            ))}
          </Grid>
        )}
        {kind === "public" && !theirs && <Visitors brain={brain} own={teams} />}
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
