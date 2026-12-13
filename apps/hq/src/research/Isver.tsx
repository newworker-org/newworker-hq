// İş ver (sitting 1, B3): one odak window on the window part. One question, "Hangi iş başlasın?", and one
// block per team of the Brain: its name, one line of what it does, and at the right a button for each job
// a screen can start today. A press closes İş ver and does what the app does for that job. The job's own
// flow (İstek, Kontrol, Çalışma, Sonuç) is not here.

import type { BrainCard } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { LayoutGrid } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { brainTeamsQuery, researchPlanQuery } from "../api/queries.js";
import { squareFill } from "../frame/Picker.js";
import { useView } from "../frame/View.js";
import { Icon } from "../shell/icons.js";
import { useHandled, useKeyboard } from "../shell/keyboard.js";
import { Button } from "../ui/parts/Button.js";
import { colourOf } from "../ui/parts/Swatch.js";
import { look } from "../ui/parts/state.js";
import { type CloseWhy, type Win, windows } from "../ui/parts/Window.js";

export const isver = {
  title: "İş ver",
  question: "Hangi iş başlasın?",
  leadOurs: "Ekiplerimiz ve her birinin başlatabileceği işler.",
  leadTheirs: "Bu şirketin ekipleri ve her birinin başlatabileceği işler.",
  self: "Kendiliğinden çalışır.",
  add: "Dosya ekle",
  note: "Yeni ekip, Ekipler sekmesinden kurulur.",
  teams: "Ekipler",
  research: "Araştırma turu",
  researchTeam: "Araştırma",
  researchLine: "Şirketi açık kaynaklardan araştırır.",
  /** "en çok 12 $": a whole number as it is, else with a comma. */
  cap: (usd: number) =>
    `en çok ${Number.isInteger(usd) ? usd : usd.toLocaleString("tr-TR", { minimumFractionDigits: 2 })} $`,
} as const;

/** A job a screen can start now. `meta` is what the data gives of its time and cap; null when nothing. */
export type IsverJob = { id: string; label: string; meta: string | null; press: () => void };
export type IsverTeam = {
  key: string;
  name: string;
  line: string | null;
  /** Beyin ekibi: it works by itself; `add` is its one button (null where the page cannot add). */
  self?: { add: (() => void) | null };
  jobs: IsverJob[];
};

/** The body: the question and the blocks. Arrow keys move between the job buttons. */
export function IsverView({ ours, teams }: { ours: boolean; teams: IsverTeam[] }) {
  const box = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"];
    if (!keys.includes(event.key)) return;
    const all = [...(box.current?.querySelectorAll<HTMLElement>("[data-isver-job]") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (all.length === 0) return;
    event.preventDefault();
    const down = event.key === "ArrowDown" || event.key === "ArrowRight";
    const next = at < 0 ? (down ? 0 : all.length - 1) : at + (down ? 1 : -1);
    all[(next + all.length) % all.length]?.focus();
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys move between the job buttons
    <div ref={box} data-isver="" className="px-8 pt-6 pb-8" onKeyDown={move}>
      <h3 className="text-title leading-[1.15] font-medium tracking-[-0.01em]">{isver.question}</h3>
      <p className="text-lead mt-2 max-w-[60ch] text-grey-6">
        {ours ? isver.leadOurs : isver.leadTheirs}
      </p>
      <ul aria-label={isver.teams} className="mt-6 border-t border-grey-2">
        {teams.map((team) => (
          <li
            key={team.key}
            data-team={team.key}
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-6 border-b border-grey-2 py-4"
          >
            <div className="min-w-0">
              <p className="text-lead leading-6 font-medium">{team.name}</p>
              {team.line && <p className="mt-1 text-grey-6">{team.line}</p>}
            </div>
            {team.self ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-grey-5">{isver.self}</span>
                {team.self.add && <Button label={isver.add} icon="plus" onPress={team.self.add} />}
              </div>
            ) : (
              <div className="flex flex-col justify-center gap-2">
                {team.jobs.map((job) => (
                  <button
                    key={job.id}
                    type="button"
                    data-isver-job={job.id}
                    onClick={job.press}
                    className={`flex h-8 items-center gap-3 border border-grey-3 pr-2 pl-3 text-left whitespace-nowrap hov:border-grey-4 hov:bg-grey-2 prs:bg-grey-3 ${look.motion} ${look.focus}`}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      <b className="font-medium">{job.label}</b>
                      {job.meta && <span className="text-grey-5"> · {job.meta}</span>}
                    </span>
                    <span className="text-grey-5">
                      <Icon name="go" />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-4 text-grey-5">{isver.note}</p>
    </div>
  );
}

/**
 * The body with its data. Teams come from the Brain's own list; research is ours to start, in the
 * newworker view only, and its cap is the plan's Standart cap. Nothing is drawn for a figure the data
 * does not give (the time of a job).
 */
export function IsverBody({
  slug,
  ours,
  onResearch,
  onClose,
}: {
  slug: string;
  ours: boolean;
  onResearch: () => void;
  onClose: () => void;
}) {
  const keyboard = useKeyboard();
  const canAdd = useHandled("add");
  const asked = useQuery(brainTeamsQuery(slug));
  // A list that could not be read leaves our own research job standing: it needs nothing of the list.
  const read = asked.isPending ? undefined : (asked.data?.teams ?? []);
  const plan = useQuery({ ...researchPlanQuery(slug), enabled: ours }).data;
  const cap = plan?.depths.standard.cap_usd;
  const research: IsverJob = {
    id: "research",
    label: isver.research,
    meta: cap !== undefined ? isver.cap(cap) : null,
    press: () => {
      onClose();
      onResearch();
    },
  };
  const teams: IsverTeam[] = (read ?? []).map((t) => ({
    key: t.key,
    name: t.name,
    line: t.line ?? null,
    ...(t.key === "beyin"
      ? {
          self: {
            add: canAdd
              ? () => {
                  onClose();
                  keyboard.run("add");
                }
              : null,
          },
        }
      : {}),
    jobs: t.key === "arastirma" && ours ? [research] : [],
  }));
  // Ours: the research team is always there, even when the list does not name it.
  if (ours && read && !read.some((t) => t.key === "arastirma"))
    teams.push({
      key: "arastirma",
      name: isver.researchTeam,
      line: isver.researchLine,
      jobs: [research],
    });
  return <IsverView ours={ours} teams={read ? teams : []} />;
}

const ID = "isver";

/** Opens İş ver on a Brain while mounted, and takes it away when unmounted. */
export function IsverWindow({
  brain,
  onClose,
  onResearch,
}: {
  brain: Pick<BrainCard, "id" | "slug" | "name" | "kind" | "phase">;
  onClose: () => void;
  onResearch: () => void;
}) {
  const [view] = useView(brain.slug);
  const latest = useRef({ onClose, onResearch });
  latest.current = { onClose, onResearch };
  const ours = view === "our";
  const { id, slug, name, kind, phase } = brain;
  useEffect(() => {
    const win: Win = {
      id: ID,
      mode: "odak",
      icon: LayoutGrid,
      title: isver.title,
      controls: [],
      brain: { name, colour: colourOf(id), fill: squareFill({ kind, phase }) },
      size: { w: 720, h: "auto", wl: 800, hl: "auto" },
      body: (
        <IsverBody
          slug={slug}
          ours={ours}
          onClose={() => windows.close(ID)}
          onResearch={() => latest.current.onResearch()}
        />
      ),
      onClose: (_why: CloseWhy) => latest.current.onClose(),
    };
    windows.open(win);
  }, [id, slug, name, kind, phase, ours]);
  useEffect(() => () => windows.close(ID), []);
  return null;
}
