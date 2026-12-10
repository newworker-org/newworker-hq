// The sheet of one bilgi: the words, when it was true, how far it is trusted, and the exact
// source lines it stands on. The one main action is Düzelt (the fix by hand). GET claims/:id (C3).

import { isClosedLife } from "@hq/contracts";
import { useEffect, useRef, useState } from "react";
import { brainQuery, claimQuery, useAsked } from "../api/queries.js";
import { KIND_WORDS } from "../ask/format.js";
import { TellForm } from "../changes/TellForm.js";
import { TELL } from "../changes/words.js";
import { usePanel } from "../shell/panel.js";
import { button } from "../ui/bits.js";
import { readDates } from "../ui/read-dates.js";
import { FixForm } from "./FixForm.js";
import { Cut, label, TrustMark, tidy, Waiting } from "./parts.js";
import { period, STATE_WORD, TRUST_WORD, VERDICT_WORD, WORDS } from "./words.js";

export function FactSheet({
  slug,
  id,
  replaces,
}: {
  slug: string;
  id: string;
  /** Set when this bilgi was just written by a fix: the one it replaced. */
  replaces?: string;
}) {
  const panel = usePanel();
  const asked = useAsked(claimQuery(slug, id));
  const shown = useAsked(brainQuery(slug)).data;
  const archived = shown !== undefined && isClosedLife(shown.brain.life);
  const [fixing, setFixing] = useState(false);
  const [telling, setTelling] = useState(false);
  const claim = asked.data?.claim;
  // Focus goes back to Düzelt, the button that opened the form, when the form is let go of by
  // Vazgeç, Esc or Kaydet (a fix opens the new bilgi, whose own Düzelt takes it). Without this
  // the focus would fall to the page and the next Esc would close the whole panel.
  const fixButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(replaces !== undefined);
  // The same for Düzelt: söyle: when its form is let go of, the focus goes back to its button.
  const tellButton = useRef<HTMLButtonElement>(null);
  const refocusTell = useRef(false);
  const ready = claim !== undefined;
  useEffect(() => {
    if (ready && !fixing && refocus.current) {
      refocus.current = false;
      fixButton.current?.focus();
    }
  }, [ready, fixing]);
  useEffect(() => {
    if (ready && !telling && refocusTell.current) {
      refocusTell.current = false;
      tellButton.current?.focus();
    }
  }, [ready, telling]);
  if (claim === undefined) return <Waiting asked={asked} />;

  // A bilgi a person wrote by a fix is theirs, not "Onaysız": the read says it (`origin`), so a reload
  // shows the same. `replaces` (the prop) covers the moment right after Kaydet.
  const edited = claim.origin === "hand" || replaces !== undefined;
  const trustWord = edited ? WORDS.edited : TRUST_WORD[claim.trust];
  const older = claim.replaces ?? replaces ?? null;
  const state = STATE_WORD[claim.state];
  const { passage, source } = claim;
  const spans = passage?.pii !== undefined && passage.pii.length > 0 ? passage.pii : undefined;
  const quote = tidy(claim.quote ?? "");
  // The text around the quote. The spans count into the body, so a passage with a span is shown by
  // its body, as read. Text that only repeats the quote or the record's name is not drawn.
  const context =
    passage === null
      ? ""
      : spans === undefined
        ? tidy(passage.context ?? passage.body)
        : passage.body;
  const around =
    context === "" ||
    (spans === undefined && (context === quote || context === tidy(source?.title ?? "")))
      ? null
      : context;
  const canFix = claim.state === "live" && !archived;
  // A fact still waiting in Bekleyen can be told to the Düzeltici too (not fixed by hand: that needs a live one).
  const canTell = (claim.state === "live" || claim.state === "proposed") && !archived;

  return (
    <div className="grid gap-4">
      <h3 className="sr-only">{claim.short}</h3>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-num text-grey-5">
        <span className="inline-flex items-center gap-1.5 text-grey-6">
          <TrustMark trust={claim.trust} word={trustWord === WORDS.edited ? "" : undefined} />
          {trustWord}
        </span>
        {state !== undefined && <b className="font-medium text-paper">{state}</b>}
        {older !== null && (
          <button
            type="button"
            onClick={() => panel.open("fact", { slug, id: older })}
            className="cursor-pointer underline hover:text-paper"
          >
            {WORDS.old}
          </button>
        )}
        {claim.replaced_by != null && (
          <span>
            {WORDS.replaced}{" "}
            <button
              type="button"
              onClick={() => panel.open("fact", { slug, id: claim.replaced_by as string })}
              className="cursor-pointer underline hover:text-paper"
            >
              {WORDS.newer}
            </button>
          </span>
        )}
        {claim.about != null && (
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
            className="cursor-pointer underline hover:text-paper"
          >
            {claim.about.name}
          </button>
        )}
      </div>

      <Cut text={readDates(claim.body)} className="text-head leading-[1.6] text-paper" />

      <dl className="grid gap-2 border-t border-grey-2 pt-3 text-name">
        <div className="grid gap-0.5">
          <dt className={label}>{WORDS.trueDuring}</dt>
          <dd className="num text-grey-6">{period(claim.true_from, claim.true_to)}</dd>
        </div>
        {claim.check_verdict !== null &&
          !(claim.check_verdict === "holds" && claim.trust === "checked") && (
            <div className="text-grey-6">{VERDICT_WORD[claim.check_verdict]}</div>
          )}
        {claim.marks > 0 && <div className="num text-grey-5">{WORDS.marks(claim.marks)}</div>}
      </dl>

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
      ) : telling ? (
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
      ) : (
        canTell && (
          <div className="flex flex-wrap gap-2">
            {canFix && (
              <button
                ref={fixButton}
                type="button"
                onClick={() => setFixing(true)}
                className={button(true)}
              >
                {WORDS.fix}
              </button>
            )}
            <button
              ref={tellButton}
              type="button"
              onClick={() => setTelling(true)}
              className={canFix ? button() : button(true)}
            >
              {TELL.open}
            </button>
          </div>
        )
      )}

      <section aria-label={WORDS.source} className="grid gap-2 border-t border-grey-2 pt-3">
        <h4 className={label}>{WORDS.source}</h4>
        {(source !== null || quote !== "") && (
          <div className="grid gap-1">
            {source !== null && (
              <button
                type="button"
                onClick={() => panel.open("source", { slug, id: source.id })}
                className="flex w-full cursor-pointer items-baseline gap-2.5 text-left text-name hover:underline"
              >
                <span className="min-w-0 flex-1 break-words">{source.title}</span>
                <span className="text-num text-grey-5">{KIND_WORDS[source.kind]}</span>
              </button>
            )}
            {quote !== "" && (
              <blockquote className="border-l-2 border-grey-4 pl-3.5">
                <Cut text={quote} className="text-name leading-[1.6] text-paper" />
              </blockquote>
            )}
          </div>
        )}
        {passage !== null && (around !== null || passage.page !== null) && (
          <div className="grid gap-1">
            {passage.page !== null && (
              <span className="num text-grey-5">{WORDS.page(passage.page, passage.page_last)}</span>
            )}
            {around !== null && (
              <>
                <span className={label}>{WORDS.around}</span>
                <Cut text={around} spans={spans} className="text-name leading-normal text-grey-6" />
                {spans !== undefined && <p className="text-num text-grey-5">{WORDS.personal}</p>}
              </>
            )}
          </div>
        )}
        {passage === null && quote === "" && (
          <p className="text-name text-grey-6">{WORDS.noPassage}</p>
        )}
      </section>
    </div>
  );
}
