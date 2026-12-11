// Cards (design/README.md 11.4): Brain 320 × 240, report 320 × 160, waiting 320 wide. The whole
// card is one link; actions show on hover, top right; the rest sit in "…". Point (400 ms) grows a
// Brain card over its neighbours, which dim by colour and do not move (law 4). A decided waiting
// card folds to "Onaylandı · Geri al" for 5 s, then the row closes up in 320. Copies Vercel's
// project cards and Linear's Inbox.

import { type ReactNode, useEffect, useState } from "react";
import { LAYER } from "../layers.js";
import { LoadLine } from "./Busy.js";
import { Button } from "./Button.js";
import { type Colour, Swatch } from "./Swatch.js";
import { look, press, type State, stateAttrs } from "./state.js";

/** A grid of cards: when one is pointed at, the others dim by colour. Nothing moves. */
export const cardGrid =
  "flex flex-wrap gap-6 [&:has([data-point])>[data-part^=card]:not([data-point])]:text-grey-5";

const frame = `group/card relative flex-none border border-grey-2 bg-night text-paper hov:bg-grey-1 prs:bg-grey-2 data-[st=selected]:bg-grey-2 data-[st=selected]:border-l-2 data-[st=selected]:border-l-paper data-[st=error]:border-risk has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-paper data-[force=focus]:outline-2 data-[force=focus]:outline-solid data-[force=focus]:outline-offset-2 data-[force=focus]:outline-paper ${look.motion}`;

/** The link that is the whole card, and the actions over it, top right, on hover. */
function Shell({
  kind,
  href,
  label,
  state,
  force,
  point,
  actions,
  className,
  children,
  onOpen,
  visitor,
}: {
  onOpen?: (from: HTMLElement) => void;
  /** Our team on a public Brain (TeamCard). */
  visitor?: boolean;
  kind: string;
  href: string;
  label: string;
  state: State;
  force?: State | "point";
  point?: boolean;
  actions?: ReactNode;
  className: string;
  children: ReactNode;
}) {
  const [pointed, setPointed] = useState(false);
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer && clearTimeout(timer)), [timer]);
  const grown = point && (pointed || force === "point");
  const forced = force === "point" ? undefined : force;
  return (
    <article
      data-part={`card.${kind}`}
      data-point={grown || undefined}
      data-visitor={visitor || undefined}
      aria-label={label}
      {...stateAttrs(state, forced)}
      onPointerDown={press.onPointerDown}
      onPointerEnter={() => {
        if (point) setTimer(setTimeout(() => setPointed(true), 400));
      }}
      onPointerLeave={() => {
        if (timer) clearTimeout(timer);
        setPointed(false);
      }}
      className={`${frame} ${className} ${grown ? `${LAYER.float} scale-[1.04] bg-grey-1 transition-[scale,background-color]` : ""}`}
    >
      {/* The whole card is one link; its name is the card's title. */}
      <a
        href={href}
        title={label}
        className="absolute inset-0 outline-none"
        onClick={(event) => {
          if (!onOpen) return;
          event.preventDefault();
          onOpen(event.currentTarget);
        }}
      >
        <span className="sr-only">{label}</span>
      </a>
      {children}
      {actions && (
        <div className="absolute top-2 right-2 hidden gap-1 group-focus-within/card:flex group-hover/card:flex group-data-[force=hover]/card:flex">
          {actions}
        </div>
      )}
      {(state === "loading" || forced === "loading") && <LoadLine />}
    </article>
  );
}

/** Grey-2 blocks where the words will be, at their final sizes. */
function Blocks({ rows }: { rows: string[] }) {
  return (
    <div aria-hidden="true" className="grid gap-2">
      {rows.map((w, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed sample blocks.
        <i key={i} className={`block h-3 bg-grey-2 ${w}`} />
      ))}
    </div>
  );
}

export type BrainCardData = {
  name: string;
  phase: string;
  colour: Colour;
  drafts: number;
  numbers: { label: string; value: number }[];
};

export function BrainCard({
  brain,
  force,
  loading = false,
  error,
  selected = false,
  onOpen,
}: {
  brain: BrainCardData;
  force?: State | "point";
  loading?: boolean;
  error?: string;
  selected?: boolean;
  onOpen?: (from: HTMLElement) => void;
}) {
  const busy = loading || force === "loading";
  const failed = error ?? (force === "error" ? "Okunamadı. Sayfayı yenileyin." : undefined);
  return (
    <Shell
      kind="brain"
      href="#"
      label={brain.name}
      state={busy ? "loading" : failed ? "error" : selected ? "selected" : "rest"}
      force={force}
      onOpen={onOpen}
      point
      className="flex h-[240px] w-[320px] flex-col gap-3 p-3"
      actions={<Button kind="icon" size="S" icon="menu" label="Daha" />}
    >
      <div aria-hidden="true" className="h-[88px] bg-grey-1">
        <svg viewBox="0 0 296 88" aria-hidden="true" className="size-full">
          {[18, 64, 120, 170, 222, 260].map((x, i) => (
            <circle key={x} cx={x} cy={22 + ((i * 29) % 50)} r="3" className="fill-grey-4" />
          ))}
        </svg>
      </div>
      {busy ? (
        <Blocks rows={["w-40", "w-24", "w-56"]} />
      ) : (
        <>
          <div className="flex items-center gap-2">
            <Swatch colour={brain.colour} />
            <span className="text-head font-medium">{brain.name}</span>
          </div>
          <p className="num text-grey-5">
            {brain.phase} · {brain.drafts} taslak bekliyor
          </p>
          {failed ? (
            <p role="alert" className="num text-grey-6">
              {failed}
            </p>
          ) : (
            <dl className="mt-auto grid grid-cols-3 gap-2">
              {brain.numbers.map((n) => (
                <div key={n.label}>
                  <dt className="lbl text-grey-5">{n.label}</dt>
                  <dd className="text-head">{n.value.toLocaleString("tr")}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
    </Shell>
  );
}

/** The report's file, a mark typed in capitals like "MB". */
const FORMAT = "PDF";

/**
 * Three kinds of report, each a 2 px edge (plan 4, task P.2): the guest edition, the first report, and our view
 * (never on a customer's screen).
 */
export type ReportKind = "guest" | "first" | "our_view";
const EDGE: Record<ReportKind, string> = {
  guest: "border-l-data-2",
  first: "border-l-data-1",
  our_view: "border-l-data-5",
};

export function ReportCard({
  id,
  date,
  title,
  kind,
  pdf = null,
  printing = false,
  onPdf,
  fresh = false,
  force,
  selected = false,
  onOpen,
  href = "#",
}: {
  /** Fetches the file (P.3); without it the mark is a plain link to `pdf`. */
  onPdf?: () => void;
  /** P.3: a finished report whose file is not kept yet: "PDF hazırlanıyor", in grey, not a link. */
  printing?: boolean;
  selected?: boolean;
  onOpen?: (from: HTMLElement) => void;
  /** The report's number, "R-0001". */
  id: string;
  date: string;
  /** Two lines at most. */
  title: string;
  kind: ReportKind;
  /** The printed file's address; the mark shows only when there is one. */
  pdf?: string | null;
  /** Just made: one word says so. Never yellow: it is a finished thing. */
  fresh?: boolean;
  force?: State;
  /** Where the card leads without a script: the report's own page. */
  href?: string;
}) {
  const busy = force === "loading";
  return (
    <Shell
      kind="report"
      href={href}
      label={`${id} ${title}`}
      state={selected ? "selected" : "rest"}
      force={force}
      onOpen={onOpen}
      className={`flex h-[160px] w-[320px] flex-col gap-2 border-l-2 p-3 ${EDGE[kind]}`}
    >
      {busy ? (
        <Blocks rows={["w-28", "w-64", "w-48"]} />
      ) : (
        <>
          <p className="num flex gap-2 text-grey-5">
            <span>{id}</span>
            <span>{date}</span>
            {fresh && <span className="text-paper">Yeni</span>}
          </p>
          <p className="line-clamp-2 text-head">{title}</p>
          {pdf !== null &&
            (onPdf ? (
              <button
                type="button"
                onClick={onPdf}
                className="lbl relative mt-auto self-start text-grey-5 hover:text-paper hover:underline"
              >
                {FORMAT}
              </button>
            ) : (
              <a
                href={pdf}
                className="lbl relative mt-auto self-start text-grey-5 hover:text-paper hover:underline"
              >
                {FORMAT}
              </a>
            ))}
          {pdf === null && printing && (
            <p className="lbl relative mt-auto self-start text-grey-5">PDF hazırlanıyor</p>
          )}
        </>
      )}
    </Shell>
  );
}

export function WaitingCard({
  reason,
  text,
  answers,
  force,
}: {
  reason: "onay" | "soru" | "sınır";
  text: string;
  answers: string[];
  force?: State;
}) {
  const [deciding, setDeciding] = useState(false);
  const [decided, setDecided] = useState<string | null>(
    force === "done" ? (answers[0] ?? "") : null,
  );
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (decided === null || force) return;
    // Folded with "Geri al" for 5 s, then the row closes up.
    const timer = setTimeout(() => setGone(true), 5000);
    return () => clearTimeout(timer);
  }, [decided, force]);
  const busy = deciding || force === "loading";
  const failed = force === "error";
  return (
    <div
      data-part="card.waiting-row"
      className={`grid transition-[grid-template-rows] duration-(--nw-panel) ${gone ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`}
    >
      <div className="min-h-0 overflow-hidden">
        {decided !== null ? (
          <div className="flex h-8 w-[320px] items-center gap-2 border border-grey-2 px-3 text-grey-5">
            {decided === "Onayla" ? "Onaylandı" : `${decided} seçildi`} ·
            <Button
              kind="icon"
              size="S"
              icon="back"
              label="Geri al"
              onPress={() => setDecided(null)}
            />
          </div>
        ) : (
          <Shell
            kind="waiting"
            href="#"
            label={text}
            state={busy ? "loading" : failed ? "error" : "rest"}
            force={force}
            className="flex w-[320px] flex-col gap-2 p-3"
          >
            <p className="lbl text-grey-5">{reason}</p>
            <p className="line-clamp-3">{text}</p>
            {failed && (
              <p role="alert" className="num text-grey-6">
                Kaydedilemedi. Yeniden deneyin.
              </p>
            )}
            <div className="relative flex gap-2">
              {answers.map((answer, i) => (
                <Button
                  key={answer}
                  size="S"
                  kind={i === 0 ? "main" : "quiet"}
                  label={answer}
                  loading={busy && i === 0}
                  onPress={() => {
                    setDeciding(true);
                    // The sample answers at once; a real decision waits for the server.
                    setTimeout(() => {
                      setDeciding(false);
                      setDecided(answer);
                    }, 600);
                  }}
                />
              ))}
            </div>
          </Shell>
        )}
      </div>
    </div>
  );
}

/** A team's state, in one word (designs/4-agent-area.md, step 4c). */
export type TeamState = "working" | "queued" | "idle" | "paused" | "person";
export const TEAM_STATE_WORD: Record<TeamState, string> = {
  working: "Çalışıyor",
  queued: "Sırada",
  idle: "Boşta",
  paused: "Duraklatıldı",
  person: "Sizi bekliyor",
};

export type TeamCardData = {
  mark: string;
  name: string;
  /** What the team does, in one line. Left out until the read sends it. */
  line?: string;
  /** Left out until the read can tell it. */
  state?: TeamState;
  /** When its newest job started, in words ("Son iş 14:32"). Left out when it has none. */
  last?: string;
  /** How many of its jobs wait for the person, and where the longest-waiting one opens. */
  waiting?: { n: number; href: string; onOpen?: () => void };
  /** Its steps by name, in order: shown while the card is pointed at. */
  flow?: readonly string[];
};

/**
 * A team card on Ekipler, 320 wide: its mark, name, one line, its state in a word and its last job's
 * time; 160 high once it has its line, short without one (no empty band). Nothing that blinks (his
 * word, 1829). The one number is what waits for the person, in yellow, and it opens the job that has
 * waited longest (designs/4-agent-area.md, step 4c). Pointed at, a card with a link shows its flow
 * as a line of steps. A visitor (our team on a public Brain) has a dashed edge. Yellow only while a
 * step of the team runs now, or when it waits for the person: the same rule as the strip.
 * Without `href` there is no page to open yet, and the card is not a link.
 */
export function TeamCard({
  team,
  href,
  visitor = false,
  force,
  onOpen,
}: {
  team: TeamCardData;
  href?: string;
  visitor?: boolean;
  force?: State | "point";
  onOpen?: (from: HTMLElement) => void;
}) {
  const busy = force === "loading";
  // The flow shows on point, and only a card that opens can be pointed at.
  const flow = href !== undefined && team.flow && team.flow.length > 0 ? team.flow : undefined;
  const body = busy ? (
    <Blocks rows={["w-8", "w-40", "w-56"]} />
  ) : (
    <>
      <span
        aria-hidden="true"
        className="num grid size-8 flex-none place-items-center border border-grey-3 font-medium text-grey-6"
      >
        {team.mark}
      </span>
      <p className="text-head font-medium">{team.name}</p>
      {team.line && <p className="line-clamp-2 text-grey-6">{team.line}</p>}
      {(team.state || team.last || team.waiting) && (
        <div className="mt-auto flex items-center gap-2 text-grey-5">
          {team.state && (
            <p data-state={team.state} className="flex items-center gap-2">
              {(team.state === "working" || team.state === "person") && (
                <i aria-hidden="true" className="block size-[7px] flex-none bg-yellow" />
              )}
              <span className={team.state === "person" ? "text-paper" : undefined}>
                {TEAM_STATE_WORD[team.state]}
              </span>
            </p>
          )}
          {team.last && <p className="num">{team.last}</p>}
          {team.waiting && team.waiting.n > 0 && (
            <a
              href={team.waiting.href}
              onClick={(event) => {
                if (!team.waiting?.onOpen || event.metaKey || event.ctrlKey) return;
                event.preventDefault();
                team.waiting.onOpen();
              }}
              data-waiting=""
              aria-label={`${team.waiting.n.toLocaleString("tr")} iş sizi bekliyor`}
              className={`num relative z-10 ml-auto flex h-5 min-w-5 items-center justify-center bg-yellow px-1 font-medium text-night ${look.focus}`}
            >
              {team.waiting.n.toLocaleString("tr")}
            </a>
          )}
        </div>
      )}
      {flow && (
        <ol
          aria-label={`${team.name} akışı`}
          data-flow=""
          // Under the card, on the float layer the pointed card is on: the cards around it do not move.
          className="absolute top-full -right-px -left-px hidden flex-wrap gap-x-2 gap-y-1 border border-t-0 border-grey-2 bg-grey-1 p-3 text-grey-6 in-data-[point]:flex"
        >
          {flow.map((name, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a step's place in the flow is its key.
            <li key={i} className="flex items-center gap-2 whitespace-nowrap">
              {i > 0 && <i aria-hidden="true" className="block h-px w-2 bg-grey-4" />}
              {name}
            </li>
          ))}
        </ol>
      )}
    </>
  );
  const edge = `flex w-[320px] flex-col gap-2 p-3 ${team.line || busy ? "h-[160px]" : ""} ${visitor ? "border-dashed border-grey-3" : ""}`;
  if (href === undefined)
    return (
      <article
        data-part="card.team"
        data-visitor={visitor || undefined}
        aria-label={team.name}
        {...stateAttrs(busy ? "loading" : "rest", force === "point" ? undefined : force)}
        className={`relative flex-none border border-grey-2 bg-night text-paper ${edge}`}
      >
        {body}
        {busy && <LoadLine />}
      </article>
    );
  return (
    <Shell
      kind="team"
      href={href}
      label={team.name}
      state={busy ? "loading" : "rest"}
      force={force}
      onOpen={onOpen}
      point={flow !== undefined}
      visitor={visitor}
      className={edge}
    >
      {body}
    </Shell>
  );
}
