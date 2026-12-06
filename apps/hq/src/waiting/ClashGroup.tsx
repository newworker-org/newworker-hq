// A clash group on the list: every clash item of one pair of files, folded into one line. It is
// decided once (Eskisi kalsın, Yenisi geçsin, İkisi de doğru). Any line can be taken out of that
// decision with "Ayrı karar ver" and is then decided on its own, with its own form.

import { CLASH_EXCEPT_MAX, type clashDecideBody } from "@hq/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { api, failureCode } from "../api/client.js";
import { claimQuery, clashGroupQuery } from "../api/queries.js";
import { button } from "../ui/bits.js";
import { ItemBody, NeedsMark, REST_MS } from "./Item.js";
import { refreshAfterDecision } from "./refresh.js";
import type { ClashGroupData, QueueLine } from "./types.js";
import { age, DECISION_WORD, FILTER_WORD, refusal, W } from "./words.js";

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
  const [peek, setPeek] = useState(false);
  const [showFact, setShowFact] = useState(false);
  const claimId = line.points_at?.type === "claim" ? line.points_at.id : "";
  const read = useQuery({ ...claimQuery(slug, claimId), enabled: peek && claimId !== "" });
  const tells = read.data?.claim.short || read.data?.claim.body.split("\n")[0] || line.title;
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
          <button type="button" disabled={locked} className={button()} onClick={onBack}>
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
          <span className="lbl text-grey-5">{W.groupOnItsOwn}</span>
          {!showFact && claimId !== "" && (
            <div>
              <button type="button" className={button()} onClick={() => setShowFact(true)}>
                {W.showFact}
              </button>
            </div>
          )}
          <ItemBody line={line} withFact={showFact} onGone={onGone} />
        </div>
      )}
    </li>
  );
}

export function ClashGroup({
  slug,
  groupId,
  data,
  loaded,
  open,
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
  const key = groupId;
  const [timer] = useState<{ id?: ReturnType<typeof setTimeout> }>({});
  useEffect(() => {
    if (leaving) clearTimeout(timer.id);
  }, [leaving, timer]);
  const [apart, setApart] = useState<QueueLine[]>([]);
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

  // One decision, one call: the buttons stay locked from the press until the group has left.
  const sent = useRef(false);
  const decide = useMutation({
    mutationFn: (v: { decision: (typeof GROUP_DECISIONS)[number]; except: string[] }) => {
      const body: GroupBody = { decision: v.decision };
      if (v.except.length > 0) body.except = v.except;
      return api.decideGroup(slug, groupId, body);
    },
    onSuccess: (reply, v) => {
      queries.setQueryData(clashGroupQuery(slug, groupId).queryKey, (old) =>
        old ? { ...old, group: reply.group } : old,
      );
      refreshAfterDecision(queries, slug);
      // The lines taken out when the button was pressed are the ones the service left open.
      const kept = apart.filter((l) => v.except.includes(l.id));
      onGroupDecided(groupId, kept, Math.max(0, reply.group.open - kept.length));
    },
    onError: (error) => {
      const code = failureCode(error);
      if (code === "already_decided") {
        refreshAfterDecision(queries, slug);
        onGroupConflict(groupId);
        return;
      }
      sent.current = false;
      setMessage(refusal(code));
    },
  });
  const locked = decide.isPending || decide.isSuccess;

  const takeOut = (line: QueueLine) => {
    if (apart.length >= CLASH_EXCEPT_MAX) {
      setMessage(W.groupTooMany);
      return;
    }
    setMessage(null);
    setApart([...apart, line]);
  };
  const putBack = (line: QueueLine) => {
    setMessage(null);
    setApart(apart.filter((l) => l.id !== line.id));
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
      className={`relative border-t border-grey-2 transition-transform ${leaving ? "-translate-x-6 text-grey-5" : ""} ${open ? "z-10" : ""}`}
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
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => onPin(key)}
        className={`grid h-9 w-full cursor-pointer grid-cols-[11px_minmax(0,1fr)_auto] items-center gap-x-3 px-pad text-left -outline-offset-2 outline-paper focus-visible:outline-2 desk:grid-cols-[11px_120px_minmax(0,1fr)_minmax(0,200px)_56px] ${open ? "bg-grey-1" : ""} ${dim ? "text-grey-5" : ""}`}
      >
        <NeedsMark />
        <span className="lbl text-grey-5 max-desk:hidden">{FILTER_WORD.clash}</span>
        <span className="flex min-w-0 items-baseline">
          <span className="truncate font-medium">
            {FILTER_WORD.clash}: {names ?? "…"}
          </span>
          <span className="num ml-3 flex-none whitespace-nowrap text-grey-5">
            {decided && `${W.groupDecided} · `}
            {openCount.toLocaleString("tr-TR")} iş
          </span>
        </span>
        <span className="truncate text-grey-5 max-desk:hidden">{first?.brain?.name}</span>
        <span className="num text-right text-grey-5">{first ? age(first.created_at) : ""}</span>
      </button>
      {open && (
        <div
          id={panelId}
          className="absolute inset-x-0 top-full z-10 grid max-h-[calc(100vh-16rem)] gap-3 overflow-y-auto border border-grey-3 bg-grey-1 p-pad"
        >
          {decided ? (
            <p className="leading-normal text-grey-6">{W.groupDecidedNote(openCount)}</p>
          ) : (
            <>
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
                    disabled={locked || rest === 0}
                    className={`${button()} disabled:cursor-default disabled:text-grey-5`}
                    onClick={() => {
                      if (sent.current) return;
                      sent.current = true;
                      setMessage(null);
                      decide.mutate({ decision, except: apart.map((l) => l.id) });
                    }}
                  >
                    {DECISION_WORD[decision]}
                  </button>
                ))}
              </fieldset>
            </>
          )}
          {message !== null && (
            <p role="alert" className="leading-normal text-grey-6">
              {message}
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
