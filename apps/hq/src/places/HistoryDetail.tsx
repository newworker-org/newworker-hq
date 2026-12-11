// What unfolds under a Geçmiş line (plan 4, task G.3): who, when, where; before and after for a setting; the lines a
// change touched; the sources of a decision; the cost for us (only when the reply carries it); and Geri al.
// Geri al reuses the two undo calls the app already has: the change set's and the fact act's. The database writes the
// "undo" line, so after a success the history is asked again.

import type { HistoryEntry } from "@hq/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { refreshAfterChange } from "../changes/after.js";
import { useActs } from "../sheets/acts.js";
import { ACT_WORDS } from "../sheets/words.js";
import { costWord, hhmm } from "../shell/stepLine.js";
import { Button } from "../ui/parts/Button.js";
import { type Colour, Swatch } from "../ui/parts/Swatch.js";
import { workerWord } from "../ui/words.js";
import { dayWord, KIND_WORDS } from "./historyWords.js";

/** The roles that may take an act back. Guests and customers never. */
export const UNDO_ROLES: readonly string[] = ["founder", "engineer"];

const W = {
  undo: "Geri al",
  undoing: "Geri alınıyor",
  done: "Geri alındı.",
  already: "Bu zaten geri alınmış.",
  late: "Geri alma süresi doldu.",
  failed: "Geri alınamadı. Yeniden deneyin.",
  before: "Önce",
  after: "Sonra",
  none: "Yok",
  lines: "Dokunulan bilgi",
  sources: "Kaynaklar",
  cost: "Bize maliyeti",
  model: "Model",
};
const FIELD: Record<string, string> = { name: "Ad", color: "Renk", definition: "Tanım" };

export const whoWord = (e: HistoryEntry) =>
  e.person?.name ?? (e.worker === null ? "Sistem" : workerWord(e.worker));

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const shown = (v: unknown): string =>
  typeof v === "string" && v !== "" ? v : typeof v === "number" ? String(v) : W.none;

/** A colour as the screen draws it: its square and a word; none is the kind's own colour. */
function ColourValue({ v }: { v: unknown }) {
  const n = typeof v === "string" ? Number(v.match(/^data-([1-6])$/)?.[1]) : Number.NaN;
  if (!Number.isInteger(n))
    return <span>{v === null || v === undefined ? "Türün rengi" : shown(v)}</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <Swatch colour={n as Colour} />
      Renk {n}
    </span>
  );
}

/** Before and after of a setting: one row for each of name, colour and definition that differs, beside who and when. */
function BeforeAfter({
  before,
  after,
}: {
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}) {
  const fields = Object.keys(FIELD).filter((k) => shown(before[k]) !== shown(after[k]));
  if (fields.length === 0) return null;
  const value = (k: string, v: unknown) => (k === "color" ? <ColourValue v={v} /> : shown(v));
  return (
    <div
      data-before-after=""
      className="grid grid-cols-[96px_minmax(0,360px)_minmax(0,360px)] gap-x-4 gap-y-1 text-grey-6"
    >
      <span />
      <span className="text-grey-5">{W.before}</span>
      <span className="text-grey-5">{W.after}</span>
      {fields.map((k) => (
        <Fragment key={k}>
          <span className="text-grey-5">{FIELD[k]}</span>
          <span className="break-words">{value(k, before[k])}</span>
          <span className="break-words text-paper">{value(k, after[k])}</span>
        </Fragment>
      ))}
    </div>
  );
}

/** The sources a line carries, as plain words; nothing when it carries none. */
function sourcesOf(detail: Record<string, unknown>): string[] {
  const raw = detail.sources;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((s) =>
      typeof s === "string"
        ? s
        : isRecord(s)
          ? (["title", "name", "url"].map((k) => s[k]).find((v) => typeof v === "string") as
              | string
              | undefined)
          : undefined,
    )
    .filter((s): s is string => s !== undefined && s.trim() !== "")
    .slice(0, 20);
}

function UndoLine({ line }: { line: string }) {
  return (
    <p role="alert" className="text-grey-6">
      {line}
    </p>
  );
}

function ChangeUndo({ slug, id }: { slug: string; id: string }) {
  const queries = useQueryClient();
  const undo = useMutation({
    mutationFn: () => api.undoChange(slug, id),
    onSuccess: () => {
      refreshAfterChange(queries, slug);
      void queries.invalidateQueries({ queryKey: ["history"] });
    },
    onError: () => void queries.invalidateQueries({ queryKey: ["history"] }),
  });
  const code = undo.isError ? failureCode(undo.error) : null;
  const error =
    code === null
      ? null
      : code === "too_late"
        ? W.late
        : code === "already_decided"
          ? W.already
          : W.failed;
  if (undo.isSuccess)
    return (
      <p role="status" className="text-grey-6">
        {W.done}
      </p>
    );
  return (
    <div className="grid justify-start gap-1">
      <Button size="S" label={W.undo} loading={undo.isPending} onPress={() => undo.mutate()} />
      {error !== null && <UndoLine line={error} />}
    </div>
  );
}

function FactUndo({ slug, claim, act }: { slug: string; claim: string; act: string }) {
  const queries = useQueryClient();
  const acts = useActs(slug, claim);
  const [done, setDone] = useState(false);
  if (done)
    return (
      <p role="status" className="text-grey-6">
        {W.done}
      </p>
    );
  const error =
    acts.error === null ? null : acts.error === ACT_WORDS.cannotUndo ? W.already : W.failed;
  return (
    <div className="grid justify-start gap-1">
      <Button
        size="S"
        label={W.undo}
        loading={acts.busy}
        onPress={() =>
          void acts.undo(act).then((ok) => {
            if (ok) setDone(true);
            void queries.invalidateQueries({ queryKey: ["history"] });
          })
        }
      />
      {error !== null && <UndoLine line={error} />}
    </div>
  );
}

/** Whether the line is one a person may take back, and the Brain to do it in. */
function undoable(
  e: HistoryEntry,
  slug: string | null,
  role: string | undefined,
  undone: ReadonlySet<string>,
) {
  if (role === undefined || !UNDO_ROLES.includes(role)) return null;
  const brain = e.brain?.slug ?? slug;
  if (brain === null || e.source_id === null || undone.has(e.source_id)) return null;
  if (e.kind === "change" && e.source === "change_set") return { brain, kind: "change" as const };
  if (e.kind === "fact" && e.source === "claim_act" && typeof e.detail.claim_id === "string")
    return { brain, kind: "fact" as const, claim: e.detail.claim_id };
  return null;
}

export function LineDetail({
  e,
  slug,
  role,
  undone,
}: {
  e: HistoryEntry;
  slug: string | null;
  role: string | undefined;
  /** The ids of the acts the loaded lines show as taken back (an "undo" line with the same source id). */
  undone: ReadonlySet<string>;
}) {
  const { before, after, lines, model } = e.detail;
  const sources = e.kind === "decision" ? sourcesOf(e.detail) : [];
  const back = undoable(e, slug, role, undone);
  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-4 gap-y-1 text-grey-6">
        <dt className="text-grey-5">Kim</dt>
        <dd>{whoWord(e)}</dd>
        <dt className="text-grey-5">Ne zaman</dt>
        <dd className="num">
          {dayWord(e.at)} {hhmm(e.at)}
        </dd>
        <dt className="text-grey-5">Nerede</dt>
        <dd>{e.brain?.name ?? "HQ"}</dd>
        <dt className="text-grey-5">Tür</dt>
        <dd>{KIND_WORDS[e.kind]}</dd>
        {e.kind === "change" && typeof lines === "number" && (
          <>
            <dt className="text-grey-5">{W.lines}</dt>
            <dd className="num">{lines.toLocaleString("tr")}</dd>
          </>
        )}
        {typeof model === "string" && model !== "" && (
          <>
            <dt className="text-grey-5">{W.model}</dt>
            <dd>{model}</dd>
          </>
        )}
        {e.cost_usd !== null && (
          <>
            <dt className="text-grey-5">{W.cost}</dt>
            <dd className="num">{costWord(e.cost_usd)}</dd>
          </>
        )}
      </dl>
      {e.kind === "setting" && isRecord(before) && isRecord(after) && (
        <BeforeAfter before={before} after={after} />
      )}
      {sources.length > 0 && (
        <div className="grid gap-1">
          <span className="text-grey-5">{W.sources}</span>
          <ul className="grid gap-0.5 text-grey-6">
            {sources.map((s, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list of plain words.
              <li key={i} className="break-words">
                {s}
              </li>
            ))}
          </ul>
        </div>
      )}
      {back?.kind === "change" && <ChangeUndo slug={back.brain} id={e.source_id as string} />}
      {back?.kind === "fact" && (
        <FactUndo slug={back.brain} claim={back.claim} act={e.source_id as string} />
      )}
    </div>
  );
}
