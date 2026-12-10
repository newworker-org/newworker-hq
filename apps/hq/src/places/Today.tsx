// Bugün at the HQ (/today): what waits for the person, across every Brain, as cards. At most four,
// then "N daha", which opens the whole list (Bekleyen) on the same address with ?hepsi=1. A card is
// decided in place with the one fixed form; its decision is held with "Geri al" first (waiting/hold.ts).
// A clash card opens its two sides (Compare) in the middle of the screen.

import { Dialog } from "@base-ui/react/dialog";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { queueQuery } from "../api/queries.js";
import { button, H1, middle, useTitle } from "../ui/bits.js";
import { LAYER } from "../ui/layers.js";
import { Button } from "../ui/parts/Button.js";
import { look } from "../ui/parts/state.js";
import { Failed, Loading } from "../ui/states.js";
import { Bekleyen } from "../waiting/Bekleyen.js";
import { Compare, useClashFiles, useOrientedLine } from "../waiting/Compare.js";
import { HoldStrip } from "../waiting/HoldStrip.js";
import { ItemBody, NeedsMark, useDecisionOutcome } from "../waiting/Item.js";
import type { QueueLine } from "../waiting/types.js";
import { heading, KIND_WORD, parts, W } from "../waiting/words.js";

/** How many cards Bugün shows before "N daha". */
export const CARDS = 4;
const READ = { limit: 50 };

const kindWord = (line: QueueLine) => (line.kind === "match" ? "Eşleşme" : KIND_WORD(line.kind));

/** A clash's two sides, in a window in the middle of the screen. Esc and Kapat close it. */
function CompareWindow({ line, onClose }: { line: QueueLine; onClose: () => void }) {
  const slug = line.brain?.slug ?? null;
  const turned = useOrientedLine(slug, line);
  const sides = useClashFiles(slug, line, !turned.pending, turned.newId);
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Popup
          aria-label={parts(line).headline}
          className={`fixed top-1/2 left-1/2 grid max-h-[calc(100vh-96px)] w-[720px] max-w-[calc(100vw-48px)] -translate-1/2 gap-4 overflow-y-auto border border-grey-3 bg-night p-6 outline-none ${LAYER.dialog} ${look.closing}`}
        >
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-head font-medium">{parts(line).headline}</Dialog.Title>
            <Button kind="icon" icon="close" label="Kapat" keys="Esc" onPress={onClose} />
          </div>
          {slug !== null && (
            <Compare
              slug={slug}
              newClaimId={turned.newId}
              olderClaimIds={turned.olderIds}
              oldFile={sides.oldFile}
            />
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** One waiting thing: its kind, its Brain, its sentence and what it takes today. */
function WaitCard({
  line,
  onGone,
}: {
  line: QueueLine;
  onGone: (id: string, notice?: string) => void;
}) {
  const key = `item:${line.id}`;
  const hold = useDecisionOutcome(key, { done: (notice) => onGone(line.id, notice) });
  const holding = hold !== null && hold.phase !== "failed";
  const [comparing, setComparing] = useState(false);
  const clash = line.kind === "clash" && line.points_at?.type === "claim" && line.brain !== null;
  return (
    <li
      data-card={line.id}
      className="flex w-[320px] flex-none flex-col gap-3 border border-grey-2 bg-night p-3"
    >
      <p className="flex min-w-0 items-center gap-2">
        {holding ? <i aria-hidden="true" className="block size-square flex-none" /> : <NeedsMark />}
        <span className="lbl flex-none">{kindWord(line)}</span>
        <span className="num truncate text-grey-5">{line.brain?.name}</span>
      </p>
      <p className="line-clamp-3 leading-normal">{parts(line).headline}</p>
      {holding ? (
        <HoldStrip holdKey={key} hold={hold} />
      ) : (
        clash && (
          <div>
            <Button size="S" label="Karşılaştır" onPress={() => setComparing(true)} />
          </div>
        )
      )}
      {/* A held card's form is shut by its class, not taken away: what was typed stays. */}
      <div className={holding ? "hidden" : ""}>
        <ItemBody line={line} withFact={false} />
      </div>
      {comparing && <CompareWindow line={line} onClose={() => setComparing(false)} />}
    </li>
  );
}

function Cards() {
  useTitle("Bugün");
  const read = useQuery(queueQuery(READ));
  // Cards decided on this visit: they leave at once and stay out until the queue is read again.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const items = read.data?.items ?? [];
  const open = items.filter((l) => !gone.has(l.id));
  // One card for a clash group: its other lines wait in the full list.
  const seenGroups = new Set<string>();
  const cards: QueueLine[] = [];
  for (const l of open) {
    if (cards.length === CARDS) break;
    if (l.group_id) {
      if (seenGroups.has(l.group_id)) continue;
      seenGroups.add(l.group_id);
    }
    cards.push(l);
  }
  const goneHere = items.length - open.length;
  const total =
    read.data?.total !== undefined ? Math.max(0, read.data.total - goneHere) : undefined;
  const count = total ?? open.length;
  const rest = Math.max(0, count - cards.length);
  const more = total === undefined && read.data?.next != null;

  return (
    <div data-middle="" className={`${middle} grid gap-gutter px-gutter pt-4 pb-12 desk:pt-gutter`}>
      <div className="grid gap-2">
        <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">Bugün</H1>
        {read.data && (
          <p className="leading-normal text-grey-6">
            {count === 0 ? W.empty : heading(open.length, more, total)}
          </p>
        )}
        {notice !== null && (
          <p role="status" className="leading-normal text-grey-6">
            {notice}
          </p>
        )}
      </div>
      {read.isError && !read.data ? (
        <Failed
          what="Liste okunamadı."
          onRetry={() => void read.refetch()}
          retrying={read.isFetching}
        />
      ) : !read.data ? (
        <Loading />
      ) : cards.length === 0 ? null : (
        <section aria-labelledby="today-waiting" className="grid gap-3">
          <h2
            id="today-waiting"
            className="flex items-baseline gap-2 border-b border-grey-2 pb-2 text-grey-5"
          >
            <span className="lbl">{W.list}</span>
            <span className="num">{count.toLocaleString("tr-TR")}</span>
          </h2>
          <ul aria-label={W.list} className="flex flex-wrap gap-gutter">
            {cards.map((line) => (
              <WaitCard
                key={line.id}
                line={line}
                onGone={(id, said) => {
                  setNotice(said ?? null);
                  setGone((g) => new Set([...g, id]));
                }}
              />
            ))}
          </ul>
          {(rest > 0 || more) && (
            <div>
              <Link to="/today" search={{ hepsi: 1 }} className={button()}>
                {more
                  ? `${rest.toLocaleString("tr-TR")}+ daha`
                  : `${rest.toLocaleString("tr-TR")} daha`}
              </Link>
            </div>
          )}
        </section>
      )}
    </div>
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
