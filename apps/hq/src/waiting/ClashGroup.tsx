// A clash group on the list: every clash item of one pair of files, folded into one line. It is
// decided once (Eskisi kalsın, Yenisi geçsin, İkisi de doğru). Any line can be taken out of that
// decision with "Ayrı karar ver" and is then decided on its own, with its own form.

import { CLASH_EXCEPT_MAX, type clashDecideBody, queueLine } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { api, failureCode } from "../api/client.js";
import { claimQuery, clashGroupQuery, doorQuery } from "../api/queries.js";
import { button } from "../ui/bits.js";
import { readDates } from "../ui/read-dates.js";
import { Compare, FileDate, type Pair, useExampleFiles, useOrientedPairs } from "./Compare.js";
import { clearDraft, readDraft, writeDraft } from "./draft.js";
import { HoldStrip } from "./HoldStrip.js";
import { cancelHold, startHold, takeRefocus, useAnyHolding } from "./hold.js";
import { ItemBody, NeedsMark, REST_MS, useDecisionOutcome, whereOf } from "./Item.js";
import { useGroupLeft } from "./left.js";
import { refreshAfterDecision } from "./refresh.js";
import type { ClashGroupData, QueueLine } from "./types.js";
import { age, cutTitle, DECISION_WORD, FILTER_WORD, parts, refusal, W } from "./words.js";

const GROUP_DECISIONS = ["keep_old", "take_new", "both_true"] as const;

type GroupBody = z.input<typeof clashDecideBody>;

/**
 * One line inside the open group. At rest it shows its age; pointed at or focused it reads its fact once
 * and shows the fact's short line, so "Ayrı karar ver" is not picked blind. A line taken out shows its
 * form at once and reads its fact only when the person asks.
 */
function GroupLine({
  line,
  slug,
  isApart,
  locked,
  onSeparate,
  onBack,
  onGone,
}: {
  line: QueueLine;
  slug: string;
  isApart: boolean;
  /** The group's decision is on its way: nothing is taken out or put back now. */
  locked: boolean;
  onSeparate: () => void;
  onBack: () => void;
  onGone: (id: string, notice?: string) => void;
}) {
  // A line taken out is decided on its own: when its held call has gone through, it leaves.
  const own = useDecisionOutcome(`item:${line.id}`, { done: (notice) => onGone(line.id, notice) });
  // Once its own decision is on its way (sending) the line cannot be put back; while held it can, and that cancels the hold.
  const sending = own?.phase === "sending";
  const [peek, setPeek] = useState(false);
  const [showFact, setShowFact] = useState(false);
  const claimId = line.points_at?.type === "claim" ? line.points_at.id : "";
  const read = useQuery({ ...claimQuery(slug, claimId), enabled: peek && claimId !== "" });
  const tells = readDates(
    read.data?.claim.short || read.data?.claim.body.split("\n")[0] || parts(line).headline,
  );
  return (
    <li
      className="border-t border-grey-2 py-2"
      onPointerEnter={(e) => e.pointerType !== "touch" && setPeek(true)}
      onFocus={() => setPeek(true)}
    >
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 truncate">{tells}</span>
        <span className="num text-grey-5">{age(line.created_at)}</span>
        {isApart ? (
          <button type="button" disabled={locked || sending} className={button()} onClick={onBack}>
            {W.back}
          </button>
        ) : (
          <button type="button" disabled={locked} className={button()} onClick={onSeparate}>
            {W.separate}
          </button>
        )}
      </div>
      {isApart && (
        <div className="mt-3 grid gap-2">
          <span className="lbl-plain text-grey-5">{W.groupOnItsOwn}</span>
          {!showFact && claimId !== "" && (
            <div>
              <button type="button" className={button()} onClick={() => setShowFact(true)}>
                {W.showFact}
              </button>
            </div>
          )}
          <ItemBody line={line} withFact={showFact} inGroup />
        </div>
      )}
    </li>
  );
}

/** One example of a group: the newer fact beside the older one. Its old file is the group's other record. */
function PairView({
  slug,
  pair,
  data,
}: {
  slug: string;
  pair: Pair;
  data: ClashGroupData | undefined;
}) {
  const read = useQuery(claimQuery(slug, pair.newId));
  const source = read.data?.claim.source ?? null;
  const oldFile = source ? (data?.group.records.find((r) => r.id !== source.id) ?? null) : null;
  return (
    <Compare slug={slug} newClaimId={pair.newId} olderClaimIds={pair.olderIds} oldFile={oldFile} />
  );
}

export function ClashGroup({
  slug,
  groupId,
  data,
  loaded,
  open,
  pinned = false,
  dim,
  leaving,
  gone,
  onPoint,
  onPin,
  onGone,
  onGroupDecided,
  onGroupConflict,
}: {
  slug: string;
  groupId: string;
  /** The group and its first ten lines as the service gave them, once it has. */
  data: ClashGroupData | undefined;
  /** The lines of this group that the page has loaded, newest first. */
  loaded: QueueLine[];
  open: boolean;
  /** Held open by a press or the keys: it has its own height in the list. */
  pinned?: boolean;
  dim: boolean;
  leaving: boolean;
  gone: ReadonlySet<string>;
  onPoint: (id: string | null) => void;
  onPin: (id: string) => void;
  onGone: (id: string, notice?: string) => void;
  /** The group was decided: the lines it closed leave, `kept` are the lines taken out (still open, as their own), and `others` are further open lines the service left (the person's own facts). */
  onGroupDecided: (groupId: string, kept: QueueLine[], others: number) => void;
  /** Someone else decided the group first: read what is still open, and say so. */
  onGroupConflict: (groupId: string) => void;
}) {
  const queries = useQueryClient();
  const router = useRouter();
  const key = groupId;
  const holdKey = `group:${groupId}`;
  const [timer] = useState<{ id?: ReturnType<typeof setTimeout> }>({});
  // The pointer-rest timer must not outlive the row: it would call onPoint on a screen that is gone.
  // (The 10 second hold is not this timer: it lives in hold.ts and, by brief A2, outlives the row.)
  useEffect(() => () => clearTimeout(timer.id), [timer]);
  useEffect(() => {
    if (leaving) clearTimeout(timer.id);
  }, [leaving, timer]);
  // The lines taken out of the decision are kept in this tab, so a sign-in or a reload gives them back.
  const [start] = useState(() => readDraft(holdKey));
  const [apart, setApart] = useState<QueueLine[]>(() =>
    (start?.except ?? []).flatMap((l) => {
      const parsed = queueLine.safeParse(l);
      return parsed.success ? [parsed.data] : [];
    }),
  );
  const unsent = useGroupLeft(holdKey, slug, groupId, start);
  const [message, setMessage] = useState<string | null>(null);
  const [all, setAll] = useState<{ items: QueueLine[]; next: string | null } | null>(null);
  const [paging, setPaging] = useState(false);

  const first = loaded[0];
  const group = data?.group;
  const fromServer = data?.items ?? [];
  const decided = group?.state === "decided";
  const base = (all?.items ?? (fromServer.length > 0 ? fromServer : loaded)).filter(
    (l) => l.state === "open" && !gone.has(l.id),
  );
  // The lines taken out stay in view while they are being decided, wherever the list reads from.
  const shown = [
    ...base,
    ...apart.filter((l) => !base.some((b) => b.id === l.id) && !gone.has(l.id)),
  ];
  const apartIds = new Set(apart.map((l) => l.id));
  const openCount = group?.open ?? loaded.length;
  const names = group ? `${group.records[0].title} ve ${group.records[1].title}` : null;

  // The group's decision is held 10 seconds (hold.ts) and then sent; the page's callbacks run when it is.
  const hold = useDecisionOutcome(holdKey, {
    done: (notice, result) => {
      if (notice !== undefined) {
        onGroupConflict(groupId);
        return;
      }
      const r = result as { kept: QueueLine[]; open: number } | undefined;
      if (r) onGroupDecided(groupId, r.kept, Math.max(0, r.open - r.kept.length));
    },
    back: () => onPin(key),
  });
  const holding = hold !== null && hold.phase !== "failed";
  const failedMessage =
    hold?.phase === "failed" && hold.code !== "already_decided" ? refusal(hold.code) : null;
  const locked = holding;
  // A line taken out whose own decision is still held keeps its Geri al: the group is not decided over it.
  const apartBusy = useAnyHolding(apart.map((l) => `item:${l.id}`));

  const { pairs, pending: ordering } = useOrientedPairs(
    slug,
    base.filter((l) => l.points_at?.type === "claim").slice(0, 12),
  );
  const sides = useExampleFiles(
    slug,
    data,
    pairs.map((p) => p.newId),
    ordering,
  );
  // A group is never decided blind: its buttons wait until the examples' facts are read (or failed).
  const blind = !decided && pairs.length > 0 && sides.pending;
  const named = sides.files;
  const labelOf = (decision: (typeof GROUP_DECISIONS)[number]): string => {
    const word = DECISION_WORD[decision] ?? decision;
    if (named && decision === "keep_old") return `${word}: ${cutTitle(named.old)}`;
    if (named && decision === "take_new") return `${word}: ${cutTitle(named.new)}`;
    return word;
  };
  const fullOf = (decision: (typeof GROUP_DECISIONS)[number]): string => {
    const word = DECISION_WORD[decision] ?? decision;
    if (named && decision === "keep_old") return `${word}: ${named.old}`;
    if (named && decision === "take_new") return `${word}: ${named.new}`;
    return word;
  };
  const decideNow = (decision: (typeof GROUP_DECISIONS)[number]) => {
    const taken = apart;
    const except = taken.map((l) => l.id);
    const body: GroupBody = { decision, ...(except.length > 0 ? { except } : {}) };
    setMessage(null);
    startHold(
      holdKey,
      async (keepalive) => {
        let reply: Awaited<ReturnType<typeof api.decideGroup>>;
        try {
          reply = await api.decideGroup(slug, groupId, body, { keepalive });
        } catch (error) {
          const code = failureCode(error);
          if (code === "not_signed_in") queries.setQueryData(doorQuery.queryKey, false);
          if (code === "already_decided") {
            refreshAfterDecision(queries, slug);
            clearDraft(holdKey);
          }
          throw error;
        }
        queries.setQueryData(clashGroupQuery(slug, groupId).queryKey, (old) =>
          old ? { ...old, group: reply.group } : old,
        );
        refreshAfterDecision(queries, slug);
        clearDraft(holdKey);
        // The lines taken out when the button was pressed are the ones the service left open.
        return { kept: taken, open: reply.group.open };
      },
      {
        words: `${fullOf(decision)} · ${W.onlyN(Math.max(0, openCount - taken.length))}`,
        button: decision,
        draft: { decision, except: taken },
        where: whereOf(router, groupId),
      },
    );
  };
  // Geri al gives the focus back to the button that was pressed.
  useEffect(() => {
    if (open && !holding) {
      const back = takeRefocus(holdKey);
      if (back !== null)
        document
          .querySelector<HTMLElement>(`[data-group="${groupId}"] [data-decision="${back}"]`)
          ?.focus();
    }
  }, [open, holding, holdKey, groupId]);

  const takeOut = (line: QueueLine) => {
    if (apart.length >= CLASH_EXCEPT_MAX) {
      setMessage(W.groupTooMany);
      return;
    }
    setMessage(null);
    const next = [...apart, line];
    setApart(next);
    writeDraft(holdKey, { except: next });
  };
  const putBack = (line: QueueLine) => {
    setMessage(null);
    // The line's own decision, if it is still held, is taken back with it: it is decided with the group now.
    cancelHold(`item:${line.id}`);
    const next = apart.filter((l) => l.id !== line.id);
    setApart(next);
    writeDraft(holdKey, { except: next });
  };

  const more = async () => {
    setPaging(true);
    try {
      const reply = await api.clashItems(slug, groupId, all?.next ?? undefined);
      setAll({
        items: [...(all?.items ?? []), ...reply.items],
        next: reply.next,
      });
    } catch (error) {
      setMessage(refusal(failureCode(error)));
    } finally {
      setPaging(false);
    }
  };

  const panelId = `group-${groupId}`;
  const rest = Math.max(0, openCount - apart.length);
  return (
    <li
      data-group={groupId}
      data-open={open ? "" : undefined}
      className={`relative border-t border-grey-2 transition-transform ${leaving ? "-translate-x-6 text-grey-5" : ""} ${open && !pinned ? "z-10" : ""}`}
      onPointerEnter={(e) => {
        if (e.pointerType === "touch") return;
        clearTimeout(timer.id);
        timer.id = setTimeout(() => onPoint(key), REST_MS);
      }}
      onPointerLeave={() => {
        clearTimeout(timer.id);
        onPoint(null);
      }}
      onFocus={() => onPin(key)}
    >
      <button
        type="button"
        aria-label={`${FILTER_WORD.clash}: ${names ?? "…"} · ${decided ? `${W.groupDecided} · ` : ""}${W.onlyN(openCount)}`}
        aria-expanded={open && !holding}
        aria-controls={open && !holding ? panelId : undefined}
        onClick={() => onPin(key)}
        className={`grid h-12 w-full cursor-pointer grid-cols-[11px_minmax(0,1fr)_auto] items-center gap-x-4 px-pad text-left -outline-offset-2 outline-paper focus-visible:outline-2 desk:grid-cols-[11px_minmax(0,1fr)_minmax(0,200px)_56px] ${open ? "bg-grey-1" : ""} ${dim ? "text-grey-5" : ""}`}
      >
        {holding ? <i aria-hidden="true" className="block size-square flex-none" /> : <NeedsMark />}
        <span className="flex min-w-0 items-baseline gap-3">
          <span className="truncate font-medium">{names ?? "…"}</span>
          <span className="lbl flex-none text-grey-5">{FILTER_WORD.clash}</span>
          <span className="num flex-none whitespace-nowrap text-grey-5">
            {decided && `${W.groupDecided} · `}
            {openCount.toLocaleString("tr-TR")} iş
          </span>
        </span>
        <span className="truncate text-grey-5 max-desk:hidden">{first?.brain?.name}</span>
        <span className="num text-right text-grey-5">{first ? age(first.created_at) : ""}</span>
      </button>
      {holding && <HoldStrip holdKey={holdKey} hold={hold} />}
      {/* A held group's panel is shut by its class, not taken away: the lines taken out stay as they were. */}
      {open && (
        <div
          id={panelId}
          className={`${holding ? "hidden " : ""}grid gap-3 bg-grey-1 p-pad ${pinned ? "" : "absolute inset-x-0 top-full z-10 max-h-[calc(100vh-16rem)] overflow-y-auto border border-grey-3"}`}
        >
          {decided ? (
            <p className="leading-normal text-grey-6">{W.groupDecidedNote(openCount)}</p>
          ) : (
            <>
              {unsent && failedMessage === null && message === null && (
                <p role="status" className="leading-normal text-grey-6">
                  {W.unsent}
                </p>
              )}
              {pairs.length > 0 && (
                <div className="grid gap-3">
                  {pairs.map((p) => (
                    <PairView key={p.newId} slug={slug} pair={p} data={data} />
                  ))}
                  {named && (
                    <p className="num text-grey-5">
                      {W.fileNew}: {named.new} ·{" "}
                      <FileDate slug={slug} id={sides.newFile?.id ?? ""} />
                      <br />
                      {W.fileOld}: {named.old} ·{" "}
                      <FileDate slug={slug} id={sides.oldFile?.id ?? ""} />
                    </p>
                  )}
                  {sides.mixed && <p className="leading-normal text-grey-6">{W.mixedNew}</p>}
                </div>
              )}
              <p className="leading-normal text-grey-6">
                {rest.toLocaleString("tr-TR")} işe uygulanır
                {apart.length > 0 &&
                  `, ${apart.length.toLocaleString("tr-TR")} işe ayrı karar verilecek`}
                .
              </p>
              <fieldset aria-label="Grup kararı" className="flex min-w-0 flex-wrap gap-2">
                {GROUP_DECISIONS.map((decision) => (
                  <button
                    key={decision}
                    type="button"
                    data-decision={decision}
                    title={fullOf(decision) !== labelOf(decision) ? fullOf(decision) : undefined}
                    disabled={locked || apartBusy || rest === 0 || blind}
                    className={`${button()} disabled:cursor-default disabled:text-grey-5`}
                    onClick={() => decideNow(decision)}
                  >
                    {labelOf(decision)}
                  </button>
                ))}
              </fieldset>
            </>
          )}
          {(failedMessage ?? message) !== null && (
            <p role="alert" className="leading-normal text-grey-6">
              {failedMessage ?? message}
            </p>
          )}
          <ul className="grid">
            {shown.map((line) => (
              <GroupLine
                key={line.id}
                line={line}
                slug={slug}
                isApart={decided || apartIds.has(line.id)}
                locked={locked}
                onSeparate={() => takeOut(line)}
                onBack={() => putBack(line)}
                onGone={(id, notice) => {
                  setApart((now) => now.filter((l) => l.id !== id));
                  onGone(id, notice);
                }}
              />
            ))}
          </ul>
          {(all === null ? openCount > shown.length : all.next !== null) && (
            <div>
              <button
                type="button"
                disabled={paging}
                className={button()}
                onClick={() => void more()}
              >
                {all === null ? W.showAll : W.more}
              </button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
