// A clash group on the list: every clash item of one pair of files, folded into one line. It is
// decided once (Eskisi kalsın, Yenisi geçsin, İkisi de doğru). Any line can be taken out of that
// decision with "Ayrı karar ver" and is then decided on its own, with its own form.

import { CLASH_EXCEPT_MAX, type clashDecideBody } from "@hq/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { z } from "zod";
import { api, failureCode } from "../api/client.js";
import { clashGroupQuery } from "../api/queries.js";
import { button } from "../ui/bits.js";
import { ItemBody, NeedsMark, REST_MS } from "./Item.js";
import { refreshAfterDecision } from "./refresh.js";
import type { ClashGroupData, QueueLine } from "./types.js";
import { age, DECISION_WORD, FILTER_WORD, refusal, W } from "./words.js";

const GROUP_DECISIONS = ["keep_old", "take_new", "both_true"] as const;

type GroupBody = z.input<typeof clashDecideBody>;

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
  /** The group was decided: the lines it closed leave, and `kept` are the lines still open, as their own. */
  onGroupDecided: (groupId: string, kept: QueueLine[], notice?: string) => void;
}) {
  const queries = useQueryClient();
  const key = groupId;
  const [timer] = useState<{ id?: ReturnType<typeof setTimeout> }>({});
  const [apart, setApart] = useState<QueueLine[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [all, setAll] = useState<{ items: QueueLine[]; next: string | null } | null>(null);
  const [paging, setPaging] = useState(false);

  const first = loaded[0];
  const group = data?.group;
  const fromServer = data?.items ?? [];
  const shown = (all?.items ?? (fromServer.length > 0 ? fromServer : loaded)).filter(
    (l) => l.state === "open" && !gone.has(l.id),
  );
  const apartIds = new Set(apart.map((l) => l.id));
  const openCount = group?.open ?? loaded.length;
  const names = group ? `${group.records[0].title} ve ${group.records[1].title}` : null;

  const decide = useMutation({
    mutationFn: (decision: (typeof GROUP_DECISIONS)[number]) => {
      const body: GroupBody = { decision };
      if (apart.length > 0) body.except = apart.map((l) => l.id);
      return api.decideGroup(slug, groupId, body);
    },
    onSuccess: (reply) => {
      queries.setQueryData(clashGroupQuery(slug, groupId).queryKey, (old) =>
        old ? { ...old, group: reply.group } : old,
      );
      refreshAfterDecision(queries, slug);
      onGroupDecided(groupId, apart);
    },
    onError: (error) => {
      const code = failureCode(error);
      if (code === "already_decided") {
        refreshAfterDecision(queries, slug);
        onGroupDecided(groupId, [], refusal(code));
        return;
      }
      setMessage(refusal(code));
    },
  });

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
        <span className="truncate font-medium">
          {FILTER_WORD.clash}: {names ?? "…"}
          <span className="num ml-3 font-normal text-grey-5">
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
                disabled={decide.isPending || rest === 0}
                className={`${button()} disabled:cursor-default disabled:text-grey-5`}
                onClick={() => {
                  setMessage(null);
                  decide.mutate(decision);
                }}
              >
                {DECISION_WORD[decision]}
              </button>
            ))}
          </fieldset>
          {message !== null && (
            <p role="alert" className="leading-normal text-grey-6">
              {message}
            </p>
          )}
          <ul className="grid">
            {shown.map((line) => (
              <li key={line.id} className="border-t border-grey-2 py-2">
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate">{line.title}</span>
                  {apartIds.has(line.id) ? (
                    <button type="button" className={button()} onClick={() => putBack(line)}>
                      {W.back}
                    </button>
                  ) : (
                    <button type="button" className={button()} onClick={() => takeOut(line)}>
                      {W.separate}
                    </button>
                  )}
                </div>
                {apartIds.has(line.id) && (
                  <div className="mt-3 grid gap-2">
                    <span className="lbl text-grey-5">{W.groupOnItsOwn}</span>
                    <ItemBody
                      line={line}
                      onGone={(id, notice) => {
                        setApart((now) => now.filter((l) => l.id !== id));
                        onGone(id, notice);
                      }}
                    />
                  </div>
                )}
              </li>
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
