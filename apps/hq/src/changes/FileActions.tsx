// The three verbs on a file, under "…" (rare and dangerous actions sit far from the daily ones, design 5):
// Yeniden ayır, Yeni sürüm, Kaldır, and the Brain's Değişiklikler. A verb opens its own small form under the line.
// Esc lets go of the form first, then of the list. Props `{ slug, recordId, title }`; B2b mounts it too.

import { MAX_UPLOAD_BYTES } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { brainQuery } from "../api/queries.js";
import { usePanel } from "../shell/panel.js";
import { button } from "../ui/bits.js";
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
  const archived = brain?.brain.state === "archived";
  const [listed, setListed] = useState(false);
  const [mode, setMode] = useState<Mode>(null);
  const [area, setArea] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ text: string; change?: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const sent = useRef(false);
  const dots = useRef<HTMLButtonElement>(null);

  const letGo = () => {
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
  const replace = () => {
    if (file === null) return setProblem(FILE.noFile);
    // Over 50 MB the one-call upload cannot take it: said before any call.
    if (file.size > MAX_UPLOAD_BYTES) return setProblem(FILE.tooBig);
    const chosen = file;
    void run(async () => {
      const form = new FormData();
      form.set("file", chosen, chosen.name);
      form.set("batch_id", crypto.randomUUID());
      form.set("path", "");
      form.set("last_modified", String(chosen.lastModified));
      form.set("replaces", recordId);
      let reply: Awaited<ReturnType<typeof api.upload>>;
      try {
        reply = await api.upload(slug, form);
      } catch (error) {
        if (failureCode(error) === "bad_request") {
          sent.current = false;
          setBusy(false);
          return setProblem(FILE.cannot);
        }
        throw error;
      }
      setMode(null);
      setFile(null);
      if ("skipped" in reply) return setDone({ text: FILE.seen });
      // The reply does not say whether the set was made: a file whose old one could not be replaced any more is
      // kept as an ordinary file. The list tells: the set that names the new file is there, or it is not.
      const newId = reply.id;
      let kept: boolean | null = null;
      try {
        const sets = await api.changes(slug, { limit: 10 });
        kept = sets.sets.some((s) => s.kind === "replace_file" && s.new_record_id === newId);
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
                panel.open("changes", { slug });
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
                setProblem(next !== null && next.size > MAX_UPLOAD_BYTES ? FILE.tooBig : null);
              }}
              className={field}
            />
          </label>
          <Buttons go={busy ? FILE.sending : FILE.send} busy={busy} onCancel={letGo} />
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
        <div role="status" className="grid gap-2 leading-normal">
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
