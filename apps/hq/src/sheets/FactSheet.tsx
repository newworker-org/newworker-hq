// The sheet of one bilgi, docked on the right beside the Map (designs/work-area.md 11b and 12). Its
// top answers "what is this and can I trust it" without scrolling: the topic, the sentence, its marks,
// the clash when there is one, and Güven. Then Kanıt (the source's exact words, marked in their
// lines), Ne zaman, Buna dayananlar, Geçmişi and Kim görür. A block is drawn only when its data exists.
// Düzelt, Yanlış, Eski and taşı work in place; Onayla at once, but on one's own fact only after
// "Bu onay ne değiştirir"; each act has Geri al (acts.tsx, C3, C4).
// A clash and the source open as windows in the middle. GET claims/:id.

import { isClosedLife } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  brainQuery,
  claimQuery,
  meQuery,
  recordQuery,
  thingQuery,
  useAsked,
} from "../api/queries.js";
import { KIND_WORDS } from "../ask/format.js";
import { TellForm } from "../changes/TellForm.js";
import { TELL } from "../changes/words.js";
import { Icon } from "../shell/icons.js";
import { typingIn } from "../shell/keys.js";
import { usePanel } from "../shell/panel.js";
import { button } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Menu } from "../ui/parts/Menu.js";
import { readDates } from "../ui/read-dates.js";
import { NeedsMark } from "../waiting/Item.js";
import {
  ActForm,
  ActList,
  type ActMode,
  actLine,
  actsQuery,
  ConfirmOwn,
  Rests,
  restsQuery,
  Touch,
  useActs,
  useOpenItem,
} from "./acts.js";
import { Block, MarkedText, Trust, trustWhy } from "./blocks.js";
import { ClashWindow } from "./ClashWindow.js";
import { useClash } from "./clash.js";
import { FixForm } from "./FixForm.js";
import { hasWish, onFixing, takeConfirming, takeFixing } from "./intent.js";
import { Cut, label, tidy, Waiting } from "./parts.js";
import { findQuote } from "./quote.js";
import { RunBar } from "./RunBar.js";
import { runOf, runs, stepOf, walkOrder } from "./run.js";
import { SourceWindow } from "./SourceSheet.js";
import { ACT_WORDS, dayWords, period, STATE_WORD, WORDS } from "./words.js";

type Middle = { kind: "source"; id: string } | { kind: "clash" } | null;

export function FactSheet({
  slug,
  id,
  replaces,
  fixFirst,
}: {
  slug: string;
  id: string;
  /** Set when this bilgi was just written by a fix: the one it replaced. */
  replaces?: string;
  /** Opens with the fix form already open (the quick card's Düzelt). Else a wish left by openFixing. */
  fixFirst?: boolean;
}) {
  const panel = usePanel();
  const asked = useAsked(claimQuery(slug, id));
  const shown = useAsked(brainQuery(slug)).data;
  const archived = shown !== undefined && isClosedLife(shown.brain.life);
  const [fixing, setFixing] = useState(fixFirst === true);
  // A form opened by a wish (not by a press here) waits for the read: a fact that cannot be fixed
  // drops it. A form the person opened stays, whatever the next read says, so what they typed stays.
  const wished = useRef(fixing);
  const [telling, setTelling] = useState(false);
  const [acting, setActing] = useState<ActMode | null>(null);
  // Onayla on one's own fact first shows what it changes; the quick card may ask for that at once.
  const [confirming, setConfirming] = useState(false);
  const confirmWish = useRef(false);
  const ownStep = useRef(false);
  // A wish from the quick card (intent.ts) is taken after the screen settles, by the sheet that stays:
  // on mount, and on each new wish heard while this sheet is shown.
  const [heard, setHeard] = useState(0);
  const [middle, setMiddle] = useState<Middle>(null);
  const closeMiddle = useCallback(() => setMiddle(null), []);
  const fixes = useRef(false);
  const readyRef = useRef(false);
  const claim = asked.data?.claim;
  // The quick card asked for this fact: maybe this very sheet, maybe a new one about to replace it.
  useEffect(
    () =>
      onFixing(() => {
        if (hasWish(id)) setHeard((n) => n + 1);
      }),
    [id],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: each wish heard is taken once, after the screen settles
  useEffect(() => {
    if (takeConfirming(id)) {
      if (readyRef.current) setConfirming(ownStep.current);
      else confirmWish.current = true;
    }
    if (!takeFixing(id)) return;
    // A fact already read that cannot be fixed (a draft waiting, an archived Brain) keeps its sheet as it is.
    if (fixes.current === false && readyRef.current) return;
    wished.current = true;
    setFixing(true);
  }, [id, heard]);
  // Focus goes back to Düzelt, the button that opened the form, when the form is let go of by
  // Vazgeç, Esc or Kaydet (a fix opens the new bilgi, whose own Düzelt takes it). Without this
  // the focus would fall to the page and the next Esc would close the whole panel.
  const fixButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(replaces !== undefined);
  // The same for Düzeltici'ye anlat: when its form is let go of, the focus goes back to its button.
  const tellButton = useRef<HTMLButtonElement>(null);
  const refocusTell = useRef(false);
  const ready = claim !== undefined;
  useEffect(() => {
    if (ready && !telling && refocusTell.current) {
      refocusTell.current = false;
      (tellButton.current ?? fixButton.current)?.focus();
    }
  }, [ready, telling]);

  const sourceId = claim?.source?.id ?? "";
  const doc = useQuery({ ...recordQuery(slug, sourceId), enabled: sourceId !== "" }).data?.record;
  const aboutId = claim?.about?.id ?? "";
  const topic = useQuery({ ...thingQuery(slug, aboutId), enabled: aboutId !== "" }).data;
  const clash = useClash(slug, id, ready);
  // Any open Bekleyen item that names the fact: Onayla and Yanlış are decided there, not here.
  const item = useOpenItem(slug, id, ready && !archived);
  const otherId = clash?.otherId ?? "";
  const other = useQuery({ ...claimQuery(slug, otherId), enabled: otherId !== "" }).data?.claim;
  const otherSource = other?.source?.id ?? "";
  const otherDoc = useQuery({ ...recordQuery(slug, otherSource), enabled: otherSource !== "" }).data
    ?.record;

  const canFix = claim?.state === "live" && !archived;
  // A fact still waiting in Bekleyen can be told to the Düzeltici too (not fixed by hand: that needs a live one).
  const canTell = (claim?.state === "live" || claim?.state === "proposed") && !archived;
  // "Bu onay ne değiştirir" opens only on one's own live fact not yet confirmed, and stands only
  // while Onayla could land: a clash or a Bekleyen item read later takes it away.
  const own =
    ready &&
    claim?.mine === true &&
    canFix &&
    claim?.trust !== "confirmed" &&
    clash === null &&
    item === null;
  ownStep.current = own;
  const ownConfirm = confirming && own;
  const editing = fixing || telling || acting !== null || ownConfirm;
  // The person's acts (C3) and what rests on the fact (C4), read once the fact is.
  const actor = useActs(slug, id);
  const acts = useQuery({ ...actsQuery(slug, id), enabled: ready }).data;
  const rests = useQuery({ ...restsQuery(slug, id), enabled: ready }).data;
  const lastUndoable = acts?.find((a) => a.undoable) ?? null;
  const me = useQuery({ ...meQuery, enabled: ready }).data;
  useEffect(() => {
    if (!ready || !confirmWish.current) return;
    confirmWish.current = false;
    setConfirming(own);
  }, [ready, own]);
  // Once the step cannot stand (a clash or a Bekleyen item read later, a refusal in_queue), it is let
  // go of for good: it never comes back unasked.
  useEffect(() => {
    if (confirming && ready && (!own || actor.code === "in_queue")) setConfirming(false);
  }, [confirming, ready, own, actor.code]);
  useEffect(() => {
    if (ready && !fixing && acting === null && !ownConfirm && refocus.current) {
      refocus.current = false;
      fixButton.current?.focus();
    }
  }, [ready, fixing, acting, ownConfirm]);
  useEffect(() => {
    if (!ready || !wished.current) return;
    wished.current = false;
    if (!canFix) setFixing(false);
  }, [ready, canFix]);

  // The arrows step through the queue this fact stands in (Sırayla bak), else through the topic's
  // facts in the topic sheet's order. Past the queue's last fact the queue ends.
  const run = runOf(useSyncExternalStore(runs.subscribe, runs.get), slug, id);
  const step =
    run !== null
      ? stepOf(run.ids, id)
      : topic === undefined
        ? null
        : stepOf(
            walkOrder(topic.claims).map((c) => c.id),
            id,
          );
  const inRun = useRef(false);
  inRun.current = run !== null;
  const goTo = (to: string | null) => {
    if (to === null) return;
    if (run !== null) runs.go(panel, to);
    else panel.open("fact", { slug, id: to });
  };
  // A closed panel ends the queue: nothing reopens it by itself (a key, Esc), and a later visit to
  // one of its facts is a plain visit.
  const shut = !panel.state.open;
  useEffect(() => {
    if (shut) runs.reset();
  }, [shut]);
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const walk = useRef(goTo);
  walk.current = goTo;
  const verbs = useRef<Record<string, () => void>>({});
  const steps = useRef(step);
  steps.current = step;
  fixes.current = ready && canFix;
  readyRef.current = ready;
  // The keys act only for the sheet: with the focus in the side panel or nowhere, and no window open.
  const root = useRef<HTMLDivElement>(null);
  const quiet = editing || middle !== null;
  useEffect(() => {
    if (quiet) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (!panelRef.current.state.open) return;
      if (typingIn(event.target)) return;
      const side = root.current?.closest("aside") ?? null;
      const target = event.target as Node | null;
      const here =
        target === document.body || (side !== null && target !== null && side.contains(target));
      if (!here || document.querySelector('[role="dialog"]') !== null) return;
      // Düzelt's key is the app's own, as the key map names it (shell/keys.ts, "fix"); so are
      // Onayla ("approve", Y), Yanlış ("flag", W) and Geri al ("undo", Z).
      if (event.key === "e" && fixes.current) {
        event.preventDefault();
        setFixing(true);
        return;
      }
      const at = steps.current;
      if (at === null) return;
      if (event.key === "ArrowLeft" && at.prev !== null) {
        event.preventDefault();
        walk.current(at.prev);
      } else if (event.key === "ArrowRight" && at.next !== null) {
        event.preventDefault();
        walk.current(at.next);
      } else if (event.key === "ArrowRight" && inRun.current) {
        event.preventDefault();
        runs.leave(panelRef.current);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [quiet]);
  // Onayla (Y), Yanlış (W) and Geri al (Z) act only with the focus inside the side panel, and before
  // the page's own keys: on a page that gives the same verbs (Sor), the panel the person is in wins.
  useEffect(() => {
    if (quiet) return;
    const onVerb = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || typingIn(event.target)) return;
      if (!panelRef.current.state.open) return;
      const side = root.current?.closest("aside") ?? null;
      const target = event.target as Node | null;
      if (side === null || target === null || !side.contains(target)) return;
      if (document.querySelector('[role="dialog"]') !== null) return;
      const verb = verbs.current[event.key];
      if (verb === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      verb();
    };
    window.addEventListener("keydown", onVerb, true);
    return () => window.removeEventListener("keydown", onVerb, true);
  }, [quiet]);

  if (claim === undefined) return <Waiting asked={asked} />;

  // The topic is named once at the top: the panel's back line names it when the topic's sheet opened
  // this fact, and then this row holds only the place and its arrows.
  const behind = panel.state.back.at(-1);
  const topicLink =
    claim.about != null && !(behind?.kind === "thing" && behind.payload.id === claim.about.id);

  // A bilgi a person wrote by a fix is theirs: the read says it (`origin`), so a reload shows the
  // same. `replaces` (the prop) covers the moment right after Kaydet.
  const edited = claim.origin === "hand" || replaces !== undefined;
  const older = claim.replaces ?? replaces ?? null;
  const state = STATE_WORD[claim.state];
  const { passage, source } = claim;
  const spans = passage?.pii !== undefined && passage.pii.length > 0 ? passage.pii : undefined;
  const quote = tidy(claim.quote ?? "");
  // The source's lines as read. With personal data the spans count into the body as it is, so it is
  // shown untouched; else tidied. The quote is marked where the lines hold it word for word.
  const lines = passage === null ? "" : spans === undefined ? tidy(passage.body) : passage.body;
  const at = findQuote(lines, quote);
  // When the lines do not hold the quote, the quote stands alone and the text around it follows,
  // unless that text only repeats the quote or the record's name.
  const context =
    passage === null || at !== null
      ? ""
      : spans === undefined
        ? tidy(passage.context ?? passage.body)
        : passage.body;
  const around =
    context === "" ||
    (spans === undefined && (context === quote || context === tidy(source?.title ?? "")))
      ? null
      : context;
  const hasProof = source !== null || quote !== "" || (passage !== null && lines !== "");
  const docDay = doc?.doc_date ? dayWords(doc.doc_date) : null;
  const learned = claim.created_at ? dayWords(claim.created_at.slice(0, 10)) : null;
  const hasWhen = claim.true_from !== null || claim.true_to !== null || learned !== null;
  const hasHistory =
    edited ||
    older !== null ||
    claim.replaced_by != null ||
    (acts !== undefined && acts.length > 0);
  const marks = [clash !== null, state !== undefined, spans !== undefined, claim.marks > 0].some(
    Boolean,
  );

  // Onayla is offered on a live fact not yet confirmed, one's own too (`mine` never hides it). On
  // one's own it first shows "Bu onay ne değiştirir" (his ruling of 10 Dec, 11:36 PM; migration 0047).
  const canConfirm = canFix && claim.trust !== "confirmed";
  const mine = claim.mine === true;
  const toItem = item !== null && clash === null ? item : null;
  const itemHref =
    toItem !== null ? `/today?beyin=${encodeURIComponent(slug)}&is=${toItem.id}` : null;
  const decideThere = () => {
    if (clash !== null) setMiddle({ kind: "clash" });
    else if (itemHref !== null) window.location.assign(itemHref);
  };
  const confirm = () => {
    if (clash !== null || toItem !== null) decideThere();
    else if (mine) {
      actor.clearError();
      setConfirming(true);
    } else void actor.send({ act: "confirm" });
  };
  const wrong = () => {
    if (clash !== null || toItem !== null) decideThere();
    else setActing("wrong");
  };
  const undoLast = () => {
    if (lastUndoable !== null) void actor.undo(lastUndoable.id);
  };
  verbs.current = editing
    ? {}
    : {
        ...(canConfirm && clash === null && toItem === null ? { y: confirm } : {}),
        ...(canFix && clash === null && toItem === null ? { w: wrong } : {}),
        ...(lastUndoable !== null && !archived ? { z: undoLast } : {}),
      };
  const removed = claim.state === "rejected";
  // The Geri al beside "Onaylandı." at the top; Geçmişi then shows that row as a record only.
  const topUndo =
    actor.done !== null && lastUndoable?.id === actor.done.id && !removed && !archived;
  // Who confirmed it and when, from Geçmişi's newest standing Onayla ("siz" for the reader).
  const standing =
    claim.trust === "confirmed"
      ? acts?.find((a) => a.act === "confirm" && a.undone === null)
      : undefined;
  const confirmedBy =
    standing === undefined
      ? null
      : ACT_WORDS.confirmedBy(
          standing.by === null
            ? null
            : standing.by.id === me?.person.id
              ? ACT_WORDS.you
              : standing.by.name,
          dayWords(standing.at.slice(0, 10)),
        );

  // The foot holds four at most: the one main move, Düzelt, Yanlış and Daha (Eski, taşı and
  // Düzeltici'ye anlat). It stands on solid ground to the panel's edge (its padding is undone).
  const footBox =
    "sticky -bottom-pad z-10 -mb-pad flex flex-wrap items-center gap-2 border-t border-grey-2 bg-night pt-3 pb-pad";
  const tall = (main: boolean) => button(main).replace("h-7", "h-8").replace("px-2.5", "px-3");
  const foot =
    removed && lastUndoable !== null && !archived && !editing ? (
      <div className={footBox}>
        <Button kind="main" label={ACT_WORDS.undo} loading={actor.busy} onPress={undoLast} />
        <span className="text-num text-grey-5">{ACT_WORDS.removedNote}</span>
      </div>
    ) : (
      canTell &&
      !editing && (
        <div className={footBox}>
          {clash !== null && (
            <Button kind="main" label={WORDS.solve} onPress={() => setMiddle({ kind: "clash" })} />
          )}
          {/* An open Bekleyen item decides Onayla and Yanlış: the one move is to open it. */}
          {itemHref !== null && canFix && (
            <Button kind="main" label={ACT_WORDS.openItem} href={itemHref} />
          )}
          {canConfirm && clash === null && itemHref === null && (
            <Button kind="main" label={ACT_WORDS.confirm} loading={actor.busy} onPress={confirm} />
          )}
          {canFix && (
            <button
              ref={fixButton}
              type="button"
              aria-keyshortcuts="E"
              onClick={() => setFixing(true)}
              // Plain always: once Onayla is gone nothing waits on the reader, so nothing is filled.
              className={tall(false)}
            >
              {WORDS.fix}
            </button>
          )}
          {canFix && clash === null && itemHref === null && (
            <Button kind="quiet" label={ACT_WORDS.wrong} onPress={wrong} />
          )}
          {canFix ? (
            <Menu
              label={ACT_WORDS.more}
              items={[
                { label: ACT_WORDS.old, onPick: () => setActing("close") },
                { label: ACT_WORDS.move, onPick: () => setActing("move") },
                { label: TELL.open, onPick: () => setTelling(true), divider: true },
              ]}
            />
          ) : (
            <button
              ref={tellButton}
              type="button"
              onClick={() => setTelling(true)}
              className={tall(clash === null)}
            >
              {TELL.open}
            </button>
          )}
        </div>
      )
    );

  return (
    <div ref={root} className="grid gap-4">
      <h3 className="sr-only">{claim.short}</h3>
      {run !== null && step !== null && (
        <RunBar step={step} onGo={goTo} onLeave={() => runs.leave(panel)} />
      )}
      {(topicLink || (run === null && step !== null && step.of > 1)) && (
        <div className="flex min-h-8 items-center gap-2">
          {topicLink && claim.about != null && (
            <button
              type="button"
              aria-label={`${WORDS.about}: ${claim.about.name}`}
              onClick={() =>
                panel.open("thing", {
                  slug,
                  id: (claim.about as { id: string }).id,
                  name: (claim.about as { name: string }).name,
                })
              }
              className="group inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-name text-grey-6 hover:text-paper"
            >
              <span className="truncate">{claim.about.name}</span>
              <Icon name="go" size={14} />
            </button>
          )}
          {run === null && step !== null && step.of > 1 && (
            <nav
              aria-label={
                topic?.claims_next == null
                  ? WORDS.stepLabel(step.at, step.of)
                  : WORDS.stepLabelOpen(step.at)
              }
              className="ml-auto flex flex-none items-center gap-1"
            >
              {step.prev !== null && (
                <Button
                  kind="icon"
                  size="S"
                  icon="back"
                  label={WORDS.prev}
                  onPress={() => goTo(step.prev)}
                />
              )}
              <span className="num px-1 text-num text-grey-5">
                {topic?.claims_next == null ? WORDS.stepWords(step.at, step.of) : step.at}
              </span>
              {step.next !== null && (
                <Button
                  kind="icon"
                  size="S"
                  icon="go"
                  label={WORDS.next}
                  onPress={() => goTo(step.next)}
                />
              )}
            </nav>
          )}
        </div>
      )}

      {fixing ? (
        <FixForm
          slug={slug}
          claim={claim}
          onCancel={() => {
            refocus.current = true;
            setFixing(false);
          }}
          onDone={(next) => {
            setFixing(false);
            panel.open("fact", { slug, id: next, replaces: claim.id });
          }}
        />
      ) : (
        <Cut text={readDates(claim.body)} className="text-head leading-[1.6] text-paper" />
      )}

      {telling && (
        <TellForm
          slug={slug}
          area={claim.section_code}
          claimId={claim.id}
          claimWaiting={claim.state === "proposed"}
          onCancel={() => {
            refocusTell.current = true;
            setTelling(false);
          }}
        />
      )}

      {acting !== null && (
        <ActForm
          mode={acting}
          slug={slug}
          claim={claim}
          rests={rests}
          busy={actor.busy}
          error={actor.error}
          onCancel={() => {
            actor.clearError();
            refocus.current = true;
            setActing(null);
          }}
          onSend={async (body) => {
            if (await actor.send(body)) setActing(null);
          }}
        />
      )}
      {fixing && <Touch rests={rests} />}

      {actor.done !== null && acting === null && (
        <p role="status" className="flex flex-wrap items-center gap-3 text-name text-paper">
          {ACT_WORDS.doneSay(actLine(actor.done))}
          {topUndo && (
            <Button
              kind="quiet"
              size="S"
              label={ACT_WORDS.undo}
              loading={actor.busy}
              onPress={undoLast}
            />
          )}
        </p>
      )}
      {actor.error !== null && acting === null && !ownConfirm && (
        <p role="alert" className="text-name text-paper">
          {actor.error}
        </p>
      )}
      {toItem !== null && itemHref !== null && canFix && (
        <p className="flex items-start gap-2.5 text-name text-paper">
          <span className="mt-1.5">
            <NeedsMark />
          </span>
          {ACT_WORDS.inQueue}
        </p>
      )}

      {marks && (
        <ul aria-label="İşaretler" className="flex flex-wrap items-center gap-2">
          {clash !== null && (
            <li className="lbl-plain inline-flex h-6 items-center gap-1.5 border border-grey-3 px-2 text-paper">
              <NeedsMark />
              {WORDS.clashing}
            </li>
          )}
          {state !== undefined && (
            <li className="lbl-plain inline-flex h-6 items-center border border-grey-3 px-2 text-paper">
              {state}
            </li>
          )}
          {spans !== undefined && (
            <li className="lbl-plain inline-flex h-6 items-center border border-grey-2 px-2 text-grey-6">
              {WORDS.personalMark}
            </li>
          )}
          {claim.marks > 0 && (
            <li className="num text-num text-grey-5">{WORDS.marks(claim.marks)}</li>
          )}
        </ul>
      )}

      {clash !== null && (
        <section aria-label={WORDS.clashWith}>
          {/* The whole block opens the clash window; the foot holds the one Çelişkiyi çöz. */}
          <button
            type="button"
            disabled={archived}
            onClick={() => setMiddle({ kind: "clash" })}
            className="group grid w-full disabled:cursor-default cursor-pointer gap-2 border border-grey-3 p-4 text-left hover:bg-grey-1"
          >
            <span className="flex items-center justify-between gap-2">
              <span className={label}>{WORDS.clashWith}</span>
              <Icon name="go" className="text-grey-5 group-hover:text-paper" />
            </span>
            {other !== undefined && (
              <>
                <span className="line-clamp-3 text-name leading-normal text-paper">
                  {readDates(other.body)}
                </span>
                {other.source !== null && (
                  <span className="text-num text-grey-5">
                    {[other.source.title, otherDoc?.doc_date ? dayWords(otherDoc.doc_date) : null]
                      .filter((x) => x !== null)
                      .join(" · ")}
                  </span>
                )}
              </>
            )}
          </button>
        </section>
      )}

      <Block name={WORDS.trust}>
        <Trust
          trust={claim.trust}
          edited={edited}
          replacing={older !== null}
          why={confirmedBy !== null ? confirmedBy : trustWhy(claim, edited, older !== null)}
        />
      </Block>

      {hasProof && (
        <Block name={WORDS.proof}>
          {source !== null && (
            <button
              type="button"
              onClick={() => setMiddle({ kind: "source", id: source.id })}
              className="group flex w-full cursor-pointer items-center gap-3 border border-grey-2 px-3 py-2 text-left hover:bg-grey-1"
            >
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="break-words text-name">{source.title}</span>
                <span className="num text-num text-grey-5">
                  {[
                    passage?.page != null ? WORDS.page(passage.page, passage.page_last) : null,
                    docDay,
                    KIND_WORDS[source.kind],
                  ]
                    .filter((x) => x !== null)
                    .join(" · ")}
                </span>
              </span>
              <Icon name="go" className="text-grey-5 group-hover:text-paper" />
            </button>
          )}
          {at !== null ? (
            <MarkedText
              text={lines}
              quote={at}
              pii={spans}
              className="text-name leading-[1.6] text-grey-6"
            />
          ) : (
            <>
              {quote !== "" && (
                <blockquote className="border-l-2 border-grey-4 pl-3.5">
                  <Cut text={quote} className="text-name leading-[1.6] text-paper" />
                </blockquote>
              )}
              {around !== null && (
                <div className="grid gap-1">
                  <span className={label}>{WORDS.around}</span>
                  <Cut
                    text={around}
                    spans={spans}
                    className="text-name leading-normal text-grey-6"
                  />
                </div>
              )}
            </>
          )}
        </Block>
      )}

      {hasWhen && (
        <Block name={WORDS.when}>
          <dl className="grid gap-2 text-name">
            {(claim.true_from !== null || claim.true_to !== null) && (
              <div className="grid gap-0.5">
                <dt className={label}>{WORDS.trueDuring}</dt>
                <dd className="num text-grey-6">{period(claim.true_from, claim.true_to)}</dd>
              </div>
            )}
            {learned !== null && (
              <div className="grid gap-0.5">
                <dt className={label}>{WORDS.learned}</dt>
                <dd className="num text-grey-6">{learned}</dd>
              </div>
            )}
          </dl>
        </Block>
      )}

      <Rests rests={rests} onFact={(to) => panel.open("fact", { slug, id: to })} />

      {hasHistory && (
        <Block name={WORDS.history}>
          <ul className="grid gap-1 text-name text-grey-6">
            <ActList
              acts={acts ?? []}
              busy={actor.busy}
              archived={archived}
              onUndo={(act) => void actor.undo(act)}
              me={me?.person.id ?? null}
              undoShownFor={topUndo ? (actor.done?.id ?? null) : null}
            />
            {edited && (
              <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-paper">
                  {claim.mine === true ? WORDS.handMadeYou : WORDS.handMade}
                </span>
                {learned !== null && <span className="num text-num text-grey-5">{learned}</span>}
              </li>
            )}
            {older !== null && (
              <li>
                <button
                  type="button"
                  onClick={() => panel.open("fact", { slug, id: older })}
                  className="cursor-pointer underline hover:text-paper"
                >
                  {WORDS.old}
                </button>
              </li>
            )}
            {claim.replaced_by != null && (
              <li>
                {WORDS.replaced}{" "}
                <button
                  type="button"
                  onClick={() => panel.open("fact", { slug, id: claim.replaced_by as string })}
                  className="cursor-pointer underline hover:text-paper"
                >
                  {WORDS.newer}
                </button>
              </li>
            )}
          </ul>
        </Block>
      )}

      {spans !== undefined && (
        <Block name={WORDS.whoSees}>
          <p className="text-name text-grey-6">{WORDS.personal}</p>
        </Block>
      )}

      {/* While the step stands it takes the foot's place, at the bottom. */}
      {ownConfirm ? (
        <ConfirmOwn
          slug={slug}
          claim={claim}
          older={older}
          busy={actor.busy}
          error={actor.error}
          onConfirm={async () => {
            if (await actor.send({ act: "confirm" })) setConfirming(false);
          }}
          onCancel={() => {
            actor.clearError();
            refocus.current = true;
            setConfirming(false);
          }}
        />
      ) : (
        foot
      )}

      {middle?.kind === "source" && (
        <SourceWindow
          slug={slug}
          id={middle.id}
          quote={quote}
          factId={claim.id}
          onClose={closeMiddle}
          onFact={(to) => {
            setMiddle(null);
            if (to !== claim.id) panel.open("fact", { slug, id: to });
          }}
        />
      )}
      {middle?.kind === "clash" && clash !== null && (
        <ClashWindow
          slug={slug}
          line={clash.line}
          topic={claim.about?.name ?? null}
          onClose={closeMiddle}
          onSource={(record) => setMiddle({ kind: "source", id: record })}
        />
      )}
    </div>
  );
}
