// The three verbs on a file, under "…" (rare and dangerous actions sit far from the daily ones, design 5):
// Yeniden ayır, Yeni sürüm, Kaldır, and the Brain's Değişiklikler. A verb opens its own small form under the line.
// Esc lets go of the form first, then of the list. Props `{ slug, recordId, title }`; B2b mounts it too.

import { isClosedLife, MAX_FILE_BYTES, MAX_UPLOAD_BYTES } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { api, failureCode } from "../api/client.js";
import { brainQuery } from "../api/queries.js";
import { usePanel } from "../shell/panel.js";
import { button } from "../ui/bits.js";
import { useUploadStore } from "../upload/useUpload.js";
import { refreshAfterChange } from "./after.js";
import { FILE, W } from "./words.js";

type Mode = "resort" | "replace" | "remove" | null;
const field =
  "w-full border border-grey-3 bg-night px-2.5 py-2 text-name text-paper outline-none focus:border-grey-6";

export function FileActions({
  slug,
  recordId,
  title,
}: {
  slug: string;
  recordId: string;
  title: string;
}) {
  const queries = useQueryClient();
  const panel = usePanel();
  const ids = useId();
  const brain = useQuery(brainQuery(slug)).data;
  const archived = brain !== undefined && isClosedLife(brain.brain.life);
  const [listed, setListed] = useState(false);
  const [mode, setMode] = useState<Mode>(null);
  const [area, setArea] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  // A file over 50 MB goes through the queue of the Ekle panel (parts four at a time, each retried, resumed).
  const store = useUploadStore();
  const queued = useSyncExternalStore(store.subscribe, store.snapshot);
  const [bigKey, setBigKey] = useState<string | null>(null);
  const bigItem = queued.items.find((i) => i.key === bigKey);
  const parts = bigItem?.parts ? `${bigItem.parts.done} / ${bigItem.parts.total}` : null;
  const [done, setDone] = useState<{ text: string; change?: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const sent = useRef(false);
  const dots = useRef<HTMLButtonElement>(null);
  const status = useRef<HTMLDivElement>(null);
  // A verb that went through removes its own form (and the pressed button): the focus goes to the answer.
  useEffect(() => {
    if (done !== null) status.current?.focus();
  }, [done]);

  const letGo = () => {
    // Vazgeç on a send in parts stops it (the upload is aborted) or, when it failed, drops what was sent.
    if (bigKey !== null) {
      store.discard(bigKey);
      setBigKey(null);
    }
    if (mode !== null) setMode(null);
    else setListed(false);
    setProblem(null);
    dots.current?.focus();
  };
  const choose = (next: Exclude<Mode, null>) => {
    setMode(next);
    setListed(false);
    setDone(null);
    setProblem(null);
  };
  const refuse = (error: unknown) => {
    sent.current = false;
    setBusy(false);
    setProblem(FILE.refused[failureCode(error)] ?? FILE.other);
  };
  // One call a press: the ref is set before the call and let go of only when it fails.
  const run = async (work: () => Promise<void>) => {
    if (sent.current) return;
    sent.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await work();
      sent.current = false;
      setBusy(false);
      refreshAfterChange(queries, slug);
    } catch (error) {
      refuse(error);
    }
  };

  const resort = () => {
    if (area === "") return setProblem(FILE.noArea);
    void run(async () => {
      await api.resortFile(slug, recordId, { hint: area });
      setMode(null);
      setDone({ text: FILE.moved });
    });
  };
  const remove = () =>
    void run(async () => {
      const reply = await api.removeFile(slug, recordId);
      setMode(null);
      setDone({ text: FILE.removed, change: reply.change_set_id });
    });
  /** The replace_file set of this file that was made since the press (a minute of grace for the clocks). */
  const madeSince = async (pressed: number, newId?: string) => {
    const list = await api.changes(slug, { limit: 50 });
    return list.sets.some((s) =>
      newId !== undefined
        ? s.kind === "replace_file" && s.new_record_id === newId
        : s.kind === "replace_file" &&
          s.record_id === recordId &&
          Date.parse(s.made_at) >= pressed - 60_000,
    );
  };
  const replace = () => {
    if (file === null) return setProblem(FILE.noFile);
    // Over the limit of one file: said before any call.
    if (file.size > MAX_FILE_BYTES) return setProblem(FILE.tooBig);
    const chosen = file;
    const pressed = Date.now();
    void run(async () => {
      let key = bigKey;
      let reply: { skipped: "seen" } | { id: string };
      try {
        if (chosen.size > MAX_UPLOAD_BYTES) {
          // Pressed again after a failure with the same file: its parts go on, only the missing ones are sent.
          const old = queued.items.find((i) => i.key === bigKey);
          if (key !== null && old?.phase === "failed" && old.file === chosen) store.retry(key);
          else {
            if (key !== null) store.discard(key);
            key = store.replaceFile(slug, recordId, chosen);
            setBigKey(key);
          }
          const out = await store.outcome(key);
          setBigKey(null);
          // Vazgeç came: nothing is said, nothing is kept.
          if (out.phase === "halted") return;
          reply = out.phase === "seen" ? { skipped: "seen" } : { id: out.id };
        } else {
          const form = new FormData();
          form.set("file", chosen, chosen.name);
          form.set("batch_id", crypto.randomUUID());
          form.set("path", "");
          form.set("last_modified", String(chosen.lastModified));
          form.set("replaces", recordId);
          reply = await api.upload(slug, form);
        }
      } catch (error) {
        if (failureCode(error) === "bad_request") {
          sent.current = false;
          setBusy(false);
          setBigKey(null);
          return setProblem(FILE.cannot);
        }
        // A lost reply: the file may be kept and its set written. Look before offering another try.
        if (failureCode(error) === "no_answer") {
          let found = false;
          try {
            found = await madeSince(pressed);
          } catch {
            found = false;
          }
          if (found) {
            if (key !== null) store.discard(key);
            setBigKey(null);
            setMode(null);
            setFile(null);
            return setDone({ text: FILE.reading });
          }
        }
        throw error;
      }
      setMode(null);
      setFile(null);
      if ("skipped" in reply) {
        // The Brain had this file: was it kept as the new version meanwhile (a first try whose reply was lost)?
        let found = false;
        try {
          found = await madeSince(pressed);
        } catch {
          found = false;
        }
        return setDone({ text: found ? FILE.reading : FILE.seen });
      }
      // The reply does not say whether the set was made: a file whose old one could not be replaced any more is
      // kept as an ordinary file. The list tells: the set that names the new file is there, or it is not.
      let kept: boolean | null = null;
      try {
        kept = await madeSince(pressed, reply.id);
      } catch {
        kept = null;
      }
      setDone({ text: kept === false ? FILE.ordinary : FILE.reading });
    });
  };

  const verb = (label: string, next: Exclude<Mode, null>) => (
    <li>
      <button
        type="button"
        onClick={() => choose(next)}
        className="flex h-8 w-full cursor-pointer items-center px-2.5 text-left text-name hover:bg-grey-2"
      >
        {label}
      </button>
    </li>
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc only lets go of what the buttons inside opened
    <div
      className="grid gap-2"
      onKeyDown={(e) => {
        if (e.key === "Escape" && (listed || mode !== null)) {
          e.preventDefault();
          e.stopPropagation();
          letGo();
        }
      }}
    >
      <div>
        <button
          ref={dots}
          type="button"
          aria-label={FILE.menu}
          aria-expanded={listed}
          onClick={() => setListed(!listed)}
          className={`${button()} w-9 justify-center px-0`}
        >
          {FILE.more}
        </button>
      </div>
      {listed && (
        <ul
          aria-label={FILE.menu}
          className="grid w-fit min-w-44 border border-grey-3 bg-grey-1 py-1"
        >
          {!archived && verb(FILE.resort, "resort")}
          {!archived && verb(FILE.replace, "replace")}
          {!archived && verb(FILE.remove, "remove")}
          <li>
            <button
              type="button"
              onClick={() => {
                setListed(false);
                panel.open("changes", { slug, recordId });
              }}
              className="flex h-8 w-full cursor-pointer items-center px-2.5 text-left text-name hover:bg-grey-2"
            >
              {W.changes}
            </button>
          </li>
        </ul>
      )}

      {mode === "resort" && (
        <form
          aria-label={FILE.resort}
          className="grid gap-2 border border-grey-3 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            resort();
          }}
        >
          <label htmlFor={`${ids}-area`} className="grid gap-1 text-num text-grey-5">
            {FILE.area}
            <select
              id={`${ids}-area`}
              // biome-ignore lint/a11y/noAutofocus: the person chose this verb to use its field
              autoFocus
              value={area}
              onChange={(e) => setArea(e.target.value)}
              className={field}
            >
              <option value="" />
              {(brain?.sections ?? []).map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <Buttons go={busy ? FILE.moving : FILE.move} busy={busy} onCancel={letGo} />
        </form>
      )}
      {mode === "replace" && (
        <form
          aria-label={FILE.replace}
          className="grid gap-2 border border-grey-3 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            replace();
          }}
        >
          <label htmlFor={`${ids}-file`} className="grid gap-1 text-num text-grey-5">
            {FILE.pickFile}
            <input
              id={`${ids}-file`}
              // biome-ignore lint/a11y/noAutofocus: the person chose this verb to use its field
              autoFocus
              type="file"
              onChange={(e) => {
                const next = e.target.files?.[0] ?? null;
                setFile(next);
                setProblem(next !== null && next.size > MAX_FILE_BYTES ? FILE.tooBig : null);
              }}
              className={field}
            />
          </label>
          <Buttons
            go={busy ? (parts === null ? FILE.sending : `${FILE.sending} ${parts}`) : FILE.send}
            busy={busy}
            onCancel={letGo}
          />
        </form>
      )}
      {mode === "remove" && (
        <fieldset aria-label={FILE.remove} className="grid min-w-0 gap-2 border border-grey-3 p-3">
          <p className="leading-normal">{FILE.confirm}</p>
          <p className="break-words text-num text-grey-5">{title}</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={remove} className={button(true)}>
              {FILE.removeDo}
            </button>
            {/* The focus starts on Vazgeç: a keyboard press on Enter never removes a file by accident. */}
            <button
              type="button"
              // biome-ignore lint/a11y/noAutofocus: the person chose Kaldır, and the safe answer is first
              autoFocus
              onClick={letGo}
              className={button()}
            >
              {FILE.cancel}
            </button>
          </div>
        </fieldset>
      )}

      {problem !== null && (
        <p role="alert" className="text-name leading-normal text-risk">
          {problem}
        </p>
      )}
      {done !== null && (
        <div
          ref={status}
          tabIndex={-1}
          role="status"
          className="grid gap-2 leading-normal outline-none"
        >
          <p>{done.text}</p>
          {done.change !== undefined && (
            <div>
              <button
                type="button"
                className={button()}
                onClick={() => panel.open("change", { slug, id: done.change as string })}
              >
                {FILE.openChange}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Buttons({ go, busy, onCancel }: { go: string; busy: boolean; onCancel: () => void }) {
  return (
    <div className="flex gap-2">
      <button type="submit" disabled={busy} className={`${button(true)} disabled:cursor-default`}>
        {go}
      </button>
      <button type="button" onClick={onCancel} className={button()}>
        {FILE.cancel}
      </button>
    </div>
  );
}
