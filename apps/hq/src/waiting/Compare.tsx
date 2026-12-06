// The two sides of a clash: the new bilgi beside the old one, each with when it was true, its file and
// the file's date. Read with what the service gives today: the new fact's sheet and the files' sheets.
// The older fact's own words wait for contract need 1 (`other_claim_ids` on a queue line).

import { useQueries, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { claimQuery, clashGroupQuery, recordQuery } from "../api/queries.js";
import { dayWords, period } from "../sheets/words.js";
import { usePanel } from "../shell/panel.js";
import { button } from "../ui/bits.js";
import type { ClashGroupData, QueueLine } from "./types.js";
import { W } from "./words.js";

export type FileRef = { id: string; title: string };

/**
 * The older facts a clash line stands against, as ids. Contract need 1: the field is not in the contract's
 * parse yet, so today this is always []. When it lands the compare view fills with no other change.
 */
export const olderIdsOf = (line: QueueLine): string[] =>
  (line as QueueLine & { other_claim_ids?: string[] }).other_claim_ids ?? [];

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
        <p className="line-clamp-3 leading-normal">{claim.body}</p>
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
              <p className="line-clamp-3 leading-normal">{olderClaim.body}</p>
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
 * The two files of a single clash line: the new one is its fact's source, the old one is the group's
 * other record. No group (both facts in one file): no old file is named.
 */
export function useClashFiles(slug: string | null, line: QueueLine, wanted = true) {
  const claimId = claimIdOf(line);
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
 * What a group's example pairs say about its two files. `pending`: a fact is still being read (the
 * buttons wait). `mixed`: the new facts come from both files, so the buttons keep the plain words.
 */
export function useExampleFiles(
  slug: string,
  data: ClashGroupData | undefined,
  lines: QueueLine[],
) {
  const reads = useQueries({
    queries: lines.map((l) => claimQuery(slug, claimIdOf(l))),
  });
  const pending = reads.some((r) => r.isPending);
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
