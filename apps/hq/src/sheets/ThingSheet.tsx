// The sheet behind a dot: the thing's name, its group and area, then never less than its card on the
// Map: the counts of bilgi, ties and open questions, the whole lead, the ties; then the queue, the bilgi
// by kind and the holes. GET things/:id (C3). A press on a row opens the bilgi.

import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { api } from "../api/client.js";
import { brainQuery, mapQuery, queueQuery, thingQuery, useAsked } from "../api/queries.js";
import { openSor } from "../ask/sorWindow.js";
import { frameKind } from "../frame/kind.js";
import { useView } from "../frame/View.js";
import { AREA_BG, pick } from "../map/colours.js";
import { forView } from "../map/place.js";
import { oldForm } from "../reports/old-form";
import { WORDS as REPORT_WORDS } from "../reports/words.js";
import { useNoTalk, usePanel } from "../shell/panel.js";
import { Button } from "../ui/parts/Button.js";
import { Failed } from "../ui/states.js";
import { clashOf } from "./clash.js";
import { Fold, label, ReadOn, type ReadState, TrustMark, Waiting } from "./parts.js";
import { runs, walkOrder } from "./run.js";
import type { ClaimKind, ClaimRef } from "./types.js";
import { KIND_GROUP, WORDS } from "./words.js";

const KIND_ORDER = Object.keys(KIND_GROUP) as ClaimKind[];

/** How many key facts the sheet lists before the holes. */
const KEY_FACTS = 5;

// The stems of a sentence's words (five letters of each word of four or more), to match a sentence
// of the lead to the bilgi it cites: Turkish adds endings, so "Sözleşmenin" meets "Sözleşme".
const stems = (text: string) =>
  new Set(
    text
      .toLocaleLowerCase("tr")
      .split(/[^\p{L}\p{N}.]+/u)
      .map((w) => w.replace(/\.+$/, ""))
      .filter((w) => w.length >= 4)
      .map((w) => w.slice(0, 5)),
  );
/** A sentence and a bilgi must share this many stems, the topic's own name left out, to be tied. */
const MIN_SHARED = 2;

/**
 * The report's lead as its sentences, each with the cited bilgi it shares the most words with. A
 * sentence that shares fewer than two (the topic's own name not counted) with any loaded, cited
 * bilgi stays plain text: a cited bilgi past the first page is never stood in for by another.
 */
export function leadSentences(
  text: string,
  cited: readonly string[],
  rows: readonly ClaimRef[],
  name = "",
): { text: string; claim: ClaimRef | null }[] {
  const pool = rows.filter((r) => cited.includes(r.id));
  const own = stems(name);
  return text
    .trim()
    .split(/(?<=[.!?])\s+(?=\p{Lu})/u)
    .map((sentence) => {
      const words = stems(sentence);
      let best: ClaimRef | null = null;
      let most = 0;
      for (const r of pool) {
        const shared = [...stems(r.short)].filter((w) => words.has(w) && !own.has(w)).length;
        if (shared >= MIN_SHARED && shared > most) {
          most = shared;
          best = r;
        }
      }
      return { text: sentence, claim: best };
    });
}

export function ThingSheet({ slug, id }: { slug: string; id: string }) {
  const panel = usePanel();
  // The customer's frame has no conversation (C2.3): a hole offers no "Sor" there.
  const noTalk = useNoTalk();
  const navigate = useNavigate();
  const asked = useAsked(thingQuery(slug, id));
  const brain = useAsked(brainQuery(slug)).data;
  // The Map's own count, when the Map is already held. It is never asked for here.
  const map = useQuery({ ...mapQuery(slug), enabled: false }).data;
  const [chosen] = useView(slug);
  const sheet = asked.data;
  // The facts after the sheet's first page, read one page a press. They belong to the sheet they came
  // after: a new first page drops them.
  const [grown, setGrown] = useState<{
    of: unknown;
    rows: ClaimRef[];
    next: string | null;
  } | null>(null);
  // The read state belongs to the sheet it began on: another sheet starts idle.
  const [readState, setReadState] = useState<{ of: unknown; state: ReadState }>({
    of: null,
    state: "idle",
  });
  const reading: ReadState = readState.of === sheet ? readState.state : "idle";
  // A topic's sheet on screen means no queue is being walked: one left open by the back line ends here.
  useEffect(() => runs.reset(), []);
  // The Brain's open clashes (the first 50, as the quick card reads them), to count this topic's.
  const clashes = useQuery(queueQuery({ brain: slug, kind: "clash", limit: 50 })).data?.items;
  const gapsAt = useRef<HTMLElement>(null);
  // "N cevapsız soru" brings the first open question among the key facts into view and puts the focus on its Sor,
  // so a press always shows where they are, even when they already stand in view (his word of 14 Dec: "nothing
  // happens when i click on it").
  const firstHole = useRef<HTMLLIElement>(null);
  const setReading = (state: ReadState) => setReadState({ of: sheet, state });
  if (sheet === undefined) return <Waiting asked={asked} />;

  const { thing, claims, open_questions: holes, report } = sheet;
  const areas = [...(brain?.sections ?? [])].sort((a, b) => a.pos - b.pos);
  // Under Onlar (a customer's Brain, shown to the customer) the areas that are ours alone do not
  // exist: the thing is not found there, and a tie leads only to a thing the Map still shows. The
  // contract's bilgi rows carry no area, so they cannot be told apart here; the service sends
  // what the asker's level allows, and the Map's view is the screen's own limit. If the Map is
  // not held, no tie is listed (nothing can be shown that the screen cannot vouch for).
  const their = brain !== undefined && frameKind(brain.brain) === "customer" && chosen === "their";
  if (their && areas.some((a) => a.us_only && a.code === thing.section_code)) {
    return <Failed what={WORDS.gone} />;
  }
  // Groups have reports only in a company Brain: elsewhere the link would always land on "not found".
  const groupKey =
    brain?.brain.kind === "company" && thing.type_label !== null && thing.type_label !== ""
      ? thing.type_key
      : null;
  const shown =
    their && map !== undefined ? new Set(forView(map, "their").things.map((t) => t.id)) : null;
  const ties = !their
    ? sheet.ties
    : shown === null
      ? []
      : sheet.ties.filter((t) => shown.has(t.other.id));
  const at = areas.findIndex((a) => a.code === thing.section_code);
  const area = areas[at];
  const more = grown !== null && grown.of === sheet ? grown : null;
  const cursor = more !== null ? more.next : (sheet.claims_next ?? null);
  const shownRows = more === null ? claims : [...claims, ...more.rows];
  // One number: the Map's count for the thing, the same one its dot's card and Gruplar show. There
  // is no kept sum per thing; with no Map held, the rows loaded, which do not claim to be the total.
  const known = map?.things.find((t) => t.id === thing.id)?.claims;

  const groups = KIND_ORDER.map((kind) => ({
    kind,
    rows: shownRows.filter((c) => c.kind === kind),
  })).filter((g) => g.rows.length > 0);

  const readOn = async () => {
    if (cursor === null || reading === "reading") return;
    setReading("reading");
    try {
      const page = await api.thingClaims(slug, id, cursor);
      const have = new Set(shownRows.map((c) => c.id));
      setGrown({
        of: sheet,
        rows: [...(more?.rows ?? []), ...page.claims.filter((c) => !have.has(c.id))],
        next: page.next,
      });
      setReading("idle");
    } catch {
      setReading("failed");
    }
  };

  const openFact = (c: ClaimRef) => panel.open("fact", { slug, id: c.id });
  // Sırayla bak: the topic's drafts among the rows read so far, in the sheet's order. Old facts and
  // unknowns have no queue: the rows carry no state, and an unknown has no sheet of its own.
  const drafts = walkOrder(shownRows).filter((c) => c.trust === "draft");
  // Key facts: what a person confirmed, then what the checker could not break, at most five.
  const keyFacts = [
    ...shownRows.filter((c) => c.trust === "confirmed"),
    ...shownRows.filter((c) => c.trust === "checked"),
  ].slice(0, KEY_FACTS);
  // Open work, each a count that opens its list. Old bilgi is not counted: the rows carry no state.
  const ids = new Set(shownRows.map((c) => c.id));
  const mine = (clashes ?? []).filter((line) =>
    [...ids].some((cid) => clashOf(line, cid) !== null),
  );
  const clashCount = mine.length;
  // The first of them opens on its fact's sheet, where Çelişkiyi çöz decides it.
  const firstClash = mine[0]?.points_at?.type === "claim" ? mine[0].points_at.id : null;
  const work = [
    {
      word: WORDS.workClashes,
      n: clashCount,
      open: () =>
        firstClash === null
          ? void navigate({ to: "/today", search: { hepsi: 1, tur: "clash", beyin: slug } })
          : panel.open("fact", { slug, id: firstClash }),
    },
    {
      word: WORDS.workDrafts,
      n: drafts.length,
      open: () =>
        runs.start(panel, {
          slug,
          thing: { id: thing.id, name: thing.name },
          ids: drafts.map((c) => c.id),
        }),
    },
    {
      word: WORDS.workUnanswered,
      n: holes.length,
      open: () => {
        const row = firstHole.current ?? gapsAt.current;
        row?.scrollIntoView?.({ block: "center", behavior: "smooth" });
        const target = row?.querySelector<HTMLElement>("button") ?? row;
        target?.focus({ preventScroll: true });
        if (row) {
          row.dataset.lit = "";
          setTimeout(() => delete row.dataset.lit, 1600);
        }
      },
    },
  ].filter((w) => w.n > 0);

  return (
    <div className="grid gap-5">
      <header className="flex items-start gap-2.5">
        <i
          aria-hidden="true"
          className={`mt-2 size-2.5 flex-none ${at >= 0 ? pick(AREA_BG, (at % 6) + 1) : "bg-grey-4"}`}
        />
        <div className="min-w-0 flex-1">
          <h3 className="text-head font-medium break-words">{thing.name}</h3>
          <p className="text-num text-grey-5">
            {groupKey !== null && (
              <>
                <Link
                  to="/brains/$slug/reports/group/$key"
                  params={{ slug, key: groupKey }}
                  title={REPORT_WORDS.openGroup}
                  className="hover:text-paper hover:underline"
                >
                  {thing.type_label}
                </Link>
                {" · "}
              </>
            )}
            {groupKey === null && thing.type_label ? `${thing.type_label} · ` : ""}
            {area?.name ?? thing.section_code}
          </p>
        </div>
      </header>

      {/* The sheet never says less than the topic's card on the Map: the same three numbers, the
          whole lead, the ties, then the queue and the facts. */}
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-name text-grey-6">
        {/* A Map older than the rows (a drop just landed) would say fewer than are listed: then the
            loaded count stands, never a figure that the rows under it contradict. */}
        <span>
          {known === undefined || known < shownRows.length ? (
            <>
              <b className="num font-medium text-paper">{WORDS.count(shownRows.length)}</b>
              {cursor !== null && <span> {WORDS.loaded}</span>}
            </>
          ) : (
            <>
              <b className="num font-medium text-paper">{WORDS.count(known)}</b>
              {known > shownRows.length && <span> · {WORDS.firstOnly(shownRows.length)}</span>}
            </>
          )}
        </span>
        <span>
          <b className="num font-medium text-paper">{ties.length.toLocaleString("tr-TR")}</b>{" "}
          {WORDS.tieCount}
        </span>
        <span>
          <b className="num font-medium text-paper">{holes.length.toLocaleString("tr-TR")}</b>{" "}
          {WORDS.openCount}
        </span>
      </p>

      {report !== null && (
        <section aria-label={WORDS.summary} className="grid gap-1 border-t border-grey-2 pt-3">
          <h4 className={label}>{WORDS.summary}</h4>
          {/* Each sentence opens the bilgi it rests on. */}
          <p className="text-name leading-normal break-words whitespace-pre-line text-grey-6">
            {leadSentences(
              oldForm(report.body).lead.text,
              oldForm(report.body).lead.claims,
              shownRows,
              thing.name,
            ).map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: sentences have no id, and two may read alike
              <span key={i}>
                {i > 0 && " "}
                {line.claim === null ? (
                  line.text
                ) : (
                  <button
                    type="button"
                    title={line.claim.short}
                    onClick={() => openFact(line.claim as ClaimRef)}
                    className="cursor-pointer text-left text-paper underline decoration-grey-4 underline-offset-4 hover:decoration-paper"
                  >
                    {line.text}
                  </button>
                )}
              </span>
            ))}
          </p>
          <Link
            to="/brains/$slug/reports/thing/$id"
            params={{ slug, id }}
            className="text-num text-grey-6 underline hover:text-paper"
          >
            {REPORT_WORDS.openThing}
          </Link>
        </section>
      )}
      {report === null && (
        <Link
          to="/brains/$slug/reports/thing/$id"
          params={{ slug, id }}
          className="text-num text-grey-6 underline hover:text-paper"
        >
          {REPORT_WORDS.thingPage}
        </Link>
      )}

      {(keyFacts.length > 0 || holes.length > 0) && (
        <section aria-label={WORDS.keyFacts} className="grid gap-1 border-t border-grey-2 pt-3">
          <h4 className={label}>{WORDS.keyFacts}</h4>
          <ul>
            {keyFacts.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => openFact(c)}
                  className="group flex w-full cursor-pointer items-start gap-2.5 py-1 text-left text-name"
                >
                  <span className="mt-1">
                    <TrustMark trust={c.trust} />
                  </span>
                  <span className="min-w-0 flex-1 break-words group-hover:underline">
                    {c.short}
                  </span>
                </button>
              </li>
            ))}
            {/* What is not known yet stands among what is: a hollow row, and Sor asks the Brain. */}
            {holes.map((h, i) => (
              <li
                key={h.question_code}
                ref={i === 0 ? firstHole : undefined}
                tabIndex={-1}
                data-hole=""
                className="my-1 flex items-center gap-2.5 border border-dashed border-grey-3 py-1 pr-1 pl-2.5 text-name outline-none transition-colors duration-(--nw-fast) data-lit:border-paper data-lit:bg-grey-2"
              >
                <span className="min-w-0 flex-1 break-words text-grey-6">
                  {h.label} <span className="text-grey-5">· {WORDS.unknown}</span>
                </span>
                {!noTalk && (
                  <Button
                    kind="quiet"
                    size="S"
                    label={WORDS.ask}
                    onPress={() => openSor({ text: `${thing.name}: ${h.label}` })}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {work.length > 0 && (
        <section aria-label={WORDS.openWork} className="grid gap-1 border-t border-grey-2 pt-3">
          <h4 className={label}>{WORDS.openWork}</h4>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-name">
            {work.map((w) => (
              <button
                key={w.word}
                type="button"
                onClick={w.open}
                className="cursor-pointer text-grey-6 underline decoration-grey-4 underline-offset-4 hover:text-paper hover:decoration-paper"
              >
                <b className="num font-medium text-paper">{w.n.toLocaleString("tr-TR")}</b> {w.word}
              </button>
            ))}
          </p>
        </section>
      )}

      {ties.length > 0 && (
        <section aria-label={WORDS.ties} className="grid gap-1 border-t border-grey-2 pt-3">
          <h4 className={label}>
            {WORDS.ties} · <span className="num">{ties.length}</span>
          </h4>
          <Fold
            items={ties}
            row={(t) => (
              <li key={`${t.claim_id}`}>
                <button
                  type="button"
                  onClick={() => panel.open("thing", { slug, id: t.other.id, name: t.other.name })}
                  className="group flex w-full cursor-pointer items-baseline gap-2.5 py-1 text-left text-name"
                >
                  <span className="min-w-0 flex-1 break-words group-hover:underline">
                    {t.other.name}
                  </span>
                  <span className="text-num text-grey-5">{t.relation}</span>
                </button>
              </li>
            )}
          />
        </section>
      )}

      {drafts.length > 0 && (
        <div>
          <Button
            kind="quiet"
            label={WORDS.runStart(drafts.length)}
            onPress={() =>
              runs.start(panel, {
                slug,
                thing: { id: thing.id, name: thing.name },
                ids: drafts.map((c) => c.id),
              })
            }
          />
        </div>
      )}

      {shownRows.length === 0 && (
        <p className="text-name leading-normal text-grey-6">{WORDS.empty}</p>
      )}

      {groups.map((g) => (
        <section
          key={g.kind}
          aria-label={KIND_GROUP[g.kind]}
          className="grid gap-1 border-t border-grey-2 pt-3"
        >
          <h4 className={label}>
            {KIND_GROUP[g.kind]} · <span className="num">{g.rows.length}</span>
          </h4>
          <Fold
            items={g.rows}
            row={(c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => openFact(c)}
                  className="group flex w-full cursor-pointer items-start gap-2.5 py-1 text-left text-name"
                >
                  <span className="mt-1">
                    <TrustMark trust={c.trust} />
                  </span>
                  <span className="min-w-0 flex-1 break-words group-hover:underline">
                    {c.short}
                  </span>
                </button>
              </li>
            )}
          />
        </section>
      ))}

      {cursor !== null && <ReadOn label={WORDS.moreClaims} state={reading} onPress={readOn} />}

      {holes.length > 0 && (
        <section
          ref={gapsAt}
          aria-label={WORDS.gaps}
          className="grid gap-1 border-t border-grey-2 pt-3"
        >
          <h4 className={label}>
            {WORDS.gaps} · <span className="num">{holes.length}</span>
          </h4>
          <Fold
            items={holes}
            row={(h) => (
              <li key={h.question_code} className="py-1 text-name text-grey-6">
                {h.label}
              </li>
            )}
          />
        </section>
      )}
    </div>
  );
}
