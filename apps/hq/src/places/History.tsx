// Geçmiş (plan 4, task G.2): one log of everything that happened, at the HQ (every Brain, with a Brain column) and
// inside each Brain. The head: the chips that narrow it, search, the count "1 - 50 / 1.284", the view in the address
// (frame-spec 3.7). A press opens a line in place and Esc folds it; a job is one line that folds its steps. J and K
// move, / goes to the search. "Dışa aktar" gives the filtered view as a CSV. Cost only for the roles that see money.

import { HISTORY_KINDS, type HistoryEntry, type HistoryKind } from "@hq/contracts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { api, type HistoryView, historySearch } from "../api/client.js";
import { meQuery, useAsked } from "../api/queries.js";
import { useView } from "../frame/View.js";
import { costWord, hhmm } from "../shell/stepLine.js";
import { Page } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Chip } from "../ui/parts/Chip.js";
import { Field } from "../ui/parts/Field.js";
import { Menu } from "../ui/parts/Menu.js";
import { ListEmpty, listKeys, Row, RowsLoading } from "../ui/parts/Row.js";
import { Failed, failureLine } from "../ui/states.js";
import { workerWord } from "../ui/words.js";
import { LineDetail, whoWord } from "./HistoryDetail.js";
import { dayHead, dayWord, historySentence, KIND_WORDS } from "./historyWords.js";

/** The roles that see money (events.md, "Money", rule 7). */
const MONEY_ROLES: readonly string[] = ["founder", "engineer"];
/** Page 1 of a view asks again this often, so new lines come in while it is open. */
export const HISTORY_EVERY_MS = 5_000;
/** The HQ's list reads every Brain, so it asks again less often. */
export const HISTORY_HQ_EVERY_MS = 30_000;

/** The view in the address: ?ne=step,setting&kim=<id or agent>&bas=<day>&son=<day>&ara=<words>&sayfa=<n>. */
export type HistorySearch = {
  ne?: string;
  kim?: string;
  bas?: string;
  son?: string;
  ara?: string;
  sayfa?: number;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Reads the view from the address; anything it does not know is dropped. */
export function historySearchOf(search: Record<string, unknown>): HistorySearch {
  const text = (v: unknown, max: number) =>
    typeof v === "string" && v.trim() !== "" && v.length <= max ? v.trim() : undefined;
  const kinds =
    typeof search.ne === "string"
      ? search.ne
          .split(",")
          .filter((k): k is HistoryKind => (HISTORY_KINDS as readonly string[]).includes(k))
      : [];
  const page = Number(search.sayfa);
  const out: HistorySearch = {};
  if (kinds.length > 0) out.ne = [...new Set(kinds)].join(",");
  const kim = text(search.kim, 60);
  if (kim) out.kim = kim;
  if (typeof search.bas === "string" && DAY.test(search.bas)) out.bas = search.bas;
  if (typeof search.son === "string" && DAY.test(search.son)) out.son = search.son;
  const ara = text(search.ara, 100);
  if (ara) out.ara = ara;
  if (Number.isInteger(page) && page > 1 && page <= 1000) out.sayfa = page;
  return out;
}

const viewOf = (s: HistorySearch): HistoryView => ({
  ...(s.ne ? { kinds: s.ne.split(",") } : {}),
  ...(s.kim ? { who: s.kim } : {}),
  ...(s.bas ? { from: s.bas } : {}),
  ...(s.son ? { to: s.son } : {}),
  ...(s.ara ? { q: s.ara } : {}),
  page: s.sayfa ?? 1,
});

/** The entries, newest first, in runs of one day, each under its head. */
export function byDay(entries: readonly HistoryEntry[], now: Date) {
  const days: { day: string; entries: HistoryEntry[] }[] = [];
  for (const e of entries) {
    const day = dayHead(e.at, now);
    const last = days.at(-1);
    if (last?.day === day) last.entries.push(e);
    else days.push({ day, entries: [e] });
  }
  return days;
}

/**
 * A list page is full width with fixed columns; the sentence takes the rest (design/README 11.2). The rest is the
 * page less its sides (48), the rail (48), the time (56), Kim (160), the Brain (176, HQ only), the cost (72) and gaps.
 */
const SENTENCE_HQ = "w-[calc(100vw-760px)]";
const SENTENCE_BRAIN = "w-[calc(100vw-560px)]";

/** What unfolds under a job: its steps, oldest first, in the row's own columns. */
function JobSteps({
  slug,
  job,
  money,
  hq,
}: {
  slug: string | null;
  job: string;
  money: boolean;
  hq: boolean;
}) {
  const asked = useAsked({
    queryKey: ["history-steps", slug, job],
    queryFn: () => api.historySteps(slug, job),
  });
  if (asked.data === undefined) {
    return asked.code === null ? (
      <RowsLoading n={2} />
    ) : (
      <Failed what={failureLine(asked)} onRetry={asked.again} retrying={asked.asking} />
    );
  }
  return (
    <ol className="grid">
      {asked.data.steps.map((s) => (
        <li key={s.id} className="-ml-3 flex h-8 items-center gap-6 text-grey-6">
          <span className="num inline-block w-14 flex-none text-grey-5">{hhmm(s.at)}</span>
          <span
            className={`inline-block flex-none truncate ${hq ? SENTENCE_HQ : SENTENCE_BRAIN} ${s.result === "failed" ? "text-paper" : ""}`}
          >
            {historySentence(s)}
          </span>
          <span className="inline-block w-40 flex-none truncate text-grey-5">{whoWord(s)}</span>
          {money && <span className="num ml-auto text-grey-5">{costWord(s.cost_usd ?? 0)}</span>}
        </li>
      ))}
    </ol>
  );
}

/** "gg.aa.yyyy" to "yyyy-mm-dd", or null when it is not a real day. */
export function dayOfWords(words: string): string | null {
  const m = words.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(Date.UTC(y, mo - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d)
    return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** A day typed as gün.ay.yıl, whatever the browser's language. Enter sets it; a wrong day says so on leaving. */
function DayField({
  label,
  value,
  onDay,
}: {
  label: string;
  value: string | undefined;
  onDay: (day: string | undefined) => void;
}) {
  const shown = value ? value.split("-").reverse().join(".") : "";
  const [words, setWords] = useState(shown);
  useEffect(() => setWords(shown), [shown]);
  const take = (typed: string) => {
    if (typed.trim() === "") return value !== undefined && onDay(undefined);
    const day = dayOfWords(typed);
    if (day !== null && day !== value) onDay(day);
  };
  return (
    <Field
      label={label}
      hideLabel
      example={`${label} gg.aa.yyyy`}
      value={words}
      onChange={setWords}
      onSend={take}
      check={(typed) =>
        typed.trim() === "" || dayOfWords(typed) !== null ? null : "Günü gg.aa.yyyy yazın."
      }
      className="w-[168px]"
    />
  );
}

function Line({
  e,
  slug,
  hq,
  money,
  role,
  undone,
}: {
  e: HistoryEntry;
  slug: string | null;
  hq: boolean;
  money: boolean;
  role: string | undefined;
  undone: ReadonlySet<string>;
}) {
  const cells = [
    <span key="t" className="num inline-block w-14 text-grey-5">
      {hhmm(e.at)}
    </span>,
    <span
      key="s"
      className={`inline-block ${hq ? SENTENCE_HQ : SENTENCE_BRAIN} ${e.result === "failed" ? "text-paper" : ""}`}
    >
      {historySentence(e)}
    </span>,
    <span key="w" className="inline-block w-40 text-grey-5">
      {whoWord(e)}
    </span>,
    ...(hq
      ? [
          <span key="b" className="inline-block w-44 text-grey-6">
            {e.brain?.name ?? "HQ"}
          </span>,
        ]
      : []),
    <span key="c">{money ? costWord(e.cost_usd ?? 0) : ""}</span>,
  ];
  const where = e.brain?.slug ?? slug;
  return (
    <li data-history-line="" data-kind={e.kind}>
      <Row
        cells={cells}
        detail={
          e.job ? (
            <JobSteps
              slug={hq ? (e.brain?.slug ?? null) : where}
              job={e.id}
              money={money}
              hq={hq}
            />
          ) : (
            <LineDetail e={e} slug={slug} role={role} undone={undone} />
          )
        }
      />
    </li>
  );
}

export function History({ slug }: { slug: string | null }) {
  const hq = slug === null;
  const search = historySearchOf(useSearch({ strict: false }) as Record<string, unknown>);
  const navigate = useNavigate();
  const view = viewOf(search);
  const role = useQuery(meQuery).data?.person.role;
  const money = role !== undefined && MONEY_ROLES.includes(role);
  const [seenAs] = useView(slug);
  const theirs = role === "customer" || seenAs === "their";
  const page = view.page ?? 1;
  const asked = useAsked({
    queryKey: ["history", slug, historySearch(view)],
    queryFn: () => api.history(slug, view),
    placeholderData: keepPreviousData,
    refetchInterval: page === 1 ? (hq ? HISTORY_HQ_EVERY_MS : HISTORY_EVERY_MS) : false,
  });
  const set = (next: Partial<HistorySearch>) =>
    navigate({
      to: ".",
      search: (old: Record<string, unknown>) => {
        const merged: Record<string, unknown> = { ...old, ...next };
        if (!("sayfa" in next)) delete merged.sayfa;
        for (const k of Object.keys(merged)) if (merged[k] === undefined) delete merged[k];
        return merged;
      },
      replace: true,
    } as never);
  const [words, setWords] = useState(search.ara ?? "");
  useEffect(() => setWords(search.ara ?? ""), [search.ara]);
  const kinds = search.ne ? search.ne.split(",") : [];
  const reply = asked.data;
  const people = reply?.people ?? [];
  const who =
    search.kim === undefined
      ? null
      : (people.find((p) => p.id === search.kim)?.name ?? workerWord(search.kim));
  const total = reply?.total ?? 0;
  const from = total === 0 ? 0 : (page - 1) * 50 + 1;
  const to = Math.min(total, page * 50);
  const exportHref = `/api${hq ? "/history" : `/brains/${slug}/history`}?${historySearch(view, true)}`;

  const head = (
    <div data-part="listhead" className="flex min-h-12 flex-wrap items-center gap-3">
      <Menu
        small
        label="Tür"
        items={HISTORY_KINDS.map((k) => ({
          label: KIND_WORDS[k],
          on: kinds.includes(k),
          onPick: () =>
            set({
              ne:
                (kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k]).join(",") ||
                undefined,
            }),
        }))}
      />
      <Menu
        small
        label="Kim"
        items={[
          ...people.map((p) => ({
            label: p.name,
            current: search.kim === p.id,
            onPick: () => set({ kim: p.id }),
          })),
          ...(reply?.workers ?? []).map((w, i) => ({
            label: workerWord(w),
            current: search.kim === w,
            divider: i === 0 && people.length > 0,
            onPick: () => set({ kim: w }),
          })),
        ]}
      />
      <DayField label="Başlangıç" value={search.bas} onDay={(day) => set({ bas: day })} />
      <DayField label="Bitiş" value={search.son} onDay={(day) => set({ son: day })} />
      {kinds.map((k) => (
        <Chip
          key={k}
          label={KIND_WORDS[k as HistoryKind]}
          onRemove={() => set({ ne: kinds.filter((x) => x !== k).join(",") || undefined })}
        />
      ))}
      {who !== null && <Chip label={who} onRemove={() => set({ kim: undefined })} />}
      {search.bas && (
        <Chip
          label={`${dayWord(search.bas)} ve sonrası`}
          onRemove={() => set({ bas: undefined })}
        />
      )}
      {search.son && (
        <Chip label={`${dayWord(search.son)} ve öncesi`} onRemove={() => set({ son: undefined })} />
      )}
      {Object.keys(search).some((k) => k !== "sayfa") && (
        <Button
          size="S"
          label="Temizle"
          onPress={() =>
            set({ ne: undefined, kim: undefined, bas: undefined, son: undefined, ara: undefined })
          }
        />
      )}
      <Field
        label="Geçmişte ara"
        hideLabel
        icon="search"
        example="Ara"
        value={words}
        onChange={setWords}
        onSend={(v) => set({ ara: v.trim() || undefined })}
        className="w-[240px]"
      />
      <span className="num ml-auto text-grey-5" data-count="">
        {reply === undefined || total === 0
          ? ""
          : `${from.toLocaleString("tr")} - ${to.toLocaleString("tr")} / ${total.toLocaleString("tr")}`}
      </span>
      {total > 0 && (
        <>
          <Button
            kind="icon"
            size="S"
            icon="back"
            label="Önceki sayfa"
            onPress={() => page > 1 && set({ sayfa: page - 1 > 1 ? page - 1 : undefined })}
          />
          <Button
            kind="icon"
            size="S"
            icon="go"
            label="Sonraki sayfa"
            onPress={() => to < total && set({ sayfa: page + 1 })}
          />
          {/* No CSV for a customer (routes/history.ts), nor while we look as one: the control is not drawn. */}
          {!theirs && <Button size="S" label="Dışa aktar" href={exportHref} />}
        </>
      )}
    </div>
  );

  let body: React.ReactNode;
  if (reply === undefined) {
    body =
      asked.code === null ? (
        <RowsLoading n={8} />
      ) : asked.code === "not_signed_in" ? null : (
        <Failed what={failureLine(asked)} onRetry={asked.again} retrying={asked.asking} />
      );
  } else if (reply.entries.length === 0) {
    const filtered = Object.keys(search).length > 0;
    body = filtered ? (
      <ListEmpty
        line="Bu süzgeçlere uyan satır yok."
        action={
          <Button
            size="S"
            label="Süzgeçleri kaldır"
            onPress={() =>
              set({ ne: undefined, kim: undefined, bas: undefined, son: undefined, ara: undefined })
            }
          />
        }
      />
    ) : (
      <ListEmpty line="Henüz bir şey olmadı. Bir iş ya da bir karar olunca satırı burada görünür." />
    );
  } else {
    const now = new Date();
    // An "undo" line names the act it took back by the same source id: those acts show no Geri al. So does a
    // subgroup merge's undo (S6.1), a "setting" line kept from a customer's Geçmiş.
    const undone = new Set(
      reply.entries.flatMap((x) =>
        (x.kind === "undo" || (x.kind === "setting" && x.act === "subgroup_unmerge")) &&
        x.source_id !== null
          ? [x.source_id]
          : [],
      ),
    );
    body = (
      // biome-ignore lint/a11y/noStaticElementInteractions: J and K move between the rows' own buttons.
      <div onKeyDown={listKeys} className="grid gap-6">
        {asked.code !== null && asked.code !== "not_signed_in" && (
          <p role="status" className="text-grey-6">
            {failureLine(asked)}
          </p>
        )}
        {byDay(reply.entries, now).map(({ day, entries }) => (
          <section key={day} aria-label={day} className="grid gap-2">
            <h2 className="font-medium text-grey-5">{day}</h2>
            <ol className="border-t border-grey-2">
              {entries.map((e) => (
                <Line
                  key={e.id}
                  e={e}
                  slug={slug}
                  hq={hq}
                  money={money}
                  role={role}
                  undone={undone}
                />
              ))}
            </ol>
          </section>
        ))}
      </div>
    );
  }

  return (
    <Page title="Geçmiş" full>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: / goes to the search from anywhere in the list. */}
      <div
        className="grid gap-4"
        onKeyDown={(event) => {
          if (event.key === "/" && !(event.target instanceof HTMLInputElement)) {
            event.currentTarget.querySelector<HTMLInputElement>("input[type=search]")?.focus();
            event.preventDefault();
          }
        }}
      >
        {head}
        {body}
      </div>
    </Page>
  );
}
