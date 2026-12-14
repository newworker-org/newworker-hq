// One waiting line as a card with its fixed form: the job page shows the line its step waits on. Held with "Geri al"
// first (waiting/hold.ts). A clash opens in the middle (sheets/ClashWindow.tsx). Bugün itself is today/Queue.tsx (F10).

import { Link } from "@tanstack/react-router";
import { useCallback, useState } from "react";
import { dayWord } from "../places/historyWords.js";
import { ClashWindow } from "../sheets/ClashWindow.js";
import { SourceWindow } from "../sheets/SourceSheet.js";
import { type PanelKind, usePanel } from "../shell/panel.js";
import { button } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { readDates } from "../ui/read-dates.js";
import { useAskedByMe } from "./DangerCard.js";
import { HoldStrip } from "./HoldStrip.js";
import { ItemBody, isBlindClash, NeedsMark, QuietMark, useDecisionOutcome } from "./Item.js";
import type { ClashGroupData, QueueLine } from "./types.js";
import { age, KIND_WORD, parts, W } from "./words.js";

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
const _NOTICE_MS = 6000;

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
function _GroupCard({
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
