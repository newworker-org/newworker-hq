// The upload queue. It lives outside React, so a drop goes on while the panel is shut and while the
// person moves around the HQ. A hook only watches it (useUpload.ts).
//
// What it does with a drop: make the drop's row, hash each file in a Web Worker (one at a time), ask the
// Brain once for every 1,000 hashes which ones it has, and send the rest: a file of 50 MiB or less in one
// call, a larger one in 8 MiB parts, never more than four requests at once for the whole queue. A part that
// fails on the network or with a 5xx is sent again after a wait; a reload does not restart a file, because
// the open uploads are kept in localStorage (no file bytes) and the Brain says which parts it has.

import {
  type fileLine,
  MAX_FILE_BYTES,
  MAX_UPLOAD_BYTES,
  type ReasonCode,
  SEEN_MAX_HASHES,
  UPLOAD_ABORT_DAYS,
  UPLOAD_PART_BYTES,
  UPLOAD_PARTS_AT_ONCE,
} from "@hq/contracts";
import type { z } from "zod";
import { ApiFailure, api, type FailureCode, failureCode } from "../api/client.js";
import type { Picked } from "./collect.js";
import { REOPEN_WITHIN_MS } from "./drops.js";
import { hashAndPages, hashSource } from "./hashing.js";
import { kindOfName, officePages } from "./pages.js";
import {
  commonDepth,
  folderAt,
  type PlanFile,
  pagesOfFile,
  type Verdict,
  verdictOf,
} from "./preflight.js";
import { type Source, sliceOf } from "./source.js";
import { check, readZip, type ZipMember } from "./zip.js";

type FileLine = z.infer<typeof fileLine>;

export const POLL_MS = 1500;
/** Polling gives up when nothing has changed for this long (a file waiting on money, say). */
export const IDLE_MS = 3 * 60 * 1000;
/** Waits before a failed request is sent again, then SLOW_MS for as long as it takes. */
export const BACKOFF_MS = [1000, 2000, 4000, 8000, 16000];
export const SLOW_MS = 30_000;

/**
 * hashing: the page reads it. waiting: hashed, to be sent. sending: a call is out. kept: the Brain has it.
 * seen: it already had it. refused / failed: it will not go (failed can be tried again).
 * stopped: a parts upload from before a reload: pick the file again to go on.
 * halted: the person pressed Durdur: it is dropped from the queue, and its open upload was aborted.
 */
export type Phase =
  | "hashing"
  | "waiting"
  | "sending"
  | "kept"
  | "seen"
  | "refused"
  | "failed"
  | "stopped"
  | "halted";
export type Why =
  | "too_large"
  | "never"
  | "not_taken"
  | "archived"
  | "not_opened"
  | "unsupported"
  | "full";

export type Item = {
  key: string;
  /** The Brain it goes to: the state is kept above the pages, so a drop goes on while a person looks elsewhere. */
  slug: string;
  name: string;
  path: string;
  /** The file as dropped. Null for a line that stands for an upload kept from before a reload. */
  file: File | null;
  batch: string;
  phase: Phase;
  bytes: number;
  /** The file's own date was not believed (before 1980, or in the future): the Brain leaves it empty. */
  dateDoubted?: boolean;
  id?: string;
  /** Why it was refused, or the code of the failed call. */
  why?: Why;
  /** Words for a refusal that has its own reason (a ZIP's member that was not opened). */
  detail?: string;
  code?: FailureCode;
  /** A REASON_CODES code the Brain gave for a line that did not go on. */
  reason?: ReasonCode;
  line?: FileLine;
  /** A file in parts: how many parts the Brain holds, of how many. */
  parts?: { done: number; total: number };
  /** The file goes in parts and its upload is being opened or is open: Durdur can reach it from the start. */
  inParts?: boolean;
  /** The finish call is out: Durdur has nothing left to stop. */
  finishing?: boolean;
  /** A new version of this record (Yeni sürüm): sent in parts, kept out of the Ekle panel's list. */
  replaces?: string;
  /** A file the Brain already had, whose call (no bytes) is still to go or out: the page asks before leaving. */
  telling?: boolean;
};

/** A file the Brain has taken and no longer moves: it is read, or it waits for a person or is left out. */
export const atRest = (line: FileLine | undefined): boolean =>
  line !== undefined &&
  (line.state === "read" ||
    line.state === "skipped" ||
    line.state === "failed" ||
    line.state === "needs_ocr" ||
    line.state === "needs_you");

export const moving = (item: Item): boolean =>
  item.phase === "hashing" ||
  item.phase === "waiting" ||
  item.phase === "sending" ||
  item.telling === true ||
  (item.phase === "kept" && !atRest(item.line));

/**
 * A file Durdur can stop: still hashing or waiting, or in parts (its upload still being opened too). A
 * one-call send in flight, a finish in flight and a file the Brain already holds are let go on (Kaldır is
 * how a kept file leaves).
 */
export const stoppable = (item: Item): boolean =>
  item.telling === true ||
  item.phase === "hashing" ||
  item.phase === "waiting" ||
  (item.phase === "sending" &&
    item.finishing !== true &&
    (item.parts !== undefined || item.inParts === true));

/** A file date the Brain will not believe (the same rule as the access service: 1980 to a day from now). */
const doubted = (at: number): boolean =>
  !(at >= Date.UTC(1980, 0, 1) && at <= Date.now() + 24 * 60 * 60 * 1000);

/** What is kept in localStorage for an upload in parts: who it is, never its bytes. */
type Saved = {
  slug: string;
  uploadId: string;
  batch: string;
  name: string;
  path: string;
  size: number;
  lastModified: number;
  sha256: string;
  at: number;
  /** Durdur was pressed and the abort has not been answered yet: it is sent again, never resumed. */
  halted?: true;
};
const STORE_KEY = "hq.uploads.v1";
const DAY_MS = 24 * 60 * 60 * 1000;

function readSaved(now: number): Saved[] {
  try {
    const all = JSON.parse(localStorage.getItem(STORE_KEY) ?? "[]") as Saved[];
    return all.filter((s) => now - s.at < UPLOAD_ABORT_DAYS * DAY_MS);
  } catch {
    return [];
  }
}
function writeSaved(all: Saved[]): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(all));
  } catch {
    // A full or blocked store only costs the resume after a reload.
  }
}

/**
 * The drop this browser started last in each Brain, and when it last moved: only that drop comes back after a
 * reload, never a colleague's or another browser's (SW3 review, finding 2).
 */
type Mine = { batch: string; at: number };
const MINE_KEY = "hq.drop.v1";

export { REOPEN_WITHIN_MS };

function readMine(): Record<string, Mine> {
  try {
    return JSON.parse(localStorage.getItem(MINE_KEY) ?? "{}") as Record<string, Mine>;
  } catch {
    return {};
  }
}
function writeMine(slug: string, mine: Mine | null): void {
  try {
    const all = readMine();
    if (mine === null) delete all[slug];
    else all[slug] = mine;
    localStorage.setItem(MINE_KEY, JSON.stringify(all));
  } catch {
    // A full or blocked store only costs the reopening after a reload.
  }
}

/** What the queue holds about a file apart from what the screen shows. */
type Runtime = {
  /** The pieces of the file's bytes. */
  source: Source;
  lastModified: number;
  sha256?: string;
  uploadId?: string;
  total?: number;
  stage: "idle" | "starting" | "parts" | "finishing" | "tell";
  /** Part numbers still to send, in order, and how many are out. */
  queue: number[];
  out: number;
  done: Set<number>;
  resume: boolean;
  gaps: number;
  /** The record this file is a new version of. */
  replaces?: string;
};

export type Snapshot = {
  items: Item[];
  hidden: Record<string, number>;
  stalled: boolean;
  anyMoving: boolean;
  /** The batch counts the Brain gave (file:read and so on), by batch id. */
  counts: Record<string, Record<string, number>>;
  /** The drop each Brain is preparing: nothing of it is sent until the person starts it. */
  plans: Record<string, PlanState>;
  /** The last drop of each Brain whose row the Brain made (its review exists), by slug. */
  made: Record<string, string>;
  /** Why the last start sent nothing, by slug: no drop was made. */
  nothing: Record<string, string>;
};

/** A drop before it is sent. `files` is shared and changes in place; `rev` says when. */
export type PlanState = {
  slug: string;
  files: PlanFile[];
  rev: number;
  step: "opening" | "hashing" | "ready";
  /** Files hashed, of how many to hash. */
  done: number;
  of: number;
  /** Hidden files left out of the pick. */
  hidden: number;
};

export type Options = {
  pollMs?: number;
  backoffMs?: number[];
  slowMs?: number;
  /** A file larger than this goes in parts (default MAX_UPLOAD_BYTES, 50 MiB). Tests make it small. */
  oneCallBytes?: number;
  /** Tests make this small. */
  partBytes?: number;
};

type Entry = {
  name: string;
  path: string;
  size: number;
  lastModified: number;
  file: File | null;
  source: Source;
  refused?: { why: Why; detail?: string };
};

/** Why a start sent nothing, in plain words. */
function nothingWords(files: readonly PlanFile[]): string {
  const left = files.filter((f) => !f.out);
  if (left.length === 0)
    return "Hiçbir dosya gönderilmedi: hepsini çıkardın. Bir yükleme yapılmadı.";
  return "Hiçbir dosya gönderilmedi: kalanlar boş ya da ekranda geri çevrildi. Yeni bir yükleme yapılmadı.";
}

export function createUploadStore(options: Options = {}) {
  let opt = { pollMs: POLL_MS, backoffMs: BACKOFF_MS, slowMs: SLOW_MS, ...options };
  let items: Item[] = [];
  let hidden: Record<string, number> = {};
  let stalled = false;
  let counts: Record<string, Record<string, number>> = {};
  let plans: Record<string, PlanState> = {};
  let made: Record<string, string> = {};
  let nothing: Record<string, string> = {};
  /** The files a reload stopped that a pick carries on, by slug: they give the line "Devam ediyor". */
  const resumedKeys = new Map<string, string[]>();
  /** Picks of a Brain whose ZIPs are still being opened: the plan is not ready while there is one. */
  const opening = new Map<string, number>();
  const isOpening = (slug: string) => (opening.get(slug) ?? 0) > 0;
  let changedAt = Date.now();
  let counter = 0;
  let inflight = 0;
  let peak = 0;
  const runtime = new Map<string, Runtime>();
  const batches = new Map<string, Promise<boolean>>();
  /** The room the Brain's storage has left, by slug, as the panel last read it. A file larger than it is not sent. */
  const room = new Map<string, number>();
  const listeners = new Set<() => void>();
  let snapshot: Snapshot = {
    items,
    hidden,
    stalled,
    anyMoving: false,
    counts,
    plans,
    made,
    nothing,
  };
  const partBytes = () => opt.partBytes ?? UPLOAD_PART_BYTES;
  const oneCall_ = () => opt.oneCallBytes ?? MAX_UPLOAD_BYTES;

  const anyMoving = () => !stalled && items.some(moving);
  /** `nothing`, with "Devam ediyor: N dosya." for each Brain whose resumed files are still being sent. */
  const said = (): Record<string, string> => {
    const out = { ...nothing };
    for (const [slug, keys] of resumedKeys) {
      const going = keys.filter((k) => {
        const p = itemOf(k)?.phase;
        return p === "hashing" || p === "waiting" || p === "sending";
      }).length;
      if (going > 0) out[slug] = `Devam ediyor: ${going.toLocaleString("tr-TR")} dosya.`;
      else resumedKeys.delete(slug);
    }
    return out;
  };
  const emit = () => {
    snapshot = {
      items,
      hidden,
      stalled,
      anyMoving: anyMoving(),
      counts,
      plans,
      made,
      nothing: said(),
    };
    for (const l of listeners) l();
    startPolling();
  };
  const patch = (key: string, change: Partial<Item>) => {
    changedAt = Date.now();
    stalled = false;
    items = items.map((i) => (i.key === key ? { ...i, ...change } : i));
    emit();
  };
  const itemOf = (key: string) => items.find((i) => i.key === key);

  // ---------- what is kept across a reload ----------
  const saved = () => readSaved(Date.now());
  const save = (s: Saved) => writeSaved([...saved().filter((x) => x.uploadId !== s.uploadId), s]);
  const forget = (uploadId: string | undefined) => {
    if (uploadId !== undefined) writeSaved(saved().filter((x) => x.uploadId !== uploadId));
  };

  /**
   * Closes an open upload on the Brain. The saved entry stays, marked halted, until the Brain answers (200,
   * 404 or 409), so an abort lost to a dropped line, a reload or a closed tab is sent again when the line
   * returns or on the next visit.
   */
  function abortOpen(slug: string, uploadId: string) {
    writeSaved(saved().map((x) => (x.uploadId === uploadId ? { ...x, halted: true as const } : x)));
    void (async () => {
      try {
        await retrying(() => api.abortUpload(slug, uploadId, { keepalive: true }));
        forget(uploadId);
      } catch (cause) {
        if (cause instanceof ApiFailure && (cause.status === 404 || cause.status === 409)) {
          forget(uploadId);
        }
      }
    })();
  }

  // After a reload the open uploads are listed as stopped, to be picked again. One whose abort was never
  // answered is aborted again instead: it is never offered for a resume.
  for (const s of saved()) {
    if (s.halted) {
      queueMicrotask(() => abortOpen(s.slug, s.uploadId));
      continue;
    }
    items.push({
      key: `s${++counter}`,
      slug: s.slug,
      name: s.name,
      path: s.path,
      file: null,
      batch: s.batch,
      phase: "stopped",
      bytes: s.size,
      id: undefined,
    });
  }
  snapshot = { items, hidden, stalled, anyMoving: false, counts, plans, made, nothing };

  // ---------- adding a drop ----------
  const toEntry = ({ file, path }: Picked): Entry => {
    const base = {
      name: file.name,
      path,
      size: file.size,
      lastModified: file.lastModified,
      file,
      source: { kind: "blob", blob: file } as Source,
    };
    return file.size > MAX_FILE_BYTES ? { ...base, refused: { why: "too_large" } } : base;
  };

  // ---------- the preflight: a pick becomes a plan, the plan becomes a drop when the person starts it ----------
  /** What the plan holds about a file apart from what the screen shows. */
  type PlanRuntime = {
    source: Source;
    lastModified: number;
    file: File | null;
    sha256?: string;
    /** The hash did not come: the file is listed as failed when the drop starts. */
    failed?: boolean;
    /** An upload from before a reload that this file carries on. */
    resume?: Saved;
  };
  const planRuntime = new Map<string, PlanRuntime>();
  const planBusy = new Set<string>();
  const bump = (slug: string, change: Partial<PlanState>) => {
    const old = plans[slug];
    if (!old) return;
    plans = { ...plans, [slug]: { ...old, ...change, rev: old.rev + 1 } };
    emit();
  };

  /** The files of a pick are classified (nothing is sent), then hashed one at a time and asked about. */
  async function plan(slug: string, picked: Picked[], hiddenNow = 0) {
    if (picked.length === 0 && hiddenNow === 0) return;
    const before = plans[slug];
    if (!before) {
      plans = {
        ...plans,
        [slug]: { slug, files: [], rev: 0, step: "opening", done: 0, of: 0, hidden: 0 },
      };
    }
    if (nothing[slug] !== undefined) {
      const { [slug]: _gone, ...left } = nothing;
      nothing = left;
    }
    bump(slug, { step: "opening" });
    const skipped = { n: hiddenNow };
    opening.set(slug, (opening.get(slug) ?? 0) + 1);
    let entries: Entry[];
    try {
      entries = await expand(picked.map(toEntry), skipped);
    } finally {
      opening.set(slug, (opening.get(slug) ?? 1) - 1);
    }
    const current = plans[slug];
    if (!current) return; // the person said "Vazgeç" while the ZIPs were opened
    const stopped = saved().filter((x) => !x.halted);
    const taken = new Set<string>();
    for (const e of entries) {
      const key = `p${++counter}`;
      const verdict: Verdict = e.refused
        ? e.refused.why === "too_large"
          ? "too_large"
          : "not_opened"
        : verdictOf({ name: e.name, path: e.path, bytes: e.size });
      const again =
        verdict === "read"
          ? stopped.find(
              (x) =>
                x.slug === slug &&
                x.name === e.name &&
                x.size === e.size &&
                x.lastModified === e.lastModified &&
                !taken.has(x.uploadId),
            )
          : undefined;
      if (again) taken.add(again.uploadId);
      current.files.push({
        key,
        name: e.name,
        path: e.path,
        bytes: e.size,
        verdict,
        ...(e.refused?.detail ? { detail: e.refused.detail } : {}),
        pages: null,
        out: false,
      });
      planRuntime.set(key, {
        source: e.source,
        lastModified: e.lastModified,
        file: e.file,
        ...(again ? { resume: again, sha256: again.sha256 } : {}),
      });
    }
    bump(slug, { hidden: current.hidden + skipped.n, step: "hashing" });
    // Everything picked carries on an upload a reload stopped: no preflight, the drop goes on.
    const all = plans[slug]?.files ?? [];
    if (
      !isOpening(slug) &&
      all.length > 0 &&
      all.every((f) => f.verdict !== "read" || planRuntime.get(f.key)?.resume)
    ) {
      if (all.some((f) => planRuntime.get(f.key)?.resume)) {
        start(slug);
        return;
      }
    }
    void planLoop(slug);
  }

  const wantsHash = (slug: string) =>
    plans[slug]?.files.find(
      (f) =>
        f.verdict === "read" &&
        !f.out &&
        planRuntime.has(f.key) &&
        planRuntime.get(f.key)?.sha256 === undefined &&
        !planRuntime.get(f.key)?.failed,
    );

  async function planLoop(slug: string) {
    if (planBusy.has(slug)) return;
    planBusy.add(slug);
    try {
      const waiting: { key: string; sha256: string }[] = [];
      const ask = async () => {
        const list = waiting.splice(0);
        if (list.length === 0) return;
        let have = new Map<string, string>();
        try {
          for (let at = 0; at < list.length; at += SEEN_MAX_HASHES) {
            const hashes = [...new Set(list.slice(at, at + SEEN_MAX_HASHES).map((x) => x.sha256))];
            const reply = await retrying(() => api.seen(slug, hashes));
            have = new Map([...have, ...reply.seen.map((x) => [x.sha256, x.record_id] as const)]);
          }
        } catch {
          // The Brain says "seen" again when the file is sent.
        }
        const current = plans[slug];
        if (!current) return;
        for (const { key, sha256 } of list) {
          const f = current.files.find((x) => x.key === key);
          const record = have.get(sha256);
          if (f && record !== undefined) {
            f.verdict = "seen";
            f.record = record;
          }
        }
        bump(slug, {});
      };
      for (;;) {
        const f = wantsHash(slug);
        const current = plans[slug];
        if (!f || !current) break;
        const rt = planRuntime.get(f.key) as PlanRuntime;
        const of = current.files.filter(
          (x) => x.verdict === "read" && !planRuntime.get(x.key)?.resume,
        ).length;
        const done = current.files.filter((x) =>
          x.verdict !== "read"
            ? false
            : planRuntime.get(x.key)?.sha256 !== undefined && !planRuntime.get(x.key)?.resume,
        ).length;
        if (done % 25 === 0) bump(slug, { done, of });
        try {
          const kind = kindOfName(f.name);
          const hashed = await hashAndPages(rt.source, kind === "pdf");
          rt.sha256 = hashed.sha256;
          f.pages = hashed.pages;
          if ((kind === "docx" || kind === "pptx") && rt.source.kind === "blob") {
            f.pages = await officePages(rt.source.blob, kind);
          }
          waiting.push({ key: f.key, sha256: hashed.sha256 });
          if (waiting.length >= SEEN_MAX_HASHES) await ask();
        } catch {
          rt.failed = true;
        }
      }
      await ask();
    } finally {
      planBusy.delete(slug);
    }
    const current = plans[slug];
    if (!current) return;
    if (wantsHash(slug)) {
      void planLoop(slug);
      return;
    }
    // Another pick is still opening: its files are not in the plan yet, so the plan is not ready.
    if (isOpening(slug)) return;
    bump(slug, { step: "ready", done: current.of, of: current.of });
  }

  /** Takes files out of the plan (or puts them back): the counts change at once. */
  function takeOut(slug: string, keys: string[], out: boolean) {
    const current = plans[slug];
    if (!current) return;
    const set = new Set(keys);
    for (const f of current.files) if (set.has(f.key)) f.out = out;
    bump(slug, {});
    if (!out && wantsHash(slug) && !isOpening(slug)) {
      bump(slug, { step: "hashing" });
      void planLoop(slug);
    }
  }
  function takeOutFolder(slug: string, folder: string, out: boolean) {
    const current = plans[slug];
    if (!current) return;
    const depth = commonDepth(current.files);
    takeOut(
      slug,
      current.files.filter((f) => folderAt(f.path, depth) === folder).map((f) => f.key),
      out,
    );
  }

  /** The person does not start: nothing was sent, and no drop was made. */
  function cancel(slug: string) {
    const current = plans[slug];
    if (!current) return;
    for (const f of current.files) planRuntime.delete(f.key);
    const rest = { ...plans };
    delete rest[slug];
    plans = rest;
    emit();
  }

  /** One drop is one batch. A drop has no limit on its files. Make the drop's row with the estimate, then send. */
  function start(slug: string, hint?: string) {
    const current = plans[slug];
    if (!current || current.step === "opening" || isOpening(slug)) return;
    const batch = crypto.randomUUID();
    changedAt = Date.now();
    stalled = false;
    hidden = { ...hidden, [slug]: (hidden[slug] ?? 0) + current.hidden };
    const fresh: Item[] = [];
    let pagesSum = 0;
    const roomNow = room.get(slug) ?? Number.POSITIVE_INFINITY;
    for (const f of current.files) {
      const rt = planRuntime.get(f.key);
      planRuntime.delete(f.key);
      if (f.out || !rt) continue;
      const base = {
        key: `f${++counter}`,
        slug,
        name: f.name,
        path: f.path,
        file: rt.file,
        batch,
        bytes: f.bytes,
        dateDoubted: doubted(rt.lastModified),
      };
      if (f.verdict === "seen") {
        // The Brain is still told of it, without its bytes, so the drop counts it (Tekrar) and lists it.
        // An empty file has no hash worth telling.
        const tells = rt.sha256 !== undefined && f.bytes > 0;
        fresh.push({ ...base, phase: "seen", ...(tells ? { telling: true } : {}) });
        if (tells) {
          runtime.set(base.key, {
            source: rt.source,
            lastModified: rt.lastModified,
            sha256: rt.sha256 as string,
            stage: "tell",
            queue: [],
            out: 0,
            done: new Set(),
            resume: false,
            gaps: 0,
          });
        }
        continue;
      }
      // A kind the screen thinks the reader cannot take is still sent: the service decides what it can read,
      // and counts what it refuses (the review's Okunamayan). Only what the screen holds back by rule stays home.
      if (f.verdict !== "read" && f.verdict !== "unsupported") {
        const why: Why =
          f.verdict === "too_large" ? "too_large" : f.verdict === "never" ? "never" : "not_opened";
        fresh.push({ ...base, phase: "refused", why, ...(f.detail ? { detail: f.detail } : {}) });
        continue;
      }
      // The Brain is full (or this file alone does not fit in the room as read): refused here, before any byte
      // is sent. The room is not shared out among the files of the drop: some of them may turn out `seen` (a copy
      // in the same drop), so a file that would fit is never refused here, and the server decides ties.
      // A file a reload stopped has begun already, so the Brain decides on it.
      if (!rt.resume && f.bytes > roomNow) {
        fresh.push({ ...base, phase: "refused", why: "full" });
        continue;
      }
      const run: Runtime = {
        source: rt.source,
        lastModified: rt.lastModified,
        stage: "idle",
        queue: [],
        out: 0,
        done: new Set(),
        resume: false,
        gaps: 0,
      };
      const item: Item = { ...base, phase: "waiting" };
      if (rt.sha256 !== undefined) run.sha256 = rt.sha256;
      if (rt.resume) {
        run.uploadId = rt.resume.uploadId;
        run.resume = true;
        item.batch = rt.resume.batch;
      }
      if (rt.failed) {
        item.phase = "failed";
        item.code = "no_answer";
      }
      runtime.set(item.key, run);
      if (f.verdict === "read") pagesSum += pagesOfFile(f);
      fresh.push(item);
    }
    const rest = { ...plans };
    delete rest[slug];
    plans = rest;
    // The stopped lines that were picked again give way to the new ones.
    items = [
      ...items.filter(
        (i) =>
          !(
            i.phase === "stopped" &&
            fresh.some((f) => f.slug === i.slug && f.name === i.name && f.bytes === i.bytes)
          ),
      ),
      ...fresh,
    ];
    // A file the Brain already had is told to it too: it needs the drop's row, though it sends no byte.
    const told = fresh.filter((i) => i.phase === "seen" && runtime.has(i.key));
    const toSend = fresh.filter(
      (i) => runtime.has(i.key) && i.batch === batch && i.phase !== "seen",
    );
    // Files a reload stopped carry on in the batch they began in: they are sent, so nothing "was not sent".
    const resumed = fresh.filter((i) => runtime.has(i.key) && i.batch !== batch).length;
    if (toSend.length + told.length > 0) {
      const body: { batch_id: string; hint?: string; files: number; bytes: number; pages: number } =
        {
          batch_id: batch,
          files: toSend.length + told.length,
          bytes: toSend.reduce((n, i) => n + i.bytes, 0),
          pages: pagesSum,
        };
      const said = hint?.trim();
      if (said) body.hint = said.slice(0, 200);
      batches.set(
        batch,
        api.makeBatch(slug, body).then(
          () => {
            made = { ...made, [slug]: batch };
            writeMine(slug, { batch, at: Date.now() });
            emit();
            return true;
          },
          (cause: unknown) => {
            const archived = failureCode(cause) === "brain_archived";
            for (const i of items.filter((x) => x.batch === batch && runtime.has(x.key))) {
              runtime.delete(i.key);
              patch(
                i.key,
                archived
                  ? { phase: "refused", why: "archived" }
                  : { phase: "failed", code: failureCode(cause) },
              );
            }
            return false;
          },
        ),
      );
    }
    // Files a reload stopped say "Devam ediyor" while they go (see `said`), and only when no new file goes
    // with them; the line leaves when the last one is sent.
    const goingOn = fresh.filter((i) => runtime.has(i.key) && i.batch !== batch).map((i) => i.key);
    if (resumed > 0 && toSend.length + told.length === 0) resumedKeys.set(slug, goingOn);
    else resumedKeys.delete(slug);
    if (resumed > 0 && toSend.length + told.length === 0) {
      const { [slug]: _gone, ...left } = nothing;
      nothing = left;
    } else if (toSend.length + told.length === 0) {
      nothing = { ...nothing, [slug]: nothingWords(current.files) };
    } else if (nothing[slug] !== undefined) {
      const { [slug]: _gone, ...left } = nothing;
      nothing = left;
    }
    emit();
    void hashLoop();
    pump();
  }

  /**
   * A dropped ZIP is opened in the browser: each member becomes a file of the drop, its path the ZIP's own
   * path, the ZIP's name and the member's folder. A member that cannot be opened is listed, with its reason.
   * A ZIP that cannot be read at all goes as the file it is.
   */
  async function expand(entries: Entry[], skipped: { n: number }): Promise<Entry[]> {
    const out: Entry[] = [];
    for (const e of entries) {
      if (e.refused || !/\.zip$/i.test(e.name) || !e.file) {
        out.push(e);
        continue;
      }
      let members: ZipMember[];
      try {
        members = await readZip(e.file);
      } catch {
        out.push(e);
        continue;
      }
      const zip = e.file;
      for (const m of members) {
        const clean = m.name.replace(/\\/g, "/");
        if (clean.endsWith("/")) continue; // a folder
        const parts = clean.split("/").filter((p) => p !== "" && p !== ".");
        const leaf = parts.at(-1) ?? clean;
        const why = check(m);
        // A hidden name is left out, as it is for any dropped folder (an unsafe path is listed, below).
        if (why === null && parts.some((p) => p.startsWith("."))) {
          skipped.n += 1;
          continue;
        }
        const folder = [e.path, e.name, ...parts.slice(0, -1)].filter((p) => p !== "").join("/");
        const base = {
          name: leaf,
          path: folder,
          size: m.size,
          lastModified: m.modified,
          file: null,
        };
        if (why !== null) {
          out.push({
            ...base,
            source: { kind: "blob", blob: new Blob([]) },
            refused: { why: "not_opened", detail: why },
          });
        } else if (m.method === 0) {
          out.push({
            ...base,
            source: { kind: "blob", blob: zip.slice(m.start, m.start + m.size) },
          });
        } else {
          out.push({
            ...base,
            source: {
              kind: "deflate",
              zip,
              start: m.start,
              compressed: m.compressed,
              size: m.size,
              crc: m.crc,
            },
          });
        }
      }
    }
    return out;
  }

  // ---------- hashing, and asking which files the Brain has ----------
  let hashing = false;
  /** A file that is waiting for its hash. */
  const toHash = (i: Item) =>
    i.phase === "hashing" && runtime.get(i.key)?.sha256 === undefined && runtime.has(i.key);
  const pendingSeen = new Map<string, { key: string; sha256: string }[]>();

  async function askSeen(slug: string) {
    const list = pendingSeen.get(slug) ?? [];
    pendingSeen.set(slug, []);
    if (list.length === 0) return;
    let have = new Map<string, string>();
    try {
      for (let at = 0; at < list.length; at += SEEN_MAX_HASHES) {
        const hashes = [...new Set(list.slice(at, at + SEEN_MAX_HASHES).map((x) => x.sha256))];
        const reply = await retrying(() => api.seen(slug, hashes));
        have = new Map([...have, ...reply.seen.map((s) => [s.sha256, s.record_id] as const)]);
      }
    } catch {
      // The Brain is asked again by the upload itself: it answers "seen" at its start.
    }
    for (const { key, sha256 } of list) {
      // Durdur pressed while it was being hashed: it stays dropped.
      if (itemOf(key)?.phase !== "hashing") continue;
      const rt = runtime.get(key);
      if (rt) rt.sha256 = sha256;
      if (have.has(sha256)) {
        runtime.delete(key);
        patch(key, { phase: "seen" });
      } else patch(key, { phase: "waiting" });
    }
    pump();
  }

  async function hashLoop() {
    if (hashing) return;
    hashing = true;
    try {
      for (;;) {
        const item = items.find((i) => toHash(i));
        if (!item) break;
        const rt = runtime.get(item.key) as Runtime;
        try {
          const sha256 = await hashSource(rt.source);
          // Durdur came while it was being hashed: the hash is not used, and the Brain is not asked.
          if (itemOf(item.key)?.phase !== "hashing") continue;
          rt.sha256 = sha256;
          // A new version is not asked about: the Brain answers "seen" when its upload starts.
          if (rt.replaces !== undefined) {
            patch(item.key, { phase: "waiting" });
            pump();
            continue;
          }
          const list = pendingSeen.get(item.slug) ?? [];
          list.push({ key: item.key, sha256 });
          pendingSeen.set(item.slug, list);
          // Ask at every 1,000 hashes, when a big file is ready to go (it should not wait on the rest),
          // and when the hashing is done.
          const more = items.some((i) => toHash(i));
          if (list.length >= SEEN_MAX_HASHES || !more || item.bytes > oneCall_()) {
            await askSeen(item.slug);
          }
        } catch {
          if (itemOf(item.key)?.phase === "hashing") {
            patch(item.key, { phase: "failed", code: "no_answer" });
          }
        }
      }
      for (const slug of [...pendingSeen.keys()]) await askSeen(slug);
    } finally {
      hashing = false;
    }
    // A drop made while the last hash was finishing.
    if (items.some((i) => toHash(i))) void hashLoop();
  }

  // ---------- sending ----------
  const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
  const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;

  /** A call that failed on the network or with a 5xx is sent again after a wait. A 4xx never is. */
  async function retrying<T>(call: () => Promise<T>): Promise<T> {
    for (let tried = 0; ; tried++) {
      try {
        return await call();
      } catch (cause) {
        const retry = cause instanceof ApiFailure && (cause.status === null || cause.status >= 500);
        if (!retry) throw cause;
        const wait = opt.backoffMs[tried] ?? opt.slowMs;
        if (offline()) {
          // While there is no network, wait for it to come back (or the slow step), not the short ones.
          await Promise.race([
            new Promise<void>((done) =>
              window.addEventListener("online", () => done(), { once: true }),
            ),
            sleep(opt.slowMs),
          ]);
        } else await sleep(wait);
      }
    }
  }

  /** Why a new version (Yeni sürüm) failed, by its key: `outcome` hands it on. */
  const causes = new Map<string, unknown>();

  /** A call the Brain refused for good, or one that failed in a way a person may try again. */
  function refuse(key: string, cause: unknown) {
    // A call that failed because Durdur aborted its upload is not a failure of the file.
    if (itemOf(key)?.phase === "halted") return;
    const code = failureCode(cause);
    const rt = runtime.get(key);
    if (rt?.replaces !== undefined) causes.set(key, cause);
    const stop = (change: Partial<Item>) => {
      forget(rt?.uploadId);
      runtime.delete(key);
      patch(key, change);
    };
    if (code === "too_large") stop({ phase: "refused", why: "too_large" });
    else if (code === "never_load") stop({ phase: "refused", why: "never", reason: "never_load" });
    else if (code === "brain_archived") stop({ phase: "refused", why: "archived" });
    else if (code === "storage_full") stop({ phase: "refused", why: "full" });
    else if (code === "bad_request") stop({ phase: "refused", why: "not_taken" });
    else {
      // The file stays in the queue, so Tekrar dene can send it again (its parts go on from where they are).
      if (rt) rt.stage = "idle";
      patch(key, { phase: "failed", code, finishing: false });
    }
  }

  /** The answers of the Brain that mean a file will never go in: said on its line, never "already in the Brain". */
  const REFUSALS = ["storage_full", "too_large", "never_load", "bad_request", "brain_archived"];

  /** The drop's row is made before the first file of it goes. A batch from before a reload has one already. */
  const ready = async (batch: string) => (await batches.get(batch)) !== false;

  type Job = { key: string; run: () => Promise<void> };

  function nextJob(): Job | null {
    for (const item of items) {
      const rt = runtime.get(item.key);
      if (!rt) continue;
      if (item.phase === "seen" && rt.stage === "tell") {
        rt.stage = "idle";
        return { key: item.key, run: () => tell(item.key, rt) };
      }
      if (item.phase === "waiting" && rt.stage === "idle") {
        // A file over 50 MiB, or one that was started before a reload, goes in parts. An empty file and
        // every other file go in one call.
        const big = rt.resume || rt.replaces !== undefined || item.bytes > oneCall_();
        rt.stage = big ? "starting" : "idle";
        patch(item.key, big ? { phase: "sending", inParts: true } : { phase: "sending" });
        return { key: item.key, run: () => (big ? startParts(item.key) : oneCall(item.key)) };
      }
      if (item.phase === "sending" && rt.stage === "parts") {
        const n = rt.queue.shift();
        if (n !== undefined) {
          rt.out += 1;
          return { key: item.key, run: () => onePart(item.key, n) };
        }
        if (rt.out === 0) {
          rt.stage = "finishing";
          patch(item.key, { finishing: true });
          return { key: item.key, run: () => finish(item.key) };
        }
      }
    }
    return null;
  }

  function pump() {
    while (inflight < UPLOAD_PARTS_AT_ONCE) {
      const job = nextJob();
      if (!job) return;
      inflight += 1;
      peak = Math.max(peak, inflight);
      void (async () => {
        try {
          await job.run();
        } catch (cause) {
          refuse(job.key, cause);
        } finally {
          inflight -= 1;
          pump();
        }
      })();
    }
  }

  async function oneCall(key: string) {
    const item = itemOf(key);
    const rt = runtime.get(key);
    if (!item || !rt) return;
    if (!(await ready(item.batch))) return;
    const form = new FormData();
    const blob = await sliceOf(rt.source, 0, item.bytes);
    form.set("file", blob, item.name);
    form.set("batch_id", item.batch);
    form.set("path", item.path);
    form.set("last_modified", String(rt.lastModified));
    const reply = await retrying(() => api.upload(item.slug, form));
    runtime.delete(key);
    if ("skipped" in reply) patch(key, { phase: "seen" });
    else patch(key, { phase: "kept", id: reply.id });
  }

  /**
   * A file the preflight found in the Brain is still told to it, with no byte, so the drop counts it. The Brain
   * says "seen" and the line stays as it is. If it says it is no longer there (the file was removed meanwhile),
   * the file goes on in parts like any other. A call that failed with no answer leaves the line "seen"; an
   * answer that refuses the file (it is gone and the Brain has no room, say) makes the line a refused one.
   */
  async function tell(key: string, rt: Runtime) {
    const item = itemOf(key);
    if (!item) return;
    try {
      if (!(await ready(item.batch))) return;
      const started = await retrying(() =>
        api.startUpload(item.slug, {
          batch_id: item.batch,
          name: item.name,
          path: item.path,
          bytes: item.bytes,
          last_modified: rt.lastModified,
          sha256: rt.sha256 as string,
        }),
      );
      // Cleared or stopped while the call was out.
      if (runtime.get(key) !== rt) {
        if (!("skipped" in started))
          void api.abortUpload(item.slug, started.upload.id).catch(() => {});
        return;
      }
      if ("skipped" in started) {
        runtime.delete(key);
        return;
      }
      rt.uploadId = started.upload.id;
      rt.total = started.upload.parts ?? 1;
      rt.done = new Set(started.upload.done);
      save({
        slug: item.slug,
        uploadId: started.upload.id,
        batch: item.batch,
        name: item.name,
        path: item.path,
        size: item.bytes,
        lastModified: rt.lastModified,
        sha256: rt.sha256 as string,
        at: Date.now(),
      });
      patch(key, { phase: "sending", inParts: true, telling: false });
      toParts(key);
    } catch (cause) {
      if (runtime.get(key) !== rt) return;
      if (REFUSALS.includes(failureCode(cause))) refuse(key, cause);
      else runtime.delete(key);
    } finally {
      // Whatever came of the call, this line has nothing left to tell.
      if (itemOf(key)?.telling) patch(key, { telling: false });
    }
  }

  async function startParts(key: string) {
    const item = itemOf(key);
    const rt = runtime.get(key);
    if (!item || !rt) return;
    if (!(await ready(item.batch))) return;
    // Durdur came while the drop's row was being made.
    if (runtime.get(key) !== rt) return;
    if (rt.resume && rt.uploadId) {
      // After a reload: what does the Brain still hold of it?
      try {
        const got = await retrying(() => api.getUpload(item.slug, rt.uploadId as string));
        if (runtime.get(key) !== rt) return;
        if (got.upload.state === "sending") {
          rt.total = got.upload.parts ?? 1;
          rt.done = new Set(got.upload.done);
          return toParts(key);
        }
        // The Brain already holds it: the finish worked and the page went away before it knew.
        // Nothing is sent again.
        const held = got.upload;
        if (held.state === "kept" && held.record_id !== null) {
          forget(rt.uploadId);
          runtime.delete(key);
          return patch(key, { phase: "kept", id: held.record_id });
        }
        if (held.state === "seen") {
          forget(rt.uploadId);
          runtime.delete(key);
          return patch(key, { phase: "seen" });
        }
      } catch (cause) {
        if (
          !(cause instanceof ApiFailure) ||
          (cause.status !== 404 && cause.code !== "upload_closed")
        ) {
          throw cause;
        }
      }
      // Gone or closed: the old entry is dropped and the file starts again.
      forget(rt.uploadId);
      rt.uploadId = undefined;
      rt.resume = false;
    }
    const started = await retrying(() =>
      api.startUpload(item.slug, {
        batch_id: item.batch,
        name: item.name,
        path: item.path,
        bytes: item.bytes,
        last_modified: rt.lastModified,
        sha256: rt.sha256 as string,
        ...(rt.replaces !== undefined ? { replaces: rt.replaces } : {}),
      }),
    );
    if (runtime.get(key) !== rt) {
      // Durdur came while the upload was being opened: close it again. It is kept, marked halted, until the
      // Brain has answered, so a lost abort is sent again.
      if (!("skipped" in started)) {
        save({
          slug: item.slug,
          uploadId: started.upload.id,
          batch: item.batch,
          name: item.name,
          path: item.path,
          size: item.bytes,
          lastModified: rt.lastModified,
          sha256: rt.sha256 as string,
          at: Date.now(),
          halted: true,
        });
        abortOpen(item.slug, started.upload.id);
      }
      return;
    }
    if ("skipped" in started) {
      runtime.delete(key);
      patch(key, { phase: "seen" });
      return;
    }
    rt.uploadId = started.upload.id;
    rt.total = started.upload.parts ?? 1;
    rt.done = new Set(started.upload.done);
    save({
      slug: item.slug,
      uploadId: started.upload.id,
      batch: item.batch,
      name: item.name,
      path: item.path,
      size: item.bytes,
      lastModified: rt.lastModified,
      sha256: rt.sha256 as string,
      at: Date.now(),
    });
    toParts(key);
  }

  function toParts(key: string) {
    const rt = runtime.get(key);
    if (!rt) return;
    const total = rt.total ?? 1;
    rt.queue = Array.from({ length: total }, (_, i) => i + 1).filter((n) => !rt.done.has(n));
    rt.stage = "parts";
    patch(key, { parts: { done: rt.done.size, total } });
  }

  async function onePart(key: string, n: number) {
    const item = itemOf(key);
    const rt = runtime.get(key);
    if (!item || !rt || !rt.uploadId) return;
    const size = partBytes();
    const body = await sliceOf(rt.source, (n - 1) * size, Math.min(n * size, item.bytes));
    try {
      await retrying(() => api.sendPart(item.slug, rt.uploadId as string, n, body));
    } finally {
      rt.out -= 1;
    }
    rt.done.add(n);
    if (runtime.get(key) !== rt) return;
    patch(key, { parts: { done: rt.done.size, total: rt.total ?? 1 } });
  }

  async function finish(key: string) {
    const item = itemOf(key);
    const rt = runtime.get(key);
    if (!item || !rt || !rt.uploadId) return;
    try {
      const reply = await retrying(() => api.finishUpload(item.slug, rt.uploadId as string));
      forget(rt.uploadId);
      runtime.delete(key);
      if ("skipped" in reply) patch(key, { phase: "seen" });
      else patch(key, { phase: "kept", id: reply.id });
    } catch (cause) {
      // Parts the Brain does not have: send those, then finish again (a few times at most).
      if (cause instanceof ApiFailure && cause.code === "parts_missing" && rt.gaps < 3) {
        rt.gaps += 1;
        rt.queue = cause.missing ?? [];
        for (const n of rt.queue) rt.done.delete(n);
        rt.stage = "parts";
        patch(key, { finishing: false, parts: { done: rt.done.size, total: rt.total ?? 1 } });
        return;
      }
      throw cause;
    }
  }

  // ---------- what the person does ----------
  function retry(key: string) {
    const rt = runtime.get(key);
    const item = itemOf(key);
    if (!rt || item?.phase !== "failed") return;
    rt.stage = "idle";
    rt.resume = rt.uploadId !== undefined;
    // A file whose hash never came is hashed again first.
    patch(key, {
      phase: rt.sha256 === undefined && !rt.resume ? "hashing" : "waiting",
      code: undefined,
      finishing: false,
    });
    void hashLoop();
    pump();
  }

  function retryAll(slug: string) {
    for (const i of items) if (i.slug === slug && i.phase === "failed") retry(i.key);
  }

  /**
   * Durdur: for the drop (no key) or one file. Files still hashing or waiting are dropped and never sent; an
   * open parts upload is aborted and its saved entry forgotten. A one-call send in flight is let finish.
   */
  function stop(slug: string, key?: string) {
    const targets = items.filter(
      (i) => i.slug === slug && (key === undefined || i.key === key) && stoppable(i),
    );
    if (targets.length === 0) return;
    for (const i of targets) {
      const rt = runtime.get(i.key);
      // A finish call in flight is let go on.
      if (rt?.stage === "finishing") continue;
      runtime.delete(i.key);
      // A file the Brain already had: the tells not yet sent are dropped and the line stays "seen".
      if (i.telling === true && i.phase === "seen") {
        patch(i.key, { telling: false });
        continue;
      }
      // The abort is kept until the Brain answers, so one lost on the way is sent again.
      if (rt?.uploadId !== undefined) abortOpen(slug, rt.uploadId);
      patch(i.key, { phase: "halted", parts: undefined, inParts: false });
    }
    pump();
  }

  /**
   * Yeni sürüm of a big file (B10D): the file goes the way a drop's big file does (hash, start with `replaces`,
   * parts four at a time, each retried, finish), but alone and out of the Ekle panel's list. Returns its key.
   */
  function replaceFile(slug: string, recordId: string, file: File): string {
    const key = `f${++counter}`;
    items = [
      ...items,
      {
        key,
        slug,
        name: file.name,
        path: "",
        file,
        batch: crypto.randomUUID(),
        phase: "hashing",
        bytes: file.size,
        replaces: recordId,
      },
    ];
    runtime.set(key, {
      source: { kind: "blob", blob: file },
      lastModified: file.lastModified,
      stage: "idle",
      queue: [],
      out: 0,
      done: new Set(),
      resume: false,
      gaps: 0,
      replaces: recordId,
    });
    changedAt = Date.now();
    stalled = false;
    emit();
    void hashLoop();
    return key;
  }

  /**
   * What became of a new version: it resolves when the file is kept, seen or stopped, and rejects with the call's
   * own failure when it failed or was refused. A failed one stays (its parts go on with `retry`); the others leave
   * the queue as they are told.
   */
  function outcome(
    key: string,
  ): Promise<{ phase: "kept"; id: string } | { phase: "seen" } | { phase: "halted" }> {
    return new Promise((resolve, reject) => {
      const look = () => {
        const item = itemOf(key);
        if (!item) return false;
        const gone = () =>
          void Promise.resolve().then(() => {
            items = items.filter((i) => i.key !== key);
            causes.delete(key);
            emit();
          });
        if (item.phase === "kept") resolve({ phase: "kept", id: item.id as string });
        else if (item.phase === "seen") resolve({ phase: "seen" });
        else if (item.phase === "halted") resolve({ phase: "halted" });
        else if (item.phase === "failed") return (reject(causes.get(key)), true);
        else if (item.phase === "refused") reject(causes.get(key));
        else return false;
        gone();
        return true;
      };
      if (look()) return;
      const off = () => listeners.delete(check);
      const check = () => {
        if (look()) off();
      };
      listeners.add(check);
    });
  }

  /** Lets go of a new version that failed (its upload is aborted, its line leaves). */
  function discard(key: string) {
    const item = itemOf(key);
    if (!item) return;
    if (stoppable(item)) return stop(item.slug, key);
    const rt = runtime.get(key);
    runtime.delete(key);
    causes.delete(key);
    if (rt?.uploadId !== undefined) abortOpen(item.slug, rt.uploadId);
    items = items.filter((i) => i.key !== key);
    emit();
  }

  function refresh() {
    changedAt = Date.now();
    stalled = false;
    emit();
  }

  function clear(slug: string) {
    const gone = items.filter((i) => i.slug === slug && (stalled || !moving(i)));
    for (const i of gone) {
      const rt = runtime.get(i.key);
      runtime.delete(i.key);
      // A line that stood for a stopped upload is let go: its parts are thrown away.
      const s =
        i.phase === "stopped"
          ? saved().find(
              (x) => !x.halted && x.slug === slug && x.name === i.name && x.size === i.bytes,
            )
          : undefined;
      const uploadId = s?.uploadId ?? (i.phase === "failed" ? rt?.uploadId : undefined);
      if (uploadId) {
        forget(uploadId);
        void api.abortUpload(slug, uploadId).catch(() => {});
      }
    }
    const goneKeys = new Set(gone.map((i) => i.key));
    items = items.filter((i) => !goneKeys.has(i.key));
    if (!items.some((i) => i.slug === slug)) writeMine(slug, null);
    hidden = { ...hidden, [slug]: 0 };
    emit();
  }

  // ---------- asking how far the Brain has read each drop ----------
  let timer: ReturnType<typeof setInterval> | null = null;
  function startPolling() {
    const want = anyMoving();
    if (want && timer === null) {
      timer = setInterval(poll, opt.pollMs);
    } else if (!want && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  // One ask at a time: a slow answer never lets the next tick pile a second one on it.
  let polling = false;
  async function poll() {
    if (polling) return;
    polling = true;
    try {
      await pollOnce();
    } finally {
      polling = false;
    }
  }

  async function pollOnce() {
    if (Date.now() - changedAt > IDLE_MS) {
      stalled = true;
      emit();
      return;
    }
    const asked = new Map<string, string>();
    for (const i of items) if (i.phase === "kept" && !atRest(i.line)) asked.set(i.batch, i.slug);
    for (const [batch, slug] of asked) {
      try {
        const [count, lines] = await Promise.all([api.batch(slug, batch), allLines(slug, batch)]);
        const byId = new Map(lines.map((f) => [f.id, f]));
        let changed = false;
        items = items.map((i) => {
          const line = i.id ? byId.get(i.id) : undefined;
          if (!line || JSON.stringify(line) === JSON.stringify(i.line)) return i;
          changed = true;
          return { ...i, line };
        });
        if (JSON.stringify(counts[batch]) !== JSON.stringify(count.counts)) {
          counts = { ...counts, [batch]: count.counts };
          changed = true;
        }
        // The drop this browser started moved (or settled): its mark is kept fresh, or let go.
        if (readMine()[slug]?.batch === batch) {
          if (count.settled) writeMine(slug, null);
          else if (changed) writeMine(slug, { batch, at: Date.now() });
        }
        if (changed) {
          changedAt = Date.now();
          emit();
        }
      } catch {
        // A failed ask is asked again at the next tick.
      }
    }
  }

  /** At most 20 pages of 500 lines: the lines past 10,000 of one drop are not followed. */
  async function allLines(slug: string, batch: string): Promise<FileLine[]> {
    const lines: FileLine[] = [];
    let after: string | undefined;
    for (let page = 0; page < 20; page++) {
      const reply = await api.files(slug, batch, after);
      lines.push(...reply.files);
      after = reply.next;
      if (after === undefined) break;
    }
    return lines;
  }

  // ---------- after a reload: the drop that was still running ----------
  const reopened = new Set<string>();
  /**
   * A reload loses the lines of a drop that is still being read. Once for each Brain, the drop this browser
   * started last is asked for (never the Brain's newest, which may be a colleague's); if it is not settled, moved
   * in the last 10 minutes and has no file still being sent (a reload cut those sends: that drop is left to the
   * list of last drops, "Yarım kaldı"), its files come back as lines of the Ekle panel, with their steps, and the
   * polling goes on. Nothing is made when the person has already picked or started something here.
   */
  async function reopen(slug: string): Promise<void> {
    if (reopened.has(slug)) return;
    reopened.add(slug);
    if (items.some((i) => i.slug === slug) || plans[slug] !== undefined) return;
    const mine = readMine()[slug];
    if (mine === undefined) return;
    if (Date.now() - mine.at > REOPEN_WITHIN_MS) {
      writeMine(slug, null);
      return;
    }
    try {
      const newest = { id: mine.batch };
      const [count, lines] = await Promise.all([
        api.batch(slug, newest.id),
        allLines(slug, newest.id),
      ]);
      if (count.settled || lines.length === 0 || (count.counts["upload:sending"] ?? 0) > 0) {
        writeMine(slug, null);
        return;
      }
      if (items.some((i) => i.slug === slug) || plans[slug] !== undefined) return;
      const back: Item[] = lines.map((f) => ({
        key: `f${++counter}`,
        slug,
        name: f.name,
        path: "",
        file: null,
        batch: newest.id,
        phase: "kept" as const,
        bytes: f.bytes ?? 0,
        id: f.id,
        line: f,
      }));
      items = [...items, ...back];
      made = { ...made, [slug]: newest.id };
      counts = { ...counts, [newest.id]: count.counts };
      changedAt = Date.now();
      emit();
    } catch {
      // Nothing is shown of a drop that cannot be read: the list of last drops is still there.
    }
  }

  // ---------- leaving the page ----------
  if (typeof window !== "undefined") {
    window.addEventListener("beforeunload", (event) => {
      if (
        items.some(
          (i) =>
            i.phase === "hashing" ||
            i.phase === "waiting" ||
            i.phase === "sending" ||
            i.telling === true,
        )
      ) {
        event.preventDefault();
      }
    });
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => snapshot,
    configure(next: Options) {
      opt = { ...opt, ...next };
      startPolling();
    },
    plan,
    start,
    cancel,
    takeOut,
    takeOutFolder,
    retry,
    retryAll,
    stop,
    reopen,
    replaceFile,
    outcome,
    discard,
    refresh,
    clear,
    /** What the storage read says is left of the Brain's room (null: unknown). Files larger than it are refused at start. */
    setRoom(slug: string, left: number | null) {
      if (left === null) room.delete(slug);
      else room.set(slug, left);
    },
    /** Forgets everything (for tests, which share this page's queue). */
    reset() {
      room.clear();
      items = [];
      hidden = {};
      counts = {};
      plans = {};
      made = {};
      nothing = {};
      resumedKeys.clear();
      reopened.clear();
      opening.clear();
      planRuntime.clear();
      stalled = false;
      runtime.clear();
      batches.clear();
      pendingSeen.clear();
      emit();
    },
    /** The most requests that were out at one moment (for tests). */
    peak: () => peak,
  };
}

export type UploadStore = ReturnType<typeof createUploadStore>;

/** The queue of this page. */
export const uploads: UploadStore = createUploadStore();
