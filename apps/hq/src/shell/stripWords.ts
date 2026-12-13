// What the left strip and İşler say about a job, as plain data (SPEC A4, A5). Pure: the parts draw it,
// the tests read it. Only what GET /api/jobs gives is said here. What the contracts do not give yet
// (SPEC part D3: the four counted steps of an upload, a report's code, an agent's name and file now)
// is left out, and each place says so where it is.

import { type Colour, colourOf } from "../ui/parts/Swatch.js";
import { age } from "../waiting/words.js";
import {
  type JobLine,
  minutesStill,
  subjectWord,
  type Tile,
  type TileState,
  tileState,
} from "./jobs.js";
import { costWord } from "./stepLine.js";
import { TEAMS, teamOfWorker } from "./teams.js";

export type Tone = "" | "r" | "y";
export type StepState = "past" | "on" | "next" | "stuck" | "ask";
export type CardStep = { name: string; state: StepState; count: string | null };
export type CardFig = { n: string; label: string; tone: Tone };
export type CardAct = {
  id: "open" | "map" | "retry" | "issue" | "result" | "remove";
  label: string;
  main: boolean;
};
export type CardView = {
  head: string;
  colour: Colour | null;
  who: string;
  /** The job's team, when its Brain is known: its name in `who` opens the team's window (B5). */
  team?: { key: string; slug: string; name: string };
  steps: CardStep[];
  now: string;
  tone: Tone;
  figs: CardFig[];
  acts: CardAct[];
};
export type TileView = {
  id: string;
  state: TileState;
  /** The kind, for its icon. */
  kind: JobLine["kind"];
  colour: Colour | null;
  name: string;
  /** The one short word under the icon (slim). */
  slim: string;
  /** The wide row's line 2. */
  line: string;
  tone: Tone;
  /** The wide row's time at the right of line 1 (finished only). */
  when: string;
  /** 0 to 1 for a running job with a count; null otherwise. */
  progress: number | null;
  card: CardView;
};

const tr = (n: number) => n.toLocaleString("tr-TR");
const two = (n: number) => String(n).padStart(2, "0");

/** "18:40" today, "dün 18:40" yesterday, else how long ago ("3 gün önce"). */
export function whenWord(moment: string, now: number): string {
  const at = new Date(moment);
  const today = new Date(now);
  const hour = `${two(at.getHours())}:${two(at.getMinutes())}`;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const gap = Math.round((day(today) - day(at)) / 86_400_000);
  if (gap <= 0) return hour;
  if (gap === 1) return `dün ${hour}`;
  return `${age(moment, today)} önce`;
}

/** How long a job took, "6 dk"; empty while it is open. */
export function tookWord(job: JobLine): string {
  if (!job.ended_at) return "";
  const word = age(job.started_at, new Date(Date.parse(job.ended_at)));
  return word === "şimdi" ? "1 dk" : word;
}

/** The agents' names in Turkish, by the worker id of config/teams.yaml. An id not listed gives no name: none is made up. */
export const AGENT_WORD: Readonly<Record<string, string>> = {
  reader: "Okuyucu",
  fetcher: "Getirici",
  checker: "Denetçi",
  matcher: "Eşleştirici",
  reporter: "Raporcu",
  grader: "Puanlayıcı",
  parser: "Ayrıştırıcı",
  sorter: "Ayırıcı",
  debriefer: "Toplantı özetçisi",
  deck: "Sunumcu",
  critic: "Eleştirmen",
  "research-plan": "Planlayıcı",
  "research-close": "Kapatıcı",
};
export const agentWord = (worker: string): string | null => AGENT_WORD[worker] ?? null;

/** The team a job's worker belongs to, by name. */
export function teamWord(job: JobLine): string | null {
  const key = teamOfWorker(job.worker);
  return TEAMS.find((t) => t.key === key)?.name ?? null;
}

/** What an upload job made: the facts it added, what waits for a person, what could not be read. */
function upParts(job: JobLine): string[] {
  const u = job.upload;
  if (!u) return [];
  return [
    u.facts_added != null ? `${tr(u.facts_added)} bilgi` : "",
    u.needs_you > 0 ? `${tr(u.needs_you)} sizi bekliyor` : "",
    u.problems > 0 ? `${tr(u.problems)} okunamadı` : "",
  ].filter(Boolean);
}

const WAIT_WORD = {
  approve: "Onayınızı bekliyor",
  question: "Yanıtınızı bekliyor",
  cap: "Para sınırına geldi · kararınızı bekliyor",
} as const;

/** The slim tile's word, the wide row's second line and its tone, by state. */
export function tileWords(tile: Tile): { slim: string; line: string; tone: Tone } {
  const { job, state } = tile;
  const agent = agentWord(job.worker);
  const at = job.at;
  if (state === "stuck") {
    const mins = tile.minutes ?? 0;
    return {
      slim: `${mins} dk`,
      line: `${agent ? `${agent} · ` : ""}${mins} dk iş almıyor`,
      tone: "r",
    };
  }
  if (state === "person") {
    return {
      slim: "karar",
      line: job.wait ? WAIT_WORD[job.wait.reason] : "Kararınızı bekliyor",
      tone: "y",
    };
  }
  if (state === "done") {
    const parts = upParts(job);
    const end = job.state === "failed" ? "Hata verdi" : job.state === "stopped" ? "Durdu" : "Bitti";
    const made = job.upload?.facts_added;
    return {
      slim:
        job.state === "done" ? (made != null ? `${tr(made)} bilgi` : "bitti") : end.toLowerCase(),
      line: parts.length > 0 ? parts.join(" · ") : end,
      tone: "",
    };
  }
  if (job.state === "queued") return { slim: "sırada", line: "Sırada", tone: "" };
  const count = at && at.total > 0 ? `${at.done}/${at.total}` : "";
  const subject = subjectWord(job);
  return {
    slim: count || "çalışıyor",
    line: [agent, subject].filter(Boolean).join(" · ") || "Çalışıyor",
    tone: "",
  };
}

/**
 * The card's four counted steps of an upload. The contracts give the files, those at rest, the ones that wait
 * for a person, the problems and the facts added; they do not give "Ayrıldı", so that step stands without a number
 * (SPEC D3 gap). A finished upload adds up: Okundu is the files less the unreadable ones (SPEC E).
 */
function upSteps(job: JobLine, state: TileState): CardStep[] {
  const u = job.upload;
  const done = job.state === "done";
  const past = (n: number | null | undefined): CardStep["count"] => (n == null ? null : tr(n));
  const names = ["Geldi", "Okundu", "Ayrıldı", "Anlaşıldı"];
  const counts = [
    past(u?.files),
    u ? past(u.files - u.problems) : null,
    null,
    past(u?.facts_added),
  ];
  // Which step the job stands on: not known per step, so a finished one is all past, a running one stands on the first.
  const on = done ? 4 : 0;
  return names.map((name, i) => ({
    name,
    count: counts[i] ?? null,
    state:
      i < on
        ? "past"
        : i > on
          ? "next"
          : state === "stuck"
            ? "stuck"
            : state === "person"
              ? "ask"
              : "on",
  }));
}

/** The one line of a job that is not an upload: where it stands, from its own count. */
function plainSteps(job: JobLine, state: TileState): CardStep[] {
  const at = job.at;
  const word = at && at.total > 0 ? `${at.done}/${at.total}` : null;
  return [
    {
      name: state === "done" ? "Bitti" : (agentWord(at?.worker ?? job.worker) ?? "Adım"),
      count: word,
      state:
        state === "done" ? "past" : state === "stuck" ? "stuck" : state === "person" ? "ask" : "on",
    },
  ];
}

/** The card a pointer rests on (A4.2). Every number is one the read gives; none is made up. */
export function cardOf(tile: Tile, name: string, now: number): CardView {
  const { job, state } = tile;
  const words = tileWords(tile);
  const agent = agentWord(job.worker);
  const team = teamWord(job);
  const teamKey = teamOfWorker(job.worker);
  const steps = job.kind === "upload" ? upSteps(job, state) : plainSteps(job, state);
  let nowLine = "";
  let figs: CardFig[] = [];
  let acts: CardAct[];
  if (state === "stuck") {
    nowLine = `${agent ?? "Bir adım"} ${tile.minutes ?? 0} dakikadır iş almıyor.`;
    acts = [
      { id: "retry", label: "Tekrar dene", main: true },
      { id: "issue", label: "Sorunu gör", main: false },
    ];
  } else if (state === "person") {
    // The answers themselves ("Bitir, raporu yaz", "3 $ ekle") are not in the read: the job's own window holds them.
    nowLine = `${words.line}.`;
    acts = [{ id: "open", label: "Kararı ver", main: true }];
  } else if (state === "done") {
    const u = job.upload;
    figs = u
      ? [
          { n: tr(u.files - u.problems), label: "Okundu", tone: "" },
          { n: tr(u.needs_you), label: "Sizi bekleyen", tone: u.needs_you > 0 ? "y" : "" },
          { n: tr(u.problems), label: "Okunamayan", tone: "" },
        ]
      : [];
    nowLine = `${words.line}${job.ended_at ? ` · ${whenWord(job.ended_at, now)}` : ""}`;
    acts = [
      { id: "result", label: "Sonucu aç", main: true },
      { id: "remove", label: "Kaldır", main: false },
    ];
  } else {
    nowLine = words.line;
    acts = [
      { id: "open", label: "Aç", main: true },
      ...(job.brain ? [{ id: "map" as const, label: "Haritada gör", main: false }] : []),
    ];
  }
  return {
    head: name,
    colour: job.brain ? colourOf(job.brain.slug) : null,
    who: [team, agent].filter(Boolean).join(" · "),
    ...(teamKey && team && job.brain
      ? { team: { key: teamKey, slug: job.brain.slug, name: team } }
      : {}),
    steps,
    now: nowLine,
    tone: words.tone,
    figs,
    acts,
  };
}

/** One tile, ready to draw. */
export function tileView(tile: Tile, name: string, now: number): TileView {
  const { job } = tile;
  const words = tileWords(tile);
  const at = job.at;
  return {
    id: job.id,
    state: tile.state,
    kind: job.kind,
    colour: job.brain ? colourOf(job.brain.slug) : null,
    name,
    slim: words.slim,
    line: words.line,
    tone: words.tone,
    when: tile.state === "done" && job.ended_at ? whenWord(job.ended_at, now) : "",
    progress:
      tile.state === "running" && job.state !== "queued" && at && at.total > 0
        ? Math.min(1, at.done / at.total)
        : null,
    card: cardOf(tile, name, now),
  };
}

// ---------- İşler ----------

export type Tab = "sur" | "bek" | "bit";
export type KindChip = "all" | "upload" | "research" | "team";
export const TAB_WORD: Record<Tab, string> = { sur: "Süren", bek: "Sizi bekleyen", bit: "Biten" };
export const CHIP_WORD: Record<KindChip, string> = {
  all: "Hepsi",
  upload: "Yükleme",
  research: "Araştırma",
  team: "Ekip işleri",
};
export const PAGE_ROWS = 50;

export type IslerQuery = { all: boolean; tab: Tab; kind: KindChip };

export function tabOf(job: JobLine, now: number): Tab {
  const s = tileState(job, now);
  return s === "done" ? "bit" : s === "person" ? "bek" : "sur";
}

const chipHas = (job: JobLine, kind: KindChip) =>
  kind === "all" ||
  (kind === "upload" && job.kind === "upload") ||
  (kind === "research" && job.kind === "research") ||
  (kind === "team" && job.started_by === null);

/** Benim: what the person started, and what an agent started by itself only when it waits for them. Hepsi: all. */
export const isMine = (job: JobLine, me: string | undefined) =>
  job.started_by === null ? job.state === "person" : me === undefined || job.started_by.id === me;

/** The rows of a tab, newest first, and the three tab counts under the same scope and chip. */
export function islerRows(
  jobs: readonly JobLine[],
  q: IslerQuery,
  me: string | undefined,
  now: number,
): { rows: JobLine[]; counts: Record<Tab, number> } {
  const scoped = jobs.filter((j) => (q.all || isMine(j, me)) && chipHas(j, q.kind));
  const counts: Record<Tab, number> = { sur: 0, bek: 0, bit: 0 };
  for (const j of scoped) counts[tabOf(j, now)]++;
  const rows = scoped
    .filter((j) => tabOf(j, now) === q.tab)
    .sort(
      (a, b) => Date.parse(b.ended_at ?? b.started_at) - Date.parse(a.ended_at ?? a.started_at),
    );
  return { rows, counts };
}

/** What a row says about what came of the job, or what it does now. */
export function resultWord(job: JobLine, now: number): string {
  const tile: Tile = { job, state: tileState(job, now), minutes: minutesStill(job, now) };
  return tileWords(tile).line;
}

/** A row's cost for our seats, "0,62 $"; empty when it cost nothing. */
export const rowCost = (job: JobLine) => costWord(job.cost_usd ?? 0);
