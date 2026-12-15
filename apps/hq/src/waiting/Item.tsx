// One line of Bekleyen. At rest it is a mark, a title, the Brain's name and the age. Pointing at it
// (the pointer rests a moment) opens it over its neighbours, a click or the Tab key pins it, Esc lets
// go (design/README.md, 4). Open, it shows the fact it is about and the one fixed form.

import type { QueueItemKind } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { api, failureCode } from "../api/client.js";
import { claimQuery, doorQuery, meQuery } from "../api/queries.js";
import { ChangeCard } from "../changes/ChangeCard.js";
import { usePanel } from "../shell/panel.js";
import { button } from "../ui/bits.js";
import { trDay } from "../ui/dates.js";
import { MONEY_ROLES } from "../ui/money.js";
import { readDates } from "../ui/read-dates.js";
import { TRUST_WORD } from "../ui/wordlist.js";
import { Compare, useClashFiles, useOrientedLine } from "./Compare.js";
import { DAY_WORD, DangerBody, DayLine, DayLink } from "./DangerCard.js";
import { type DecideBody, DecideForm } from "./DecideForm.js";
import { clearDraft } from "./draft.js";
import { HoldStrip } from "./HoldStrip.js";
import {
  clearHold,
  type Hold,
  onSettled,
  startHold,
  useHold,
  type Where,
  wasTakenBack,
} from "./hold.js";
import { useLeftChecked } from "./left.js";
import { refreshAfterDecision } from "./refresh.js";
import type { QueueLine } from "./types.js";
import { ALLOWANCE_WORD, age, KIND_WORD, MATCH_WORD, parts, refusal, W } from "./words.js";

/** The mark of a line that needs a person: the one yellow square (design/README.md, 2). */
export function NeedsMark() {
  return <i aria-hidden="true" className="block size-square flex-none bg-yellow" />;
}

/** A grey square: nothing waits on the reader's decision (a clash with nothing to compare). */
export function QuietMark() {
  return <i aria-hidden="true" className="block size-square flex-none bg-grey-4" />;
}

/** A clash with no fact to point at, or no Brain to read it in: it has nothing to compare and is never decided blind. */
export const isBlindClash = (line: QueueLine): boolean =>
  line.kind === "clash" && !(line.points_at?.type === "claim" && line.brain?.slug);

/** Where a hold started, for the sign-in that may come after the person has moved on. */
export const whereOf = (router: ReturnType<typeof useRouter>, id: string): Where => ({
  here: () => router.state.location.href,
  replace: (href) => void router.history.replace(href),
  id,
});

/** An item is a waiting fact when it is kind approve and it points at a claim (not at a change set). */
export const isFactItem = (line: QueueLine): boolean =>
  line.kind === "approve" && line.points_at?.type === "claim";

const dayWord = (day: string) => `${trDay(day)} ${day.slice(0, 4)}`;

/** The fact a line is about: its words cut at three lines, when it was true, its trust, its quote and its source. */
export function Fact({ line, slug }: { line: QueueLine; slug: string }) {
  const panel = usePanel();
  const claimId = line.points_at?.type === "claim" ? line.points_at.id : "";
  const read = useQuery(claimQuery(slug, claimId));
  if (read.isError) return <p className="text-grey-6">{W.readFailed}</p>;
  const claim = read.data?.claim;
  if (!claim) return <p className="text-grey-6">{W.reading}</p>;
  const when =
    claim.true_from || claim.true_to
      ? `${claim.true_from ? dayWord(claim.true_from) : "…"} – ${claim.true_to ? dayWord(claim.true_to) : "…"}`
      : null;
  const page = claim.passage?.page;
  const pageLast = claim.passage?.page_last;
  return (
    <div className="grid gap-2">
      <p className="line-clamp-3 leading-normal">{readDates(claim.body)}</p>
      <p className="num text-grey-5">
        {TRUST_WORD[claim.trust]}
        {when && ` · ${when}`}
      </p>
      {claim.quote && (
        <p className="line-clamp-3 border-l border-grey-3 pl-3 leading-normal text-grey-6">
          “{claim.quote}”
        </p>
      )}
      {claim.source && (
        <p className="num text-grey-5">
          {W.sourceName}: {claim.source.title}
          {page != null &&
            `, s. ${page}${pageLast != null && pageLast !== page ? `–${pageLast}` : ""}`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={button()}
          onClick={() => panel.open("fact", { slug, id: claim.id })}
        >
          {W.openFact}
        </button>
        {claim.source && (
          <button
            type="button"
            className={button()}
            onClick={() => {
              const source = claim.source;
              if (source) panel.open("source", { slug, id: source.id });
            }}
          >
            {W.openSource}
          </button>
        )}
      </div>
    </div>
  );
}

/** A step's question: what it asks, and why the agent leans to its pick. */
function QuestionBody({
  question,
  title,
}: {
  question: NonNullable<QueueLine["question"]>;
  title: string;
}) {
  return (
    <div className="grid gap-1">
      {question.question !== title && <p className="leading-normal">{question.question}</p>}
      <p className="leading-normal text-grey-6">{question.why}</p>
    </div>
  );
}

/** A match: the question, the two things side by side, and where each one was met. */
function MatchBody({ line }: { line: QueueLine }) {
  const m = parts(line).match;
  if (!m) return null;
  return (
    <div className="grid gap-3">
      <p className="lbl text-grey-5">{m.question}</p>
      <div className="grid min-w-0 gap-6 desk:grid-cols-2">
        {[m.a, m.b].map((side, i) => (
          <div key={i === 0 ? "a" : "b"} className="grid min-w-0 content-start gap-1">
            <p className="font-medium leading-normal">{side.name}</p>
            <p className="leading-normal text-grey-5">
              {W.sourceName}: {side.source || W.noSource}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Follows the hold of one decision for the line that owns it, even while its form is closed: when the
 * call has gone through the line leaves (`onDone`), when someone else decided first it leaves with its
 * sentence, and any other failure and Geri al open the line again (`onBack`).
 */
export function useDecisionOutcome(
  key: string,
  on: {
    done: (notice?: string, result?: unknown) => void;
    back?: () => void;
  },
): Hold | null {
  const hold = useHold(key);
  const latest = useRef(on);
  latest.current = on;
  useEffect(() => onSettled(key, (result) => latest.current.done(undefined, result)), [key]);
  const seen = useRef<Hold | null>(null);
  useEffect(() => {
    if (hold === null) {
      seen.current = null;
      if (wasTakenBack(key)) latest.current.back?.();
      return;
    }
    if (hold.phase !== "failed" || seen.current === hold) return;
    seen.current = hold;
    if (hold.code === "already_decided") {
      clearHold(key);
      latest.current.done(refusal("already_decided"));
    } else latest.current.back?.();
  }, [hold, key]);
  return hold;
}

/**
 * What an open line holds: its fact and the form. Used by the line itself and by a line a person took
 * out of a clash group's decision. A decision is held for 10 seconds first (hold.ts); the line's owner
 * (`useDecisionOutcome`) hears when it was sent and shows the strip, except inside a group, where this does.
 */
/** A line's body. A danger request is decided in Ayarlar, not here (DangerCard.tsx); every other line takes its form. */
export function ItemBody(props: { line: QueueLine; withFact?: boolean; inGroup?: boolean }) {
  if (props.line.kind === "danger") return <DangerBody line={props.line} />;
  return <DecidingBody {...props} />;
}

function DecidingBody({
  line,
  withFact = true,
  inGroup = false,
}: {
  line: QueueLine;
  /** False: the fact is not read (a line taken out of a group reads it only when the person asks). */
  withFact?: boolean;
  /** The line stands inside a clash group's panel: its hold strip shows here, not under a row. */
  inGroup?: boolean;
}) {
  const queries = useQueryClient();
  const router = useRouter();
  const slug = line.brain?.slug ?? null;
  const key = `item:${line.id}`;
  const hold = useHold(key);
  const checked = useLeftChecked(key, line);
  const fact = isFactItem(line);
  const role = useQuery(meQuery).data?.person.role;
  const mayRaise = role !== undefined && MONEY_ROLES.includes(role);
  const match = parts(line).match;
  const changeSet = line.points_at?.type === "change_set";
  const clash = line.kind === "clash" && line.points_at?.type === "claim";
  // A clash with no fact to point at, or no Brain to read it in, has nothing to compare: it is not decided blind.
  const blind = isBlindClash(line);
  // The newer file's fact on the new side, as the service decides it.
  const turned = useOrientedLine(slug, line, withFact);
  const sides = useClashFiles(slug, line, withFact && !turned.pending, turned.newId);
  const start = (body: DecideBody, button: string, words: string) => {
    startHold(
      key,
      async (keepalive) => {
        try {
          await api.decide(line.id, body, { keepalive });
        } catch (error) {
          const code = failureCode(error);
          if (code === "not_signed_in") queries.setQueryData(doorQuery.queryKey, false);
          if (code === "already_decided") {
            refreshAfterDecision(queries, slug);
            clearDraft(key);
          }
          throw error;
        }
        refreshAfterDecision(queries, slug);
        if (changeSet && slug !== null)
          void queries.invalidateQueries({ queryKey: ["changes", slug] });
        clearDraft(key);
      },
      {
        words,
        button,
        draft: { decision: body.decision },
        where: whereOf(router, line.id),
      },
    );
  };
  const holding = hold !== null && hold.phase !== "failed";
  const message =
    hold?.phase === "failed" && hold.code !== "already_decided" ? refusal(hold.code) : null;
  return (
    <div className="grid gap-3">
      {withFact &&
        slug !== null &&
        line.points_at?.type === "claim" &&
        (clash ? (
          <Compare
            slug={slug}
            newClaimId={turned.newId}
            olderClaimIds={turned.olderIds}
            oldFile={sides.oldFile}
          />
        ) : (
          <Fact line={line} slug={slug} />
        ))}
      {match && <MatchBody line={line} />}
      {line.question && <QuestionBody question={line.question} title={parts(line).headline} />}
      {line.kind === "danger_day" && <DayLine line={line} />}
      {changeSet && slug !== null && line.points_at !== null && (
        <ChangeCard slug={slug} id={line.points_at.id} />
      )}
      {inGroup && holding ? (
        <HoldStrip holdKey={key} hold={hold} />
      ) : !checked ? (
        <p className="text-grey-6">{W.reading}</p>
      ) : blind ? (
        // A clash is never decided without both sides: no form, only what is missing.
        <p data-blind-clash="" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-grey-6">
          {line.points_at?.type === "claim" ? W.clashNoBrain : W.clashNoFact}
          {slug !== null && (
            <Link to="/brains/$slug" params={{ slug }} className={button()}>
              {W.openBrain}
            </Link>
          )}
        </p>
      ) : (
        <DecideForm
          // The waiting list reads item kinds only: a `file` or `upload` line (line E4) is Bugün's.
          kind={line.kind as QueueItemKind}
          fact={fact}
          busy={holding}
          message={message}
          files={sides.files}
          words={
            match
              ? MATCH_WORD(match.noun)
              : line.kind === "allowance"
                ? ALLOWANCE_WORD
                : line.kind === "danger_day"
                  ? DAY_WORD
                  : undefined
          }
          draftKey={key}
          onSend={start}
          question={line.question}
          cap={line.cap}
          mayRaise={mayRaise}
          lead={
            line.kind === "danger_day" ? (
              <DayLink line={line} />
            ) : line.kind === "allowance" && line.allowance?.level === 100 && slug !== null ? (
              // The whole month is used: the move left is to look at the package (a lift is made there).
              <Link
                to="/brains/$slug/$tab"
                params={{ slug, tab: "settings" }}
                hash="bu-ay"
                className={button(true)}
              >
                Paket ve para'yı aç
              </Link>
            ) : undefined
          }
        />
      )}
    </div>
  );
}

/** How long a pointer must rest on a line before it opens. */
export const REST_MS = 140;
/** The move a decided line makes on its way out (--nw-fast). */
export const LEAVE_MS = 180;

export function Item({
  line,
  open,
  pinned = false,
  dim,
  leaving,
  onPoint,
  onPin,
  onGone,
}: {
  line: QueueLine;
  open: boolean;
  /** Held open by a press or the keys: it has its own height in the list. Only a hover opens over its neighbours. */
  pinned?: boolean;
  /** Another line is open: this one goes quiet (by colour, never by opacity). */
  dim: boolean;
  leaving: boolean;
  onPoint: (id: string | null) => void;
  onPin: (id: string) => void;
  onGone: (id: string, notice?: string) => void;
}) {
  const hold = useDecisionOutcome(`item:${line.id}`, {
    done: (notice) => onGone(line.id, notice),
    back: () => onPin(line.id),
  });
  const holding = hold !== null && hold.phase !== "failed";
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // A line that is leaving does not open again under a pointer that was resting on it.
  useEffect(() => {
    if (leaving) clearTimeout(timer.current);
  }, [leaving]);
  const panelId = `item-${line.id}`;
  const say = parts(line);
  const label = line.kind === "match" ? "Eşleşme" : KIND_WORD(line.kind);
  return (
    <li
      data-item={line.id}
      data-open={open ? "" : undefined}
      className={`relative border-t border-grey-2 transition-transform ${leaving ? "-translate-x-6 text-grey-5" : ""} ${open && !pinned ? "z-10" : ""}`}
      onPointerEnter={(e) => {
        if (e.pointerType === "touch") return;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => onPoint(line.id), REST_MS);
      }}
      onPointerLeave={() => {
        clearTimeout(timer.current);
        onPoint(null);
      }}
      onFocus={() => onPin(line.id)}
    >
      <button
        type="button"
        aria-expanded={open && !holding}
        aria-controls={open && !holding ? panelId : undefined}
        onClick={() => onPin(line.id)}
        className={`grid h-12 w-full cursor-pointer grid-cols-[11px_minmax(0,1fr)_auto] items-center gap-x-4 px-pad text-left -outline-offset-2 outline-paper focus-visible:outline-2 desk:grid-cols-[11px_minmax(0,1fr)_minmax(0,200px)_56px] ${open ? "bg-grey-1" : ""} ${dim ? "text-grey-5" : ""}`}
      >
        {holding ? (
          <i aria-hidden="true" className="block size-square flex-none" />
        ) : isBlindClash(line) ? (
          <QuietMark />
        ) : (
          <NeedsMark />
        )}
        <span className="flex min-w-0 items-baseline gap-3">
          <span className="truncate font-medium">{say.headline}</span>
          <span className="lbl flex-none text-grey-5">{label}</span>
        </span>
        <span className="truncate text-grey-5 max-desk:hidden">{line.brain?.name}</span>
        <span className="num text-right text-grey-5">{age(line.created_at)}</span>
      </button>
      {holding && <HoldStrip holdKey={`item:${line.id}`} hold={hold} />}
      {/* A held line's panel is shut by its class, not taken away: what was typed stays where it was. */}
      {open && (
        <div
          id={panelId}
          className={`${holding ? "hidden " : ""}${pinned ? "bg-grey-1 p-pad" : "absolute inset-x-0 top-full z-10 max-h-[calc(100vh-16rem)] overflow-y-auto border border-grey-3 bg-grey-1 p-pad"}`}
        >
          <ItemBody line={line} />
        </div>
      )}
    </li>
  );
}
