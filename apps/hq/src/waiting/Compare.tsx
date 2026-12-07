// The two sides of a clash: the new bilgi beside the old one, each with when it was true, its file and
// the file's date. Read with what the service gives today: the new fact's sheet and the files' sheets.
// The older fact is the first of the line's `other_claim_ids`.

import { useQueries, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { claimQuery, clashGroupQuery, recordQuery } from "../api/queries.js";
import { dayWords, period } from "../sheets/words.js";
import { usePanel } from "../shell/panel.js";
import { button } from "../ui/bits.js";
import { readDates } from "../ui/read-dates.js";
import type { ClashGroupData, QueueLine } from "./types.js";
import { W } from "./words.js";

export type FileRef = { id: string; title: string };

/** The older facts a clash line stands against, as ids. */
export const olderIdsOf = (line: QueueLine): string[] => line.other_claim_ids ?? [];

const claimIdOf = (line: QueueLine): string =>
  line.points_at?.type === "claim" ? line.points_at.id : "";

/** A file's date as the sheets write a day, "tarihsiz" when it has none. */
function FileDate({ slug, id }: { slug: string; id: string }) {
  const read = useQuery(recordQuery(slug, id));
  if (read.isError) return <>{W.dateUnread}</>;
  if (!read.data) return <>…</>;
  const day = read.data.record.doc_date;
  return <>{day ? dayWords(day) : W.noDate}</>;
}

function Side({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section
      aria-label={name}
      className="grid min-w-0 content-start gap-2 border border-grey-3 p-3"
    >
      <span className="lbl text-grey-5">{name}</span>
      {children}
    </section>
  );
}

export function Compare({
  slug,
  newClaimId,
  olderClaimIds,
  oldFile,
}: {
  slug: string;
  newClaimId: string;
  olderClaimIds: string[];
  oldFile: FileRef | null;
}) {
  const panel = usePanel();
  const read = useQuery(claimQuery(slug, newClaimId));
  const olderId = olderClaimIds[0] ?? "";
  const older = useQuery({ ...claimQuery(slug, olderId), enabled: olderId !== "" });
  if (read.isError) return <p className="text-grey-6">{W.readFailed}</p>;
  const claim = read.data?.claim;
  if (!claim) return <p className="text-grey-6">{W.reading}</p>;
  const olderClaim = older.data?.claim;
  // The old file: the group's other record, else the file the older fact stands on.
  const oldRef: FileRef | null = oldFile ?? olderClaim?.source ?? null;
  const extra = Math.max(0, olderClaimIds.length - 1);

  return (
    <div className="grid min-w-0 gap-3 desk:grid-cols-2">
      <Side name={W.newName}>
        <p className="line-clamp-3 leading-normal">{readDates(claim.body)}</p>
        <p className="num text-grey-5">
          {W.validFor}: {period(claim.true_from, claim.true_to)}
        </p>
        {claim.source && (
          <>
            <p className="num text-grey-5">
              {claim.source.title} · <FileDate slug={slug} id={claim.source.id} />
            </p>
            <div>
              <button
                type="button"
                className={button()}
                onClick={() => {
                  if (claim.source) panel.open("source", { slug, id: claim.source.id });
                }}
              >
                {W.openSource}
              </button>
            </div>
          </>
        )}
      </Side>
      <Side name={W.oldName}>
        {olderId !== "" ? (
          older.isError ? (
            <p className="text-grey-6">{W.readFailed}</p>
          ) : olderClaim ? (
            <>
              <p className="line-clamp-3 leading-normal">{readDates(olderClaim.body)}</p>
              <p className="num text-grey-5">
                {W.validFor}: {period(olderClaim.true_from, olderClaim.true_to)}
              </p>
              {extra > 0 && <p className="num text-grey-5">{W.moreOlder(extra)}</p>}
            </>
          ) : (
            <p className="text-grey-6">{W.reading}</p>
          )
        ) : (
          oldRef && <p className="leading-normal text-grey-6">{W.oldUnknown}</p>
        )}
        {oldRef && (
          <>
            <p className="num text-grey-5">
              {oldRef.title} · <FileDate slug={slug} id={oldRef.id} />
            </p>
            <div>
              <button
                type="button"
                className={button()}
                onClick={() => panel.open("source", { slug, id: oldRef.id })}
              >
                {olderId !== "" ? W.openSource : W.openOlder}
              </button>
            </div>
          </>
        )}
        {!oldRef && olderId === "" && <p className="leading-normal text-grey-6">{W.oldUnknown}</p>}
      </Side>
    </div>
  );
}

/**
 * The two files of a single clash line: the new one is the source of the new fact (`newClaimId`, the line's own
 * unless the files' dates turn it round), the old one is the group's other record. No group (both facts in one
 * file): no old file is named.
 */
export function useClashFiles(
  slug: string | null,
  line: QueueLine,
  wanted = true,
  newClaimId: string = claimIdOf(line),
) {
  const claimId = newClaimId;
  const on = wanted && slug !== null && line.kind === "clash" && claimId !== "";
  const claim = useQuery({ ...claimQuery(slug ?? "", claimId), enabled: on });
  const group = useQuery({
    ...clashGroupQuery(slug ?? "", line.group_id ?? ""),
    enabled: wanted && slug !== null && line.group_id != null,
  });
  const newFile = claim.data?.claim.source ?? null;
  const oldFile = newFile ? (otherRecord(group.data, newFile.id) ?? null) : null;
  return {
    newFile,
    oldFile,
    files: newFile && oldFile ? { old: oldFile.title, new: newFile.title } : undefined,
  };
}

const otherRecord = (data: ClashGroupData | undefined, newId: string): FileRef | undefined =>
  data?.group.records.find((r) => r.id !== newId);

/**
 * A single clash line's sides, by the files' dates as the service decides it (data/queue.ts, `orient`): the newest
 * file among the line's own fact and its older facts is new; with a date missing or equal the line's own way holds.
 */
export function useOrientedLine(slug: string | null, line: QueueLine, wanted = true) {
  const own = claimIdOf(line);
  const older = olderIdsOf(line);
  const on = wanted && slug !== null && line.kind === "clash" && own !== "" && older.length > 0;
  const { pairs, pending } = useOrientedPairs(slug ?? "", on ? [line] : [], 1);
  const pair = pairs[0];
  return pair
    ? { newId: pair.newId, olderIds: pair.olderIds, pending }
    : { newId: own, olderIds: older, pending };
}

/** One clash of two facts: the newer source on the new side, whichever way round the item was written. */
export type Pair = { newId: string; olderIds: string[] };

/**
 * The service's rule (data/queue.ts, `orient`): an older fact is new only when its file is dated after the own fact's
 * (both dates known); among several the newest, then the first listed; else the own fact stays new.
 */
export function newestOf(own: string, older: string[], dayOf: (id: string) => string | null): Pair {
  const mine = dayOf(own);
  let top: string | null = null;
  let best: string | null = mine;
  for (const id of older) {
    const d = dayOf(id);
    if (mine !== null && d !== null && best !== null && d > best) {
      top = id;
      best = d;
    }
  }
  return top === null
    ? { newId: own, olderIds: older }
    : { newId: top, olderIds: [own, ...older.filter((id) => id !== top)] };
}

/**
 * The example pairs of a group. A pair of facts is one clash whichever fact the item was written for, and the
 * fact whose file is the newer (by the file's date) stands on the new side; with no dates the item's own way holds.
 */
export function useOrientedPairs(slug: string, lines: QueueLine[], max = 3) {
  const seen = new Set<string>();
  const raw: { x: string; rest: string[] }[] = [];
  for (const l of lines) {
    const x = claimIdOf(l);
    if (x === "") continue;
    const older = olderIdsOf(l);
    const key = [x, older[0] ?? ""].sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    raw.push({ x, rest: older });
    if (raw.length >= max) break;
  }
  const ids = [...new Set(raw.flatMap((r) => [r.x, ...r.rest]))];
  const claims = useQueries({ queries: ids.map((id) => claimQuery(slug, id)) });
  const sourceOf = new Map<string, string>();
  ids.forEach((id, i) => {
    const src = claims[i]?.data?.claim.source;
    if (src) sourceOf.set(id, src.id);
  });
  const recIds = [...new Set(sourceOf.values())];
  const recs = useQueries({ queries: recIds.map((id) => recordQuery(slug, id)) });
  const dayOf = (claimId: string): string | null => {
    const rec = sourceOf.get(claimId);
    return rec === undefined ? null : (recs[recIds.indexOf(rec)]?.data?.record.doc_date ?? null);
  };
  const pairs: Pair[] = raw.map(({ x, rest }) => newestOf(x, rest, dayOf));
  const pending = claims.some((r) => r.isPending) || recs.some((r) => r.isPending);
  return { pairs, pending };
}

/**
 * What a group's example pairs say about its two files. `pending`: a fact is still being read (the
 * buttons wait). `mixed`: the new facts come from both files, so the buttons keep the plain words.
 */
export function useExampleFiles(
  slug: string,
  data: ClashGroupData | undefined,
  newIds: string[],
  waiting = false,
) {
  const reads = useQueries({
    queries: newIds.map((id) => claimQuery(slug, id)),
  });
  const pending = waiting || reads.some((r) => r.isPending);
  const sources = new Map<string, FileRef>();
  for (const r of reads) {
    const s = r.data?.claim.source;
    if (s) sources.set(s.id, s);
  }
  const mixed = sources.size > 1;
  const only = sources.size === 1 ? [...sources.values()][0] : undefined;
  const oldFile = only ? otherRecord(data, only.id) : undefined;
  return {
    pending,
    mixed,
    newFile: only && oldFile ? only : null,
    oldFile: oldFile ?? null,
    files: only && oldFile ? { old: oldFile.title, new: only.title } : undefined,
    readOf: (i: number) => reads[i]?.data?.claim,
  };
}

export { claimIdOf, FileDate };
