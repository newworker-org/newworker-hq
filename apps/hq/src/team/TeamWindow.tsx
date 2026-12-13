// A team's window in the app (sitting 1, B5): a serbest window on the window part, id `team-<slug>-<key>`.
// `openTeam(slug, key)` asks for it (the strip's "Aç"); `TeamWindows` stands in the frame, listens, and keeps
// one `TeamSync` for each open team. A sync publishes the window (title, the state word, the Brain chip, the
// tabs) and takes it away when it is closed; the body reads its own data and only draws it.

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Users } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  brainQuery,
  brainTeamsQuery,
  researchPlanQuery,
  teamJobsQuery,
  teamOutputsQuery,
} from "../api/queries.js";
import { squareFill } from "../frame/Picker.js";
import { useView } from "../frame/View.js";
import { dollars, WaitCard } from "../places/Job.js";
import { isver } from "../research/Isver.js";
import { useHandled, useKeyboard } from "../shell/keyboard.js";
import { whenWord } from "../shell/stripWords.js";
import { PageError } from "../ui/parts/PageState.js";
import { RowsLoading } from "../ui/parts/Row.js";
import { colourOf } from "../ui/parts/Swatch.js";
import { type Win, windows } from "../ui/parts/Window.js";
import { cardOf, isOpen, outputTarget, roadOf, stateOf, type TeamOutput } from "./derive.js";
import { DoneView, type NowData, NowView, type OutputRow, type StartButton } from "./TeamView.js";
import { FATE_WORD, tw } from "./words.js";

const EVENT = "hq:team-window";
/** The state word of the head: before "Çalışıyor" a 6 px square that blinks (the live blink, still with less motion). */
export function stateWord(word: string): ReactNode {
  if (word !== tw.working) return word;
  return (
    <span className="inline-flex items-center gap-2">
      <i aria-hidden="true" className="live-blink block size-1.5 flex-none bg-yellow" />
      {word}
    </span>
  );
}

export const teamWindowId = (slug: string, key: string) => `team-${slug}-${key}`;

/** Asks for a team's window in a Brain (the strip's "Aç", a job card's team name). */
export function openTeam(slug: string, key: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { slug, key } }));
}

/** The tabs: Şimdi and Yaptıkları. There is no Mesaj: nothing reads or writes a talk with a team. */
export const TEAM_TABS = [
  { key: "now", label: tw.now },
  { key: "made", label: tw.made },
] as const;

/** The body of one team's window, with its data. */
export function TeamBody({ slug, teamKey, tab }: { slug: string; teamKey: string; tab?: string }) {
  const navigate = useNavigate();
  const keyboard = useKeyboard();
  const canAdd = useHandled("add");
  const canResearch = useHandled("research");
  const [view] = useView(slug);
  const ours = view === "our";
  const teams = useQuery(brainTeamsQuery(slug));
  const jobs = useInfiniteQuery(teamJobsQuery(slug, teamKey));
  const outs = useInfiniteQuery(teamOutputsQuery(slug, teamKey));
  const plan = useQuery({ ...researchPlanQuery(slug), enabled: ours && teamKey === "arastirma" });
  const now = Date.now();
  const team = teams.data?.teams.find((t) => t.key === teamKey);

  if (teams.isError || (teams.data && !team))
    return (
      <PageError
        what="Ekip okunamadı."
        todo={tw.retry}
        onRetry={() => void teams.refetch()}
        retrying={teams.isFetching}
      />
    );
  if (!team || jobs.data === undefined) return <RowsLoading n={4} />;

  const all = jobs.data.pages.flatMap((p) => p.jobs);
  const job = all.find(isOpen) ?? null;
  const toOutput = (o: TeamOutput): OutputRow => ({
    key: o.job_id,
    id: o.result?.code ?? tw.noId,
    name: o.result?.title ?? tw.untitled,
    who: o.for?.name ?? "",
    fate: FATE_WORD[o.fate],
    hot: o.fate === "waiting",
    when: (o.decided_at ?? o.ended_at) ? whenWord((o.decided_at ?? o.ended_at) as string, now) : "",
    cost: o.cost_usd === null ? null : dollars(o.cost_usd) || null,
    open: () => void navigate(outputTarget(slug, o)),
  });
  const rows = (outs.data?.pages ?? []).flatMap((p) => p.outputs).map(toOutput);
  const counts = outs.data?.pages[0]?.counts ?? null;

  if (tab === "made") {
    if (outs.isError && outs.data === undefined)
      return (
        <PageError
          what={tw.readFail}
          todo={tw.retry}
          onRetry={() => void outs.refetch()}
          retrying={outs.isFetching}
        />
      );
    if (outs.data === undefined) return <RowsLoading n={4} />;
    return (
      <DoneView
        data={{
          counts: counts && {
            jobs: counts.jobs,
            approved: counts.approved,
            rejected: counts.rejected,
          },
          rows,
          more: outs.hasNextPage
            ? { loading: outs.isFetchingNextPage, press: () => void outs.fetchNextPage() }
            : null,
        }}
      />
    );
  }

  // The jobs this team can start: the same rules as İş ver.
  const starts: StartButton[] = [];
  if (teamKey === "beyin" && canAdd)
    starts.push({ id: "add", label: isver.add, meta: null, press: () => keyboard.run("add") });
  if (teamKey === "arastirma" && ours && canResearch) {
    const cap = plan.data?.depths.standard.cap_usd;
    starts.push({
      id: "research",
      label: isver.research,
      meta: cap !== undefined ? isver.cap(cap) : null,
      press: () => keyboard.run("research"),
    });
  }
  const data: NowData = {
    line: team.line ?? null,
    road: roadOf(team, job, now),
    paused: team.paused ? { reason: team.paused.reason, by: team.paused.by.name } : null,
    card: job ? cardOf(team, job, slug, dollars) : null,
    ...(job?.state === "person" && job.wait ? { decision: <WaitCard job={job} /> } : {}),
    ...(teamKey === "beyin" ? { auto: true } : {}),
    starts,
    last: rows.slice(0, 3),
    lastTotal: counts ? counts.jobs : null,
  };
  return (
    <NowView
      data={data}
      onOpenJob={(id) => void navigate({ to: "/jobs/$id", params: { id } })}
      onAll={() => windows.tab(teamWindowId(slug, teamKey), "made")}
    />
  );
}

/** Publishes one team's window while mounted, and takes it away when unmounted. */
function TeamSync({ slug, teamKey, gone }: { slug: string; teamKey: string; gone: () => void }) {
  const brain = useQuery(brainQuery(slug)).data?.brain;
  const teams = useQuery(brainTeamsQuery(slug)).data?.teams;
  const jobs = useInfiniteQuery(teamJobsQuery(slug, teamKey)).data;
  const team = teams?.find((t) => t.key === teamKey);
  const id = teamWindowId(slug, teamKey);
  const open = useSyncExternalStore(windows.subscribe, windows.get);
  const mine = open.find((w) => w.id === id);
  const sub = team ? stateOf(team, jobs?.pages.flatMap((p) => p.jobs) ?? []) : undefined;
  const latest = useRef({ gone });
  latest.current = { gone };
  const tab = mine?.tab ?? "now";
  const folded = mine?.folded;
  const pinned = mine?.pinned;
  const max = mine?.max;

  useEffect(() => {
    if (!brain || !team) return;
    const win: Win = {
      id,
      mode: "serbest",
      icon: Users,
      title: team.name,
      ...(sub ? { sub: stateWord(sub) } : {}),
      brain: { name: brain.name, colour: colourOf(brain.id), fill: squareFill(brain) },
      tabs: [...TEAM_TABS],
      tab,
      size: { w: 760, h: 640, wl: 840, hl: 720 },
      ...(folded ? { folded } : {}),
      ...(pinned ? { pinned } : {}),
      ...(max ? { max } : {}),
      body: (w) => <TeamBody slug={slug} teamKey={teamKey} tab={w.tab ?? "now"} />,
      onClose: () => latest.current.gone(),
    };
    windows.open(win);
    // A refetch that changes nothing keeps the same objects (structural sharing): no new publish.
  }, [id, slug, teamKey, team, brain, sub, tab, folded, pinned, max]);
  useEffect(() => () => windows.close(id), [id]);
  return null;
}

/** Stands in the frame: keeps one sync for each team that was asked for and is still open. */
export function TeamWindows() {
  const [asked, setAsked] = useState<{ slug: string; key: string }[]>([]);
  useEffect(() => {
    const ask = (event: Event) => {
      const d = (event as CustomEvent<{ slug: string; key: string }>).detail;
      setAsked((list) =>
        list.some((a) => a.slug === d.slug && a.key === d.key) ? list : [...list, d],
      );
      // Asked again while it stands: it comes to the front.
      const id = teamWindowId(d.slug, d.key);
      if (windows.get().some((w) => w.id === id)) windows.front(id);
    };
    window.addEventListener(EVENT, ask);
    return () => window.removeEventListener(EVENT, ask);
  }, []);
  const drop = useCallback(
    (slug: string, key: string) =>
      setAsked((list) => list.filter((a) => !(a.slug === slug && a.key === key))),
    [],
  );
  return (
    <>
      {asked.map((a) => (
        <TeamSync
          key={teamWindowId(a.slug, a.key)}
          slug={a.slug}
          teamKey={a.key}
          gone={() => drop(a.slug, a.key)}
        />
      ))}
    </>
  );
}
