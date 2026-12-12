// What unfolds under a Geçmiş line (plan 4, task G.3): who, when, where; before and after for a setting; the lines a
// change touched; the sources of a decision; the cost for us (only when the reply carries it); and Geri al.
// Geri al reuses the undo calls the app already has: the change set's and the fact act's; and, since T8-5c, a merge made
// with "Aynı" on an "Aynı mı?" card (its decision line). The server writes the "undo" line, so after a success the
// history is asked again.

import type { HistoryEntry } from "@hq/contracts";
import { isClosedLife } from "@hq/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import {
  brainQuery,
  changeQuery,
  claimQuery,
  resectionQuery,
  sectionsQuery,
} from "../api/queries.js";
import { subgroupsApi } from "../api/subgroups.js";
import { refreshAfterChange } from "../changes/after.js";
import { canUndo, refusalWord } from "../changes/words.js";
import { actsQuery, useActs } from "../sheets/acts.js";
import { usePanel } from "../shell/panel.js";
import { costWord, hhmm } from "../shell/stepLine.js";
import { Button } from "../ui/parts/Button.js";
import { type Colour, Swatch } from "../ui/parts/Swatch.js";
import { readDates } from "../ui/read-dates.js";
import { workerWord } from "../ui/words.js";
import { dayWord, KIND_WORDS } from "./historyWords.js";
import { refusalWords, wordOf } from "./settings/resectionWords.js";

/** The roles that may take an act back. Guests and customers never. */
export const UNDO_ROLES: readonly string[] = ["founder", "engineer"];

const W = {
  undo: "Geri al",
  undoing: "Geri alınıyor",
  done: "Geri alındı.",
  failed: "Geri alınamadı. Yeniden deneyin.",
  openFact: "Bilgiyi aç",
  before: "Önce",
  after: "Sonra",
  none: "Yok",
  lines: "Dokunulan bilgi",
  sources: "Kaynaklar",
  cost: "Bize maliyeti",
  model: "Model",
  things: "Birleşenler",
};
const FIELD: Record<string, string> = { name: "Ad", color: "Renk", definition: "Tanım" };

export const whoWord = (e: HistoryEntry) =>
  e.person?.name ?? (e.worker === null ? "Sistem" : workerWord(e.worker));

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const shown = (v: unknown): string =>
  typeof v === "string" && v !== "" ? v : typeof v === "number" ? String(v) : W.none;

/** A colour as the screen draws it: its square alone, named for a screen reader; none is the kind's own colour. */
function ColourValue({ v }: { v: unknown }) {
  const n = typeof v === "string" ? Number(v.match(/^data-([1-6])$/)?.[1]) : Number.NaN;
  if (!Number.isInteger(n))
    return <span>{v === null || v === undefined ? "Türün rengi" : shown(v)}</span>;
  return (
    <span role="img" aria-label={`Renk ${n}`} className="inline-flex">
      <Swatch colour={n as Colour} />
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

/** One fact of a set, in its own words, as a press that opens its sheet. */
function FactPress({ slug, id }: { slug: string; id: string }) {
  const panel = usePanel();
  const read = useQuery(claimQuery(slug, id));
  return (
    <li>
      <Button
        kind="quiet"
        size="S"
        label={read.data ? readDates(read.data.claim.short) : W.openFact}
        onPress={() => panel.open("fact", { slug, id })}
      />
    </li>
  );
}

/** What a change line holds: the facts it touched (the set's first lines) and Geri al, as the set's own state allows. */
function ChangeBlock({ slug, id, may }: { slug: string; id: string; may: boolean }) {
  const queries = useQueryClient();
  const read = useQuery(changeQuery(slug, id));
  const brain = useQuery({ ...brainQuery(slug), enabled: may });
  const archived = brain.data !== undefined && isClosedLife(brain.data.brain.life);
  const sent = useRef(false);
  const undo = useMutation({
    mutationFn: () => api.undoChange(slug, id),
    onSuccess: () => {
      refreshAfterChange(queries, slug);
      void queries.invalidateQueries({ queryKey: ["history"] });
    },
    onError: () => {
      sent.current = false;
      void queries.invalidateQueries({ queryKey: ["history"] });
      void queries.invalidateQueries({ queryKey: ["changes", slug] });
    },
  });
  const set = read.data?.set;
  const examples = read.data?.examples ?? [];
  const more = set === undefined ? 0 : set.lines - examples.length;
  const error = undo.isError ? refusalWord(failureCode(undo.error)) : null;
  const going = undo.isSuccess || set?.state === "undoing";
  return (
    <>
      {examples.length > 0 && (
        <div className="grid gap-1">
          <ul className="flex flex-wrap gap-2">
            {examples.map((l) => (
              <FactPress key={l.n} slug={slug} id={l.claim_id} />
            ))}
          </ul>
          {more > 0 && (
            <span className="num text-grey-5">{`ve ${more.toLocaleString("tr")} bilgi daha`}</span>
          )}
        </div>
      )}
      {going ? (
        <p role="status" className="text-grey-6">
          {W.undoing}
        </p>
      ) : (
        may &&
        !archived &&
        set !== undefined &&
        canUndo(set) && (
          <div className="grid justify-start gap-1">
            <Button
              size="S"
              label={W.undo}
              loading={undo.isPending}
              onPress={() => {
                if (sent.current) return;
                sent.current = true;
                undo.mutate();
              }}
            />
          </div>
        )
      )}
      {error !== null && <UndoLine line={error} />}
    </>
  );
}

const FACT_REFUSAL: Record<string, string> = {
  not_undoable: "Bu artık geri alınamaz.",
  brain_archived: "Bu Beyin arşivde.",
  not_found: "Bu bilgi bulunamadı.",
};

/** What a fact line holds: its words as a press, and Geri al only when the fact's own list says this act may be taken back. */
function FactBlock({
  slug,
  claim,
  act,
  words,
  may,
}: {
  slug: string;
  claim: string;
  act: string;
  words: string | null;
  may: boolean;
}) {
  const panel = usePanel();
  const queries = useQueryClient();
  const acts = useActs(slug, claim);
  const list = useQuery({ ...actsQuery(slug, claim), enabled: may });
  const brain = useQuery({ ...brainQuery(slug), enabled: may });
  const sent = useRef(false);
  const [done, setDone] = useState(false);
  const mine = list.data?.find((a) => a.id === act);
  const archived = brain.data !== undefined && isClosedLife(brain.data.brain.life);
  const offer = may && !done && mine?.undoable === true && mine.undone === null && !archived;
  const error =
    acts.error === null
      ? null
      : (FACT_REFUSAL[acts.code ?? ""] ?? (acts.code === null ? acts.error : W.failed));
  return (
    <>
      <div className="grid justify-items-start gap-1">
        {words !== null && <p className="break-words text-grey-6">{words}</p>}
        <Button
          kind="quiet"
          size="S"
          label={W.openFact}
          onPress={() => panel.open("fact", { slug, id: claim })}
        />
      </div>
      {done && (
        <p role="status" className="text-grey-6">
          {W.done}
        </p>
      )}
      {offer && (
        <div className="grid justify-start gap-1">
          <Button
            size="S"
            label={W.undo}
            loading={acts.busy}
            onPress={() => {
              if (sent.current) return;
              sent.current = true;
              void acts.undo(act).then((ok) => {
                sent.current = false;
                if (ok) setDone(true);
                void queries.invalidateQueries({ queryKey: ["history"] });
              });
            }}
          />
        </div>
      )}
      {error !== null && <UndoLine line={error} />}
    </>
  );
}

const MERGE_REFUSAL: Record<string, string> = {
  not_undoable: "Bu artık geri alınamaz.",
  brain_archived: "Bu Beyin arşivde.",
  not_found: "Bu kart bulunamadı.",
  not_allowed: "Bunu geri almaya yetkiniz yok.",
};

/** A merge made with "Aynı" (T8-5c): the two things, each a press to its sheet, and Geri al while the server says
 * it can still be taken back (the thing that went in comes back out; the pair is never offered again). */
function MergeBlock({ slug, item, may }: { slug: string; item: string; may: boolean }) {
  const panel = usePanel();
  const queries = useQueryClient();
  const read = useQuery({
    queryKey: ["brains", slug, "merges", item],
    queryFn: () => api.merge(slug, item),
    enabled: may,
  });
  const sent = useRef(false);
  const undo = useMutation({
    mutationFn: () => api.undoMerge(slug, item),
    onSettled: () => {
      sent.current = false;
      void queries.invalidateQueries({ queryKey: ["history"] });
      void queries.invalidateQueries({ queryKey: ["brains", slug, "map"] });
      void queries.invalidateQueries({ queryKey: ["brains", slug, "merges", item] });
    },
  });
  const code = undo.isError ? failureCode(undo.error) : null;
  const error = undo.isError ? (MERGE_REFUSAL[code ?? ""] ?? W.failed) : null;
  const m = read.data;
  return (
    <>
      {m !== undefined && (
        <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-4 text-grey-6">
          <dt className="text-grey-5">{W.things}</dt>
          <dd className="flex flex-wrap items-center gap-2">
            {[m.a, m.b].map((t, i) => (
              <Fragment key={t.id}>
                {i > 0 && <span className="text-grey-5">·</span>}
                <Button
                  kind="quiet"
                  size="S"
                  label={t.name}
                  onPress={() => panel.open("thing", { slug, id: t.id, name: t.name })}
                />
              </Fragment>
            ))}
          </dd>
        </dl>
      )}
      {undo.isSuccess && (
        <p role="status" className="text-grey-6">
          {W.done}
        </p>
      )}
      {may && m?.undoable === true && !undo.isSuccess && (
        <div className="grid justify-start gap-1">
          <Button
            size="S"
            label={W.undo}
            loading={undo.isPending}
            onPress={() => {
              if (sent.current) return;
              sent.current = true;
              undo.mutate();
            }}
          />
        </div>
      )}
      {error !== null && <UndoLine line={error} />}
    </>
  );
}

/**
 * A re-sort applied from Alan önizleme (S3.3): Geri al while the server says it is applied and the 30 days (its
 * `undo_until`) are not over. Hidden once undone or past the day. Founders only, as the routes are.
 */
function ResectionBlock({ slug, id, may }: { slug: string; id: string; may: boolean }) {
  const queries = useQueryClient();
  const read = useQuery({ ...resectionQuery(slug, id), enabled: may });
  const sent = useRef(false);
  const undo = useMutation({
    mutationFn: () => api.undoResection(slug, id),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ["brains", slug] });
      void queries.invalidateQueries({ queryKey: ["history"] });
    },
    onSettled: () => {
      sent.current = false;
    },
  });
  const r = read.data?.resection;
  const open =
    r?.state === "applied" &&
    r.undo_until != null &&
    Date.parse(r.undo_until) > Date.now() &&
    !undo.isSuccess;
  const word = undo.isError ? wordOf(undo.error) : null;
  return (
    <>
      {undo.isSuccess && (
        <p role="status" className="text-grey-6">
          {undo.data.left > 0
            ? `${W.done} ${undo.data.left.toLocaleString("tr-TR")} bilgi yerine dönmedi, sonradan değişmişti.`
            : W.done}
        </p>
      )}
      {open && (
        <Button
          size="S"
          label={W.undo}
          loading={undo.isPending}
          onPress={() => {
            if (sent.current) return;
            sent.current = true;
            undo.mutate();
          }}
        />
      )}
      {word !== null && (
        <p role="alert" className="text-grey-6">
          {refusalWords(word === "stale" ? "undo_stale" : word)}
        </p>
      )}
    </>
  );
}

/** A merge made in Ayarlar, Alanlar (S6.1): Geri al takes it apart again, exactly, while the server lets it. */
function SubgroupMergeBlock({ slug, match, may }: { slug: string; match: string; may: boolean }) {
  const queries = useQueryClient();
  const sent = useRef(false);
  const undo = useMutation({
    mutationFn: () => subgroupsApi.undoMerge(slug, match),
    onSettled: () => {
      sent.current = false;
      void queries.invalidateQueries({ queryKey: ["history"] });
      void queries.invalidateQueries({ queryKey: ["brains", slug, "map"] });
      void queries.invalidateQueries({ queryKey: ["brains", slug, "subgroups"] });
    },
  });
  const code = undo.isError ? failureCode(undo.error) : null;
  const error = undo.isError ? (MERGE_REFUSAL[code ?? ""] ?? W.failed) : null;
  return (
    <>
      {undo.isSuccess && (
        <p role="status" className="text-grey-6">
          {W.done}
        </p>
      )}
      {may && !undo.isSuccess && (
        <div className="grid justify-start gap-1">
          <Button
            size="S"
            label={W.undo}
            loading={undo.isPending}
            onPress={() => {
              if (sent.current) return;
              sent.current = true;
              undo.mutate();
            }}
          />
        </div>
      )}
      {error !== null && <UndoLine line={error} />}
    </>
  );
}

/** Which kind of line may be taken back, and the Brain to do it in. The server has the last word (it refuses). */
function backOf(
  e: HistoryEntry,
  slug: string | null,
  role: string | undefined,
  undone: ReadonlySet<string>,
) {
  const brain = e.brain?.slug ?? slug;
  if (brain === null || e.source_id === null) return null;
  const may = role !== undefined && UNDO_ROLES.includes(role) && !undone.has(e.source_id);
  if (e.kind === "setting" && e.source === "brain_section" && e.act === "resection_apply")
    return { brain, kind: "resection" as const, may: role === "founder" };
  if (e.kind === "change" && e.source === "change_set")
    return { brain, kind: "change" as const, may };
  if (e.kind === "fact" && e.source === "claim_act" && typeof e.detail.claim_id === "string")
    return { brain, kind: "fact" as const, claim: e.detail.claim_id, may };
  if (
    e.kind === "decision" &&
    e.source === "queue_item" &&
    e.detail.item_kind === "match" &&
    e.act === "approve"
  )
    return { brain, kind: "merge" as const, may };
  // S6.1: a merge made in Ayarlar, Alanlar; its source is the match row.
  if (e.kind === "setting" && e.source === "brain_section" && e.act === "subgroup_merge")
    return { brain, kind: "subgroup" as const, may };
  return null;
}

/** The "Tür" word: a change line says what the row says. */
const CHANGE_TYPE: Record<string, string> = {
  fix: "Düzeltme",
  remove_file: "Dosya kaldırma",
  replace_file: "Dosya değiştirme",
  resort_file: "Dosya yeniden ayırma",
};

/**
 * "Nerede": the Brain, and for a setting line about one area (Alt gruplar, S6.1) the area's name too:
 * "Örnek Danışmanlık · Pazar". The name is the Brain's own (GET sections, ours only, as these lines are).
 */
function WhereWord({ e, slug }: { e: HistoryEntry; slug: string | null }) {
  const code =
    e.kind === "setting" && typeof e.detail.section_code === "string"
      ? e.detail.section_code
      : null;
  const at = slug ?? e.brain?.slug ?? null;
  const sections = useQuery({ ...sectionsQuery(at ?? ""), enabled: at !== null && code !== null });
  const area = code ? sections.data?.sections.find((s) => s.code === code)?.name : undefined;
  const brain = e.brain?.name ?? "HQ";
  return <>{area ? `${brain} · ${area}` : brain}</>;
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
  const back = backOf(e, slug, role, undone);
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
        <dd>
          <WhereWord e={e} slug={slug} />
        </dd>
        <dt className="text-grey-5">Tür</dt>
        <dd>
          {e.kind === "change" ? (CHANGE_TYPE[e.act] ?? KIND_WORDS[e.kind]) : KIND_WORDS[e.kind]}
        </dd>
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
      {back?.kind === "change" && (
        <ChangeBlock slug={back.brain} id={e.source_id as string} may={back.may} />
      )}
      {back?.kind === "resection" && (
        <ResectionBlock slug={back.brain} id={e.source_id as string} may={back.may} />
      )}
      {back?.kind === "merge" && (
        <MergeBlock slug={back.brain} item={e.source_id as string} may={back.may} />
      )}
      {back?.kind === "subgroup" && (
        <SubgroupMergeBlock slug={back.brain} match={e.source_id as string} may={back.may} />
      )}
      {back?.kind === "fact" && (
        <FactBlock
          slug={back.brain}
          claim={back.claim}
          act={e.source_id as string}
          words={e.target}
          may={back.may}
        />
      )}
    </div>
  );
}
