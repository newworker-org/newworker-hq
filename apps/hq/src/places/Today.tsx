// Bugün at the HQ (/today): what waits for the person, across every Brain, as cards, oldest first. At
// most four of each reason (çelişki, onay, soru, sınır), then "N daha", which opens the whole list (Bekleyen) on the same address with ?hepsi=1.
// A card is decided in place with the one fixed form, held with "Geri al" first (waiting/hold.ts). A
// clash opens in the middle (sheets/ClashWindow.tsx), where it is decided; a clash group opens in the
// whole list, where it is decided once. A press on a card's sentence opens what the item points at.

import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client.js";
import { clashGroupQuery, jobsQuery } from "../api/queries.js";
import { ClashWindow } from "../sheets/ClashWindow.js";
import { SourceWindow } from "../sheets/SourceSheet.js";
import { type PanelKind, usePanel } from "../shell/panel.js";
import { button, H1, useTitle } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { readDates } from "../ui/read-dates.js";
import { Failed, Loading } from "../ui/states.js";
import { Bekleyen } from "../waiting/Bekleyen.js";
import { useAskedByMe } from "../waiting/DangerCard.js";
import { HoldStrip } from "../waiting/HoldStrip.js";
import { useHeldKeys } from "../waiting/hold.js";
import {
  ItemBody,
  isBlindClash,
  LEAVE_MS,
  NeedsMark,
  QuietMark,
  useDecisionOutcome,
} from "../waiting/Item.js";
import type { ClashGroupData, QueueLine } from "../waiting/types.js";
import { age, heading, KIND_WORD, parts, W } from "../waiting/words.js";
import { dayWord } from "./historyWords.js";
import { SinceYesterday, Suggestions } from "./TodayNews.js";

/** How many cards each reason shows before "N daha". */
export const CARDS = 4;

/**
 * Why a line waits for the person (A2.3): two sources that disagree (çelişki, first, as in the preview), an
 * approval (onay), a step that asks (soru), a cap that stopped work (sınır), a Brain past 80% or 100% of its month
 * (iş hakkı, contract list 7, line 14). Anything else is an approval.
 */
export type Reason = "clash" | "approve" | "question" | "cap" | "allowance" | "danger";
export const REASONS: readonly Reason[] = [
  "clash",
  "approve",
  "question",
  "cap",
  "allowance",
  "danger",
];
export const REASON_TITLE: Record<Reason, string> = {
  clash: "Çelişki",
  approve: "Onay",
  question: "Soru",
  cap: "Sınır",
  allowance: "İş hakkı",
  danger: "Tehlike",
};
export const reasonOf = (line: QueueLine): Reason =>
  line.kind === "clash"
    ? "clash"
    : line.kind === "spend"
      ? "cap"
      : line.kind === "question"
        ? "question"
        : line.kind === "allowance"
          ? "allowance"
          : line.kind === "danger" || line.kind === "danger_day"
            ? "danger"
            : "approve";
/** How long a notice stays before it is cleared. */
const NOTICE_MS = 6000;

const kindWord = (line: QueueLine) => (line.kind === "match" ? "Eşleşme" : KIND_WORD(line.kind));

/** What a press on a line's sentence opens: the panel the waiting list uses for its target. */
function targetOf(line: QueueLine): { kind: PanelKind; slug: string; id: string } | null {
  const slug = line.brain?.slug;
  const at = line.points_at;
  if (!slug || !at) return null;
  if (at.type === "claim") return { kind: "fact", slug, id: at.id };
  if (at.type === "record") return { kind: "source", slug, id: at.id };
  if (at.type === "change_set") return { kind: "change", slug, id: at.id };
  return null;
}

/** The card's top line: the mark, its kind, its Brain and how long it has waited. */
function Head({ line, quiet, other }: { line: QueueLine; quiet: boolean; other?: boolean }) {
  return (
    <p className="flex min-w-0 items-center gap-2">
      {other ? (
        // Waits on someone else (the asker's own danger request): a grey square, so the row lines up.
        <i aria-hidden="true" data-mark="other" className="block size-square flex-none bg-grey-4" />
      ) : quiet ? (
        <i aria-hidden="true" className="block size-square flex-none" />
      ) : isBlindClash(line) ? (
        <QuietMark />
      ) : (
        <NeedsMark />
      )}
      <span className="lbl-plain flex-none">{kindWord(line)}</span>
      <span className="num min-w-0 truncate text-grey-5">{line.brain?.name}</span>
      <span className="num flex-none text-grey-5">· {age(line.created_at)}</span>
    </p>
  );
}

const sentence = "line-clamp-3 leading-normal";
const linkLook = `${sentence} cursor-pointer text-left hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper`;

/** The item's sentence: a link to what it points at, plain text where it points at nothing. */
function Sentence({ line }: { line: QueueLine }) {
  const panel = usePanel();
  const target = targetOf(line);
  const words = parts(line).headline;
  if (target === null) return <p className={sentence}>{words}</p>;
  return (
    <a
      href={`/brains/${target.slug}`}
      className={linkLook}
      onClick={(e) => {
        e.preventDefault();
        panel.open(target.kind, { slug: target.slug, id: target.id });
      }}
    >
      {words}
    </a>
  );
}

/**
 * A clash's two sides on its card (contract list 7, line 4), as the clash window draws them: the new fact first,
 * then the older one, each its words and the file or page it rests on. Left out when the line carries none.
 */
function ClashSides({ sides }: { sides: NonNullable<QueueLine["sides"]> }) {
  return (
    <div data-clash-sides="" className="grid gap-3">
      {sides.map((side, i) => (
        <section
          key={i === 0 ? "new" : "old"}
          aria-label={i === 0 ? W.newName : W.oldName}
          className="grid min-w-0 gap-1"
        >
          <span className="lbl-plain text-grey-5">{i === 0 ? W.newName : W.oldName}</span>
          <p className="line-clamp-2 leading-normal">{readDates(side.body)}</p>
          <p className="num truncate text-grey-5">
            {side.source ?? W.noSource} · {dayWord(side.at)}
          </p>
        </section>
      ))}
    </div>
  );
}

const cardLook = (leaving: boolean) =>
  `flex min-w-0 flex-col gap-3 border border-grey-2 bg-night p-3 transition-transform ${leaving ? "-translate-x-6 text-grey-5" : ""}`;

type Middle = { kind: "clash" } | { kind: "source"; id: string } | null;

/** One waiting line: its sentence and what it takes today. A clash takes only Karşılaştır. The job page shows it too. */
export function LineCard({
  line,
  leaving,
  onGone,
}: {
  line: QueueLine;
  leaving: boolean;
  onGone: (id: string, notice?: string) => void;
}) {
  const panel = usePanel();
  // The asker's own danger request waits for another founder: it is not theirs, so its card is quiet.
  const askedByMe = useAskedByMe(line);
  const key = `item:${line.id}`;
  const hold = useDecisionOutcome(key, { done: (notice) => onGone(line.id, notice) });
  const holding = hold !== null && hold.phase !== "failed";
  const [middle, setMiddle] = useState<Middle>(null);
  const close = useCallback(() => setMiddle(null), []);
  const slug = line.brain?.slug ?? null;
  const clash = line.kind === "clash" && line.points_at?.type === "claim" && slug !== null;
  return (
    <li data-card={line.id} className={cardLook(leaving)}>
      <Head line={line} quiet={holding} other={askedByMe && !holding} />
      <Sentence line={line} />
      {clash && line.sides && !holding && <ClashSides sides={line.sides} />}
      {holding && middle === null ? (
        <HoldStrip holdKey={key} hold={hold} />
      ) : clash ? (
        <div>
          <Button
            kind="main"
            size="S"
            label="Karşılaştır"
            onPress={() => setMiddle({ kind: "clash" })}
          />
        </div>
      ) : null}
      {line.kind === "clash" && !clash && !holding && (
        // No fact to compare is said plainly; the line opens in the whole list, never as blind buttons here.
        <div className="grid justify-items-start gap-2">
          <p className="text-grey-6">Karşılaştırılacak bilgi yok.</p>
          <Link to="/today" search={{ hepsi: 1, is: line.id }} className={button(true)}>
            Listede aç
          </Link>
        </div>
      )}
      {line.kind !== "clash" && (
        // A held card's form is shut by its class, not taken away: what was typed stays.
        <div className={holding ? "hidden" : ""}>
          <ItemBody line={line} withFact={false} />
        </div>
      )}
      {clash && middle?.kind === "clash" && (
        <ClashWindow
          slug={slug}
          line={line}
          topic={null}
          onClose={close}
          onSource={(id) => setMiddle({ kind: "source", id })}
        />
      )}
      {slug !== null && middle?.kind === "source" && (
        <SourceWindow
          slug={slug}
          id={middle.id}
          onClose={close}
          onFact={(to) => {
            setMiddle(null);
            panel.open("fact", { slug, id: to });
          }}
        />
      )}
    </li>
  );
}

/** A clash group: how many clashes it holds. It is decided once, in the whole list. */
function GroupCard({
  line,
  n,
  data,
  leaving,
}: {
  line: QueueLine;
  n: number;
  data: ClashGroupData | undefined;
  leaving: boolean;
}) {
  const gid = line.group_id as string;
  const files = data?.group.records.map((r) => r.title).join(" · ");
  return (
    <li data-card={gid} data-group-card="" className={cardLook(leaving)}>
      <Head line={line} quiet={false} />
      <Link to="/today" search={{ hepsi: 1, is: gid }} className={linkLook}>
        {`${n.toLocaleString("tr-TR")} çelişki`}
      </Link>
      {files && <p className="num truncate text-grey-5">{files}</p>}
      <div>
        <Link to="/today" search={{ hepsi: 1, is: gid }} className={button(true)}>
          Karşılaştır
        </Link>
      </div>
    </li>
  );
}

type Entry =
  | { type: "line"; line: QueueLine }
  | { type: "group"; line: QueueLine; n: number; data: ClashGroupData | undefined };

function Cards() {
  useTitle("Bugün");
  // Keyed with the loaded lists: a decision marks it old but does not read it again under the hand.
  const read = useQuery({
    queryKey: ["queue", "list", { today: true }],
    queryFn: () => api.queue({ limit: 50 }),
  });
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      for (const t of timers.current) clearTimeout(t);
      clearTimeout(noticeTimer.current);
    },
    [],
  );
  const say = (words: string | null) => {
    clearTimeout(noticeTimer.current);
    setNotice(words);
    if (words !== null) noticeTimer.current = setTimeout(() => setNotice(null), NOTICE_MS);
  };

  const items = read.data?.items ?? [];
  // Oldest first among those read.
  const open = items
    .filter((l) => !gone.has(l.id))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

  const groupKeys: [string, string][] = [];
  for (const l of open) {
    if (l.kind === "clash" && l.group_id && l.brain && !groupKeys.some(([g]) => g === l.group_id))
      groupKeys.push([l.group_id, l.brain.slug]);
  }
  const groupReads = useQueries({
    queries: groupKeys.map(([gid, slug]) => ({ ...clashGroupQuery(slug, gid), retry: false })),
  });
  const groups = new Map(groupKeys.map(([gid], i) => [gid, groupReads[i]?.data]));

  // A clash group is one card; a group of one is a line of its own, as in the list.
  const entries: Entry[] = [];
  const made = new Set<string>();
  for (const l of open) {
    const gid = l.kind === "clash" ? l.group_id : null;
    if (!gid) {
      entries.push({ type: "line", line: l });
      continue;
    }
    if (made.has(gid)) continue;
    made.add(gid);
    const data = groups.get(gid);
    if (data?.group.open === 0) continue;
    const loaded = open.filter((x) => x.group_id === gid).length;
    const n = data?.group.open ?? loaded;
    entries.push(n <= 1 ? { type: "line", line: l } : { type: "group", line: l, n, data });
  }
  // Grouped by reason, oldest first in each; each reason shows at most CARDS cards.
  const sections = REASONS.map((reason) => ({
    reason,
    cards: entries.filter((e) => reasonOf(e.line) === reason).slice(0, CARDS),
  })).filter((s) => s.cards.length > 0);
  const cards = sections.flatMap((s) => s.cards);

  // The service's number, less what left on this visit; a held line is taken off once, as in the list.
  const heldKeys = useHeldKeys();
  const goneHere = items.length - items.filter((l) => !gone.has(l.id)).length;
  const total =
    read.data?.total !== undefined ? Math.max(0, read.data.total - goneHere) : undefined;
  const count = total ?? open.length;
  // A clash with nothing to compare waits on no decision of the reader's: it is not counted (BEK1).
  const held =
    open.filter((l) => heldKeys.has(`item:${l.id}`)).length +
    open.filter((l) => isBlindClash(l) && !heldKeys.has(`item:${l.id}`)).length;
  const covered = cards.reduce((n, c) => n + (c.type === "group" ? c.n : 1), 0);
  const rest = Math.max(0, count - covered);
  const more = total === undefined && read.data?.next != null;

  /** A card leaves (180 ms), and the focus goes to the next card's first control, else the heading. */
  const leave = (id: string, said?: string) => {
    say(said ?? null);
    const els = Array.from(document.querySelectorAll("[data-card]"));
    const at = els.findIndex((e) => e.getAttribute("data-card") === id);
    const active = document.activeElement;
    const inside = at >= 0 && active instanceof Element && els[at]?.contains(active);
    setLeaving((s) => new Set([...s, id]));
    timers.current.push(
      setTimeout(() => {
        setGone((g) => new Set([...g, id]));
        setLeaving((s) => new Set([...s].filter((x) => x !== id)));
        timers.current.push(
          setTimeout(() => {
            const now = document.activeElement;
            const lost = !now || now === document.body || !document.contains(now);
            if (!inside && !lost) return;
            const left = Array.from(document.querySelectorAll("[data-card]"));
            const next = left[at] ?? left[at - 1];
            const control = next?.querySelector<HTMLElement>("a[href],button:not([disabled])");
            (control ?? document.querySelector<HTMLElement>("h1"))?.focus();
          }, 0),
        );
      }, LEAVE_MS),
    );
  };

  return (
    <div data-middle="" className="grid w-full gap-gutter px-gutter pt-4 pb-12 desk:pt-gutter">
      <div className="grid gap-2">
        <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">Bugün</H1>
        {read.data && (
          <p className="leading-normal text-grey-6">
            {count - held <= 0 && !more
              ? W.empty
              : heading(open.length - held, more, total === undefined ? undefined : count - held)}
          </p>
        )}
        <p role="status" className="leading-normal text-grey-6">
          {notice}
        </p>
      </div>
      <Notices />
      <SinceYesterday />
      {read.isError && !read.data ? (
        <Failed
          what="Liste okunamadı."
          onRetry={() => void read.refetch()}
          retrying={read.isFetching}
        />
      ) : !read.data ? (
        <Loading />
      ) : cards.length === 0 ? null : (
        // The reasons stand side by side and wrap: a wide screen holds more cards in a row, each the
        // same width (the working page's rule), and no reason is left alone in a narrow column.
        <div className="flex flex-wrap items-start gap-gutter">
          {sections.map((section) => (
            <section
              key={section.reason}
              data-reason={section.reason}
              aria-labelledby={`neden-${section.reason}`}
              className="grid min-w-0 gap-3"
            >
              <h2 id={`neden-${section.reason}`} className="lbl text-grey-5">
                {REASON_TITLE[section.reason]}
              </h2>
              <ul
                aria-label={`${W.list}: ${REASON_TITLE[section.reason]}`}
                className="flex flex-wrap gap-gutter *:w-[320px] *:max-w-full"
              >
                {section.cards.map((c) =>
                  c.type === "line" ? (
                    <LineCard
                      key={c.line.id}
                      line={c.line}
                      leaving={leaving.has(c.line.id)}
                      onGone={leave}
                    />
                  ) : (
                    <GroupCard
                      key={c.line.group_id}
                      line={c.line}
                      n={c.n}
                      data={c.data}
                      leaving={false}
                    />
                  ),
                )}
              </ul>
            </section>
          ))}
          {(rest > 0 || more) && (
            <div className="basis-full">
              <Link to="/today" search={{ hepsi: 1 }} className={button()}>
                {more
                  ? `${rest.toLocaleString("tr-TR")}+ daha`
                  : `${rest.toLocaleString("tr-TR")} daha`}
              </Link>
            </div>
          )}
        </div>
      )}
      <Suggestions />
    </div>
  );
}

/**
 * The notices above the cards: an open drop with files that could not be read, one line per drop,
 * from the jobs read (GET /api/jobs). A press opens the job. Nothing shows while none has a problem.
 */
function Notices() {
  const jobs = useQuery(jobsQuery).data?.jobs ?? [];
  const bad = jobs.filter((j) => j.ended_at === null && (j.upload?.problems ?? 0) > 0);
  if (bad.length === 0) return null;
  return (
    <ul aria-label="Uyarılar" className="grid gap-2">
      {bad.map((j) => (
        <li key={j.id}>
          <Link
            to="/jobs/$id"
            params={{ id: j.id }}
            className="flex min-h-10 w-fit max-w-full items-center gap-3 border border-grey-3 px-3 hover:border-grey-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper"
          >
            <i aria-hidden="true" className="block size-square flex-none bg-risk" />
            <span className="min-w-0 truncate">
              {j.brain ? `${j.brain.name} · ` : ""}
              <span className="num">{(j.upload?.problems ?? 0).toLocaleString("tr-TR")}</span> dosya
              okunamıyor
            </span>
            <span className="flex-none text-grey-5 underline">Aç</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * Bugün: the cards. With ?hepsi=1 the whole list. An address that names a kind, a Brain or an open line
 * is the whole list's too: hepsi=1 is added, so a later choice of "Tümü" stays on the list.
 */
export function Today() {
  const search = useSearch({ strict: false }) as {
    hepsi?: 1;
    tur?: string;
    beyin?: string;
    is?: string;
  };
  const navigate = useNavigate();
  const named = Boolean(search.tur || search.beyin || search.is);
  const whole = search.hepsi === 1 || named;
  useEffect(() => {
    if (named && search.hepsi !== 1)
      void navigate({
        to: ".",
        replace: true,
        search: ((prev: Record<string, unknown>) => ({ ...prev, hepsi: 1 })) as never,
      });
  }, [named, search.hepsi, navigate]);
  return whole ? <Bekleyen /> : <Cards />;
}
