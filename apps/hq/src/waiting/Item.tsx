// One line of Bekleyen. At rest it is a mark, a title, the Brain's name and the age. Pointing at it
// (the pointer rests a moment) opens it over its neighbours, a click or the Tab key pins it, Esc lets
// go (design/README.md, 4). Open, it shows the fact it is about and the one fixed form.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ApiFailure, api, failureCode } from "../api/client.js";
import { claimQuery, clashGroupQuery } from "../api/queries.js";
import { usePanel } from "../shell/panel.js";
import { button } from "../ui/bits.js";
import { trDay } from "../ui/dates.js";
import { type DecideBody, DecideForm } from "./DecideForm.js";
import { refreshAfterDecision } from "./refresh.js";
import type { QueueLine } from "./types.js";
import { age, CHANGE_SET_SOON, KIND_WORD, refusal, W } from "./words.js";

/** The mark of a line that needs a person: the one yellow square (design/README.md, 2). */
export function NeedsMark() {
  return <i aria-hidden="true" className="block size-square flex-none bg-yellow" />;
}

/** An item is a waiting fact when it is kind approve and it points at a claim (not at a change set). */
export const isFactItem = (line: QueueLine): boolean =>
  line.kind === "approve" && line.points_at?.type === "claim";

const TRUST: Record<string, string> = {
  draft: "Taslak",
  checked: "Denetlendi",
  confirmed: "Onaylı",
};

const dayWord = (day: string) => `${trDay(day)} ${day.slice(0, 4)}`;

/** The fact a line is about: its words cut at three lines, when it was true, its trust, its quote and its source. */
function Fact({ line, slug }: { line: QueueLine; slug: string }) {
  const panel = usePanel();
  const claimId = line.points_at?.type === "claim" ? line.points_at.id : "";
  const read = useQuery(claimQuery(slug, claimId));
  // A clash line knows its two files from its group: the older one is the file that is not this fact's.
  const group = useQuery({
    ...clashGroupQuery(slug, line.group_id ?? ""),
    enabled: line.group_id != null,
  });
  if (read.isError) return <p className="text-grey-6">{W.readFailed}</p>;
  const claim = read.data?.claim;
  if (!claim) return <p className="text-grey-6">{W.reading}</p>;
  const when =
    claim.true_from || claim.true_to
      ? `${claim.true_from ? dayWord(claim.true_from) : "…"} – ${claim.true_to ? dayWord(claim.true_to) : "…"}`
      : null;
  const older = group.data?.group.records.find((r) => r.id !== claim.source?.id);
  const page = claim.passage?.page;
  const pageLast = claim.passage?.page_last;
  return (
    <div className="grid gap-2">
      <p className="line-clamp-3 leading-normal">{claim.body}</p>
      <p className="num text-grey-5">
        {TRUST[claim.trust]}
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
        {older && (
          <button
            type="button"
            className={button()}
            onClick={() => panel.open("source", { slug, id: older.id })}
          >
            {W.openOlder}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * What an open line holds: its fact and the form. Used by the line itself and by a line a person took
 * out of a clash group's decision. `onGone` is called when the line is decided, or when it turns out
 * it was decided already (then with the sentence to show).
 */
export function ItemBody({
  line,
  onGone,
  withFact = true,
}: {
  line: QueueLine;
  onGone: (id: string, notice?: string) => void;
  /** False: the fact is not read (a line taken out of a group reads it only when the person asks). */
  withFact?: boolean;
}) {
  const queries = useQueryClient();
  const slug = line.brain?.slug ?? null;
  const [message, setMessage] = useState<string | null>(null);
  const fact = isFactItem(line);
  const changeSet = line.points_at?.type === "change_set";
  // One decision, one call: the form stays locked from the press until the line has left or the error shows.
  const sent = useRef(false);
  const decide = useMutation({
    mutationFn: (body: DecideBody) => api.decide(line.id, body),
    onSuccess: () => {
      refreshAfterDecision(queries, slug);
      onGone(line.id);
    },
    onError: (error) => {
      const code = failureCode(error);
      if (code === "already_decided") {
        refreshAfterDecision(queries, slug);
        onGone(line.id, refusal(code));
        return;
      }
      sent.current = false;
      setMessage(error instanceof ApiFailure ? refusal(code) : refusal("no_answer"));
    },
  });
  return (
    <div className="grid gap-3">
      {withFact && slug !== null && line.points_at?.type === "claim" && (
        <Fact line={line} slug={slug} />
      )}
      {changeSet ? (
        <p className="leading-normal text-grey-6">{CHANGE_SET_SOON}</p>
      ) : (
        <DecideForm
          kind={line.kind}
          fact={fact}
          busy={decide.isPending || decide.isSuccess}
          message={message}
          onSend={(body) => {
            if (sent.current) return;
            sent.current = true;
            setMessage(null);
            decide.mutate(body);
          }}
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
  dim,
  leaving,
  onPoint,
  onPin,
  onGone,
}: {
  line: QueueLine;
  open: boolean;
  /** Another line is open: this one goes quiet (by colour, never by opacity). */
  dim: boolean;
  leaving: boolean;
  onPoint: (id: string | null) => void;
  onPin: (id: string) => void;
  onGone: (id: string, notice?: string) => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // A line that is leaving does not open again under a pointer that was resting on it.
  useEffect(() => {
    if (leaving) clearTimeout(timer.current);
  }, [leaving]);
  const panelId = `item-${line.id}`;
  return (
    <li
      data-item={line.id}
      data-open={open ? "" : undefined}
      className={`relative border-t border-grey-2 transition-transform ${leaving ? "-translate-x-6 text-grey-5" : ""} ${open ? "z-10" : ""}`}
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
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => onPin(line.id)}
        className={`grid h-9 w-full cursor-pointer grid-cols-[11px_minmax(0,1fr)_auto] items-center gap-x-3 px-pad text-left -outline-offset-2 outline-paper focus-visible:outline-2 desk:grid-cols-[11px_120px_minmax(0,1fr)_minmax(0,200px)_56px] ${open ? "bg-grey-1" : ""} ${dim ? "text-grey-5" : ""}`}
      >
        <NeedsMark />
        <span className="lbl text-grey-5 max-desk:hidden">{KIND_WORD(line.kind)}</span>
        <span className="truncate font-medium">{line.title}</span>
        <span className="truncate text-grey-5 max-desk:hidden">{line.brain?.name}</span>
        <span className="num text-right text-grey-5">{age(line.created_at)}</span>
      </button>
      {open && (
        <div
          id={panelId}
          className="absolute inset-x-0 top-full z-10 max-h-[calc(100vh-16rem)] overflow-y-auto border border-grey-3 bg-grey-1 p-pad"
        >
          <ItemBody line={line} onGone={onGone} />
        </div>
      )}
    </li>
  );
}
