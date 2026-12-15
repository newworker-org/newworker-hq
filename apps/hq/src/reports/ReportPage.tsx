// One report, for the whole Brain, a group or a thing: the lead, what stands out, Bilmediklerimiz, the editions.
// The page calls only the client's report functions. It reads no fact until a source square is pressed.

import { isReportSheet } from "@hq/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ApiFailure, api } from "../api/client.js";
import {
  brainQuery,
  groupsQuery,
  mapQuery,
  reportListQuery,
  reportQuery,
  reportsQuery,
  thingQuery,
  useAsked,
} from "../api/queries.js";
import { Cut, Waiting } from "../sheets/parts.js";
import { WORDS as SHEET_WORDS } from "../sheets/words.js";
import { useVerb } from "../shell/keyboard.js";
import { button, middle, Note, useTitle } from "../ui/bits.js";
import { trDay } from "../ui/dates.js";
import { Failed } from "../ui/states.js";
import { workerWord } from "../ui/words.js";
import { Alive } from "../upload/Alive.js";
import { Editions } from "./Editions.js";
import { Lines } from "./Lines.js";
import { SheetView } from "./SheetView.js";
import { Unknowns } from "./Unknowns.js";
import { GIVE_UP_MS, GROUPS_FIRST, POLL_MS, WORDS } from "./words.js";

export type Aim =
  | { scope: "brain" }
  | { scope: "group"; key: string }
  | { scope: "thing"; key: string };

/** The refusal's sentence, by the code of the failure and never by its message. */
export function refusalWord(error: unknown): string {
  const code = error instanceof ApiFailure ? error.code : "";
  if (code === "budget_reached") return WORDS.refused.budget_reached;
  if (code === "brain_archived") return WORDS.refused.brain_archived;
  if (code === "not_found") return SHEET_WORDS.gone;
  return WORDS.refused.other;
}

export function ReportPage({ slug, aim, baski }: { slug: string; aim: Aim; baski?: string }) {
  const key = aim.scope === "brain" ? "" : aim.key;
  const queries = useQueryClient();
  const [writing, setWriting] = useState<{ after: number } | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const sending = useRef(false);
  const head = useRef<HTMLHeadingElement>(null);

  const brain = useAsked(brainQuery(slug)).data?.brain;
  const reports = useAsked({
    ...reportsQuery(slug, aim.scope, key),
    refetchInterval: writing === null ? false : POLL_MS,
  });
  const older = useAsked({ ...reportQuery(slug, baski ?? ""), enabled: baski !== undefined });
  const groups = useAsked({ ...groupsQuery(slug), enabled: aim.scope !== "thing" }).data?.groups;
  // The thing page takes its questions from the sheet: the Map is not read there.
  const map = useAsked({ ...mapQuery(slug), enabled: aim.scope !== "thing" });
  const thing = useAsked({ ...thingQuery(slug, key), enabled: aim.scope === "thing" }).data;

  const made = useAsked(reportListQuery(slug, "our")).data?.made ?? "research";
  const latest = reports.data?.latest ?? null;
  const editions = reports.data?.editions ?? [];

  // A newer edition came while the writer was at work: the mark goes and the focus stays on the head.
  useEffect(() => {
    if (writing !== null && latest !== null && latest.edition > writing.after) {
      setWriting(null);
      sending.current = false;
      head.current?.focus();
    }
  }, [writing, latest]);
  useEffect(() => {
    if (writing === null) return;
    const t = setTimeout(() => {
      setWriting(null);
      setTimedOut(true);
      sending.current = false;
    }, GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [writing]);

  const group = groups?.find((g) => g.key === key);
  const name =
    aim.scope === "brain"
      ? (brain?.name ?? "")
      : aim.scope === "group"
        ? (group?.plural ?? key)
        : (thing?.thing.name ?? "");
  useTitle(name === "" ? WORDS.title("") : WORDS.title(name));

  const request = async () => {
    if (sending.current || writing !== null) return;
    sending.current = true;
    setRefused(null);
    setTimedOut(false);
    try {
      await api.askReport(
        slug,
        aim.scope === "brain" ? { scope: "brain" } : { scope: aim.scope, key },
      );
      setWriting({ after: latest?.edition ?? 0 });
      void queries.invalidateQueries({ queryKey: ["brains", slug, "reports", aim.scope, key] });
    } catch (error) {
      setRefused(refusalWord(error));
      sending.current = false;
    }
    // After a 202 the lock holds until the writing mark ends (a new edition, or the give-up): a press
    // that comes before React has redrawn still holds the old closure, where writing is null.
  };
  const first = latest === null;
  useVerb(first ? "report" : "rewrite", () => void request(), reports.data !== undefined);

  if (reports.data === undefined) {
    return (
      <div data-middle="" className={`${middle} px-gutter pt-4 pb-12 desk:pt-gutter`}>
        <Waiting asked={reports} />
      </div>
    );
  }
  // A chosen edition that failed to come is said in full; one still on its way waits in the body
  // alone, so the editions list and the writing mark stay as they are.
  if (baski !== undefined && older.data === undefined && older.code !== null) {
    return (
      <div data-middle="" className={`${middle} px-gutter pt-4 pb-12 desk:pt-gutter`}>
        <Waiting asked={older} />
      </div>
    );
  }
  const olderComing = baski !== undefined && older.data === undefined;

  // An edition of another scope or another key (any report of this Brain answers GET reports/:id) is not this page's.
  const foreign = older.data?.report;
  if (
    baski !== undefined &&
    foreign !== undefined &&
    (foreign.scope !== aim.scope || foreign.scope_key !== key)
  ) {
    return (
      <div data-middle="" className={`${middle} px-gutter pt-4 pb-12 desk:pt-gutter`}>
        <Failed what={SHEET_WORDS.gone} />
      </div>
    );
  }
  const shown = baski !== undefined ? (older.data?.report ?? null) : latest;
  const sheet = shown && isReportSheet(shown.body) ? shown.body : null;
  const body = shown && !isReportSheet(shown.body) ? shown.body : undefined;
  const mapHoles = map.data?.holes;
  const holes =
    aim.scope === "thing"
      ? (thing?.open_questions.map((q) => ({ ...q, section_code: thing.thing.section_code })) ??
        null)
      : mapHoles === undefined
        ? null
        : mapHoles.filter(
            (h) => aim.scope === "brain" || (group !== undefined && h.section_code === group.area),
          );
  const newest = editions.find((e) => !e.room)?.id ?? null;

  const action =
    writing !== null ? (
      <p role="status" className="inline-flex h-7 items-center gap-2 text-name">
        <Alive className="live-blink" />
        {WORDS.writing}
      </p>
    ) : (
      <button type="button" onClick={() => void request()} className={button(true)}>
        {first ? WORDS.prepare : WORDS.rewrite}
      </button>
    );

  const section = (
    title: string,
    lines: readonly { text: string; claims: readonly string[] }[],
    note?: string,
  ) =>
    lines.length === 0 ? null : (
      <section aria-label={title} className="grid gap-1 border-t border-grey-2 pt-4">
        <h2 className="lbl text-grey-5">{title}</h2>
        {note !== undefined && <p className="text-num text-grey-5">{note}</p>}
        <Lines slug={slug} lines={lines} />
      </section>
    );

  return (
    <div data-middle="" className={`${middle} grid gap-gutter px-gutter pt-4 pb-12 desk:pt-gutter`}>
      <div className="grid gap-1">
        <div className="flex min-h-7 items-end justify-between gap-4">
          <h1
            ref={head}
            tabIndex={-1}
            className="text-title leading-[1.1] font-medium tracking-[-0.01em]"
          >
            {WORDS.title(name)}
          </h1>
          {action}
        </div>
        {shown !== null && (
          <p className="num text-num text-grey-5">
            {WORDS.edition(shown.edition, trDay(shown.written_at), workerWord(shown.written_by))}
          </p>
        )}
        {refused !== null && (
          <p role="alert" className="text-name text-grey-6">
            {refused}
          </p>
        )}
        {timedOut && (
          <p role="status" className="text-name text-grey-6">
            {WORDS.noNewer}
          </p>
        )}
      </div>

      <div className="grid items-start gap-gutter desk:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="grid min-w-0 gap-6">
          {baski !== undefined &&
            shown !== null &&
            latest !== null &&
            shown.edition < latest.edition && (
              <p className="flex flex-wrap items-baseline gap-x-3 text-name text-grey-6">
                {WORDS.old(latest.edition)}
                <Link to="." search={{}} className="underline hover:text-paper">
                  {WORDS.openNewest}
                </Link>
              </p>
            )}
          {olderComing ? (
            <Waiting asked={older} />
          ) : shown !== null && sheet !== null ? (
            <SheetView slug={slug} report={shown} body={sheet} made={made} />
          ) : body === undefined ? (
            <Note>{WORDS.empty}</Note>
          ) : (
            <>
              <Cut text={body.lead.text} className="max-w-[62ch] text-[18px] leading-[1.62]" />
              {section(WORDS.sections.notable, body.notable)}
              {section(WORDS.sections.people, body.people)}
              {section(
                WORDS.sections.changed,
                body.changed,
                shown && shown.edition > 1 ? WORDS.since(shown.edition - 1) : undefined,
              )}
              {section(WORDS.sections.next, body.next)}
            </>
          )}
          <Unknowns slug={slug} gaps={body?.gaps ?? []} holes={holes} />
          {aim.scope === "brain" && groups !== undefined && groups.length > 0 && (
            <GroupList slug={slug} groups={groups} />
          )}
        </div>
        {editions.length > 0 && (
          <Editions editions={editions} newest={newest} shown={shown?.id ?? null} />
        )}
      </div>
    </div>
  );
}

export function GroupList({
  slug,
  groups,
}: {
  slug: string;
  groups: readonly { key: string; plural: string; things: number; claims: number }[];
}) {
  const [all, setAll] = useState(false);
  const rows = all ? groups : groups.slice(0, GROUPS_FIRST);
  return (
    <section aria-label={WORDS.groups} className="grid gap-1 border-t border-grey-2 pt-4">
      <h2 className="lbl text-grey-5">{WORDS.groups}</h2>
      <ul>
        {rows.map((g) => (
          <li key={g.key} className="py-1.5">
            <Link
              to="/brains/$slug/reports/group/$key"
              params={{ slug, key: g.key }}
              className="group flex items-baseline justify-between gap-4 text-name"
            >
              <span className="group-hover:underline">{g.plural}</span>
              <span className="num text-num text-grey-5">
                {WORDS.groupCount(g.things, g.claims)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {groups.length > GROUPS_FIRST && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="cursor-pointer justify-self-start text-num text-grey-6 underline hover:text-paper"
        >
          {all ? WORDS.fewerGroups : WORDS.otherGroups(groups.length - GROUPS_FIRST)}
        </button>
      )}
    </section>
  );
}
