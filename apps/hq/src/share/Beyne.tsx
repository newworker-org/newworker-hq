// Beyne sor on the prospect's page (screen book sitting 2, part D; sheet 07 of 14 Dec): a button fixed at the bottom
// right ("‹Şirket› Beynine sor", 48 high; the foot's full width under 640), and the chat screen it opens, where the
// one bar of the composer stands. The talk lives in this component's state only: nothing is stored, and a closed page forgets it. Every word is
// in words.ts (B). The link's questions (F11.3) come with the page as `state`: "Kalan soru 17" in the top row, the
// spent sentence with its number, and no button at all on a link that takes no questions (SharePage decides that). With none left the button reads
// "Soru hakkı bitti" and is closed.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { monthName } from "../ui/dates.js";
import { LAYER } from "../ui/layers.js";
import { BareButton } from "../ui/parts/Bare.js";
import { Composer } from "../ui/parts/Composer.js";
import { Glyph } from "../ui/parts/Glyph.js";
import { Alive } from "../upload/Alive.js";
import { AskError, type Claim, readAnswer, readClaim, sendQuestion } from "./ask.js";
import { B, countOf, example, source as sourceName } from "./words.js";

const MAX = 500;
/** An answer is read again this often while it is written. */
export const POLL_MS = 700;
const SLOW_MS = 10_000;
const FOLD_MS = 180;
const COPIED_MS = 2000;
const NOTE_W = 360;

type Source = { id: string; claim: Claim | null };
type Known = { sentence: string; ns: number[] };
type Say = "busy" | "fast" | "failed" | "offline";
type Turn = {
  key: number;
  q: string;
  status: "work" | "msg" | "done";
  slow?: boolean;
  say?: Say;
  found?: boolean;
  known?: Known[];
  sources?: Source[];
  /** Only the turn that has just come arrives with motion. */
  fresh?: boolean;
};
type Note = { key: number; n: number; left: number; above: number; below: number };

const SAYS: Record<Say, string> = {
  busy: B.busy,
  fast: B.fast,
  failed: B.failed,
  offline: B.offline,
};

/** The next sentence arrives 280 ms after the one before; static names, so the styles find them. */
const AFTER = [
  "",
  "[--after:280ms]",
  "[--after:560ms]",
  "[--after:840ms]",
  "[--after:1120ms]",
  "[--after:1400ms]",
  "[--after:1680ms]",
  "[--after:1960ms]",
];
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const siteOf = (url: string | null | undefined): string | null => {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.hostname : null;
  } catch {
    return null;
  }
};
/** "2026-12-03" becomes "3 Ara 2026": the day as the paper has it, in no time zone. */
const dayOf = (day: string) => {
  const [year = "", month = "", date = ""] = day.split("-");
  return `${Number(date)} ${monthName(`${year}-${month}`)} ${year}`;
};
const safeUrl = (url: string | null | undefined) => (siteOf(url) ? (url as string) : null);

export function Beyne({
  token,
  code,
  name,
  state,
}: {
  token: string;
  code: string;
  name: string;
  /** The link's questions when the page opened (`ask` of the page read); left out by an older server. */
  state?: { on: boolean; cap: number; left: number } | undefined;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<"closed" | "open" | "closing">("closed");
  const [left, setLeft] = useState<number | null>(state ? state.left : null);
  const [bad, setBad] = useState<"spent" | "closed" | null>(
    state && state.left === 0 ? "spent" : null,
  );
  const [note, setNote] = useState<Note | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const seq = useRef(0);
  const alive = useRef(true);
  const folding = useRef<ReturnType<typeof setTimeout> | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const talk = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const noteBox = useRef<HTMLDivElement>(null);
  const pressed = useRef<HTMLElement | null>(null);
  const opener = useRef<HTMLDivElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (folding.current) clearTimeout(folding.current);
    };
  }, []);

  const patch = useCallback((key: number, change: Partial<Turn>) => {
    if (!alive.current) return;
    setTurns((ts) => ts.map((t) => (t.key === key ? { ...t, ...change } : t)));
  }, []);

  const shown = phase !== "closed";
  const open = useCallback(() => {
    if (folding.current) {
      clearTimeout(folding.current);
      folding.current = null;
    }
    setPhase("open");
  }, []);
  const fold = useCallback(() => {
    setNote(null);
    setPhase((p) => (p === "open" ? "closing" : p));
    if (folding.current) clearTimeout(folding.current);
    folding.current = setTimeout(() => {
      folding.current = null;
      setPhase("closed");
    }, FOLD_MS);
  }, []);

  // The chat opens with the cursor in its field; it closes with the focus back on the button.
  useEffect(() => {
    if (phase === "open") field.current?.focus({ preventScroll: true });
    if (phase === "closing")
      opener.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [phase]);

  const ask = useCallback(
    async (given?: string) => {
      const q = (given ?? text).trim();
      if (!q || bad) return;
      const key = ++seq.current;
      setTurns((ts) => [
        ...ts.filter((t) => !(t.status === "msg" && t.q === q)),
        { key, q, status: "work", fresh: true },
      ]);
      setText("");
      setNote(null);
      open();
      const slow = setTimeout(() => patch(key, { slow: true }), SLOW_MS);
      try {
        const sent = await sendQuestion(token, code, q);
        const id = sent.id;
        if (sent.left !== null && alive.current) setLeft(sent.left);
        let read = await readAnswer(token, code, id);
        while (read.state === "pending") {
          await sleep(POLL_MS);
          if (!alive.current) return;
          read = await readAnswer(token, code, id);
        }
        if (read.state === "failed") throw new AskError("failed");
        const claims = await Promise.all(read.sources.map((s) => readClaim(token, code, s)));
        const sources = read.sources.map((id2, i) => ({ id: id2, claim: claims[i] ?? null }));
        const known = read.known.map((k) => ({
          sentence: k.sentence,
          ns: [...new Set(k.facts)]
            .map((f) => read.sources.indexOf(f) + 1)
            .filter((n) => n > 0)
            .sort((a, b) => a - b),
        }));
        patch(key, {
          status: "done",
          found: read.found === true && known.length > 0,
          known,
          sources,
          fresh: true,
        });
      } catch (err) {
        if (!alive.current) return;
        const why = err instanceof AskError ? err.refusal : "failed";
        if (why === "spent" || why === "closed" || why === "off") {
          // The question never counted: it leaves the talk, and the bar says why. Earlier answers stay.
          setTurns((ts) => ts.filter((t) => t.key !== key));
          setBad(why === "spent" ? "spent" : "closed");
          if (why === "spent") setLeft((l) => (l === null ? l : 0));
        } else {
          patch(key, { status: "msg", say: why });
          // Busy, too fast and offline give the question back to the field.
          if (why !== "failed") setText(q);
        }
      } finally {
        clearTimeout(slow);
      }
    },
    [text, bad, token, code, open, patch],
  );

  // Esc closes the note first, then the chat.
  useEffect(() => {
    if (phase !== "open") return;
    const keys = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (note) setNote(null);
      else fold();
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [phase, note, fold]);

  // A press elsewhere closes the note.
  useEffect(() => {
    if (!note) return;
    const away = (event: PointerEvent) => {
      const at = event.target as Element | null;
      if (at?.closest("[data-note], [data-source]")) return;
      setNote(null);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [note]);

  // The newest turn comes to the top of the column.
  const count = turns.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the scroll follows the number of turns and the chat opening
  useLayoutEffect(() => {
    const box = talk.current;
    if (!box || phase !== "open") return;
    const last = box.querySelector<HTMLElement>("[data-turn]:last-of-type");
    box.scrollTop = last ? Math.max(0, last.offsetTop - 32) : 0;
  }, [count, phase === "open"]);

  const doneKeys = turns.map((t) => `${t.key}${t.status}`).join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: an answer arriving brings its turn into view
  useLayoutEffect(() => {
    const box = talk.current;
    const last = box?.querySelector<HTMLElement>("[data-turn]:last-of-type");
    if (box && last) box.scrollTop = Math.max(0, last.offsetTop - 32);
  }, [doneKeys]);

  // The note stands just under what was pressed, or above it when there is no room before the composer.
  const place = note?.key === undefined ? null : note;
  useLayoutEffect(() => {
    const box = noteBox.current;
    if (!place || !box) return;
    const h = box.offsetHeight;
    const floor = (dock.current?.getBoundingClientRect().top ?? window.innerHeight) - 16;
    const top = place.below + h <= floor ? place.below : place.above - h;
    // Where the note stands comes from where the reader pressed, so it is not the look's: two --note-* properties.
    box.style.setProperty("--note-top", `${Math.round(top)}px`);
    box.style.setProperty("--note-left", `${Math.round(place.left)}px`);
  }, [place]);

  const press = (key: number, n: number) => {
    const at = pressed.current?.getBoundingClientRect();
    if (note && note.key === key && note.n === n) {
      setNote(null);
      return;
    }
    const col = column.current?.getBoundingClientRect();
    const x = at?.left ?? col?.left ?? 0;
    const left = col ? Math.max(col.left, Math.min(col.right - NOTE_W, x)) : x;
    setNote({ key, n, left, above: (at?.top ?? 0) - 8, below: (at?.bottom ?? 0) + 8 });
  };

  const copy = (t: Turn) => {
    const words = (t.known ?? []).map((k) => k.sentence).join(" ");
    try {
      navigator.clipboard?.writeText(words).catch(() => {});
    } catch {
      /* a browser may refuse */
    }
    setCopied(t.key);
    setTimeout(() => alive.current && setCopied((c) => (c === t.key ? null : c)), COPIED_MS);
  };

  const off =
    bad === "closed"
      ? B.closed
      : bad === "spent"
        ? state && state.cap > 0
          ? B.spentOf(state.cap)
          : B.spent
        : undefined;
  const spentWord = bad === "spent";
  const noted = note ? turns.find((t) => t.key === note.key)?.sources?.[note.n - 1] : undefined;

  return (
    <>
      <section
        aria-label={B.label}
        hidden={!shown}
        data-chat={phase}
        className={`fixed inset-0 ${LAYER.window} flex flex-col bg-night ${phase === "closing" ? "chat-down" : "chat-up"}`}
      >
        <header className="flex h-16 flex-none items-center pr-8 pl-5">
          <BareButton
            onPress={fold}
            title={`${B.back}  Esc`}
            className="flex h-8 items-center gap-2 px-3 text-name text-grey-6 hov:bg-grey-1 hov:text-paper prs:bg-grey-2"
          >
            <Glyph name="back" />
            <span>{B.back}</span>
          </BareButton>
          {left !== null && (
            <p data-left="" className="ml-auto text-name text-grey-5">
              {B.left} <b className="num font-medium text-paper">{left}</b>
            </p>
          )}
        </header>
        <div
          ref={talk}
          aria-live="polite"
          onScroll={() => setNote(null)}
          onClickCapture={(event) => {
            pressed.current = (event.target as Element).closest<HTMLElement>("[data-source]");
          }}
          className="mb-[120px] min-h-0 flex-1 overflow-y-auto"
        >
          <div
            ref={column}
            className="mx-auto flex min-h-full w-[720px] max-w-[calc(100%-32px)] flex-col pt-8 pb-12 min-[2200px]:w-[800px]"
          >
            {turns.length === 0 ? (
              <div className="my-auto">
                <p className="lbl pb-2 text-grey-5">{B.samples}</p>
                {B.starters.map((s) => (
                  <BareButton
                    key={s}
                    onPress={() => ask(s)}
                    className="-ml-3 flex h-12 w-[calc(100%+24px)] items-center gap-3 px-3 text-left text-lead text-grey-6 hov:bg-grey-1 hov:text-paper prs:bg-grey-2"
                  >
                    <span className="min-w-0 flex-1 truncate">{s}</span>
                    <Glyph name="go" className="text-grey-5" />
                  </BareButton>
                ))}
              </div>
            ) : (
              turns.map((t) => (
                <TurnView
                  key={t.key}
                  t={t}
                  noted={note?.key === t.key ? note.n : 0}
                  copied={copied === t.key}
                  onSource={(n) => press(t.key, n)}
                  onCopy={() => copy(t)}
                  onAgain={() => ask(t.q)}
                />
              ))
            )}
          </div>
        </div>
        <p className="num pointer-events-none absolute inset-x-0 bottom-3 text-center text-grey-5">
          {B.line}
        </p>
      </section>

      {/* The button: bottom right at the page's margin; under 640 it spans the foot. The chat has its own bar. */}
      <div
        ref={opener}
        hidden={phase === "open"}
        className={`fixed right-gutter bottom-gutter ${LAYER.strip} max-[639px]:left-gutter`}
      >
        <BareButton
          onPress={open}
          closed={spentWord}
          className={`flex h-12 items-center justify-center gap-2 border px-5 text-lead whitespace-nowrap max-[639px]:w-full ${
            spentWord
              ? "border-grey-2 bg-night text-grey-4"
              : "border-paper bg-paper text-night hov:border-grey-7 hov:bg-grey-7 prs:border-grey-6 prs:bg-grey-6"
          }`}
        >
          {spentWord ? B.spentButton : B.button(name)}
        </BareButton>
      </div>

      {shown && (
        <div
          ref={dock}
          className={`pointer-events-none fixed inset-x-0 bottom-10 ${LAYER.strip} flex justify-center`}
        >
          <div className="pointer-events-auto flex w-full justify-center">
            <Composer
              label={B.label}
              example={example(name)}
              value={text}
              onChange={setText}
              onSend={() => ask()}
              sendLabel={B.send}
              max={MAX}
              count={countOf}
              off={off}
              inputRef={field}
            />
          </div>
        </div>
      )}

      {note && noted && (
        <div
          ref={noteBox}
          data-note=""
          role="note"
          aria-label={sourceName(note.n)}
          className={`note-in fixed top-(--note-top) left-(--note-left) ${LAYER.menu} w-[360px] border border-grey-3 bg-grey-1 p-4`}
        >
          <NoteView n={note.n} claim={noted.claim} />
        </div>
      )}
    </>
  );
}

function NoteView({ n, claim }: { n: number; claim: Claim | null }) {
  const rec = claim?.record ?? null;
  const site = siteOf(rec?.url);
  const href = safeUrl(rec?.url);
  const meta = [site, rec?.doc_date ? dayOf(rec.doc_date) : null].filter(Boolean).join(" · ");
  return (
    <>
      <p className="flex items-baseline gap-2">
        <span className="num text-grey-5">{n}</span>
        {rec?.title && <b className="font-medium text-paper">{rec.title}</b>}
      </p>
      {claim && <p className="mt-2 text-name leading-normal text-grey-6">{claim.body}</p>}
      {(meta || href) && (
        <p className="num mt-3 flex items-center gap-3 text-grey-5">
          <span>{meta}</span>
          <span className="flex-1" />
          {href && (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-paper hover:underline"
            >
              {B.goto}
              <Glyph name="out" size={12} />
            </a>
          )}
        </p>
      )}
    </>
  );
}

function TurnView({
  t,
  noted,
  copied,
  onSource,
  onCopy,
  onAgain,
}: {
  t: Turn;
  noted: number;
  copied: boolean;
  onSource: (n: number) => void;
  onCopy: () => void;
  onAgain: () => void;
}) {
  const motion = t.fresh ? "sentence-in" : "";
  const sources = t.sources ?? [];
  const named = sources.flatMap((s, i) =>
    s.claim ? [{ n: i + 1, title: s.claim.record?.title ?? "" }] : [],
  );
  return (
    <div data-turn={t.key} className="flex flex-none flex-col [&+&]:mt-12">
      <div className={`${motion} max-w-[80%] self-end bg-grey-1 px-4 py-3`}>
        <p className="text-lead leading-[1.45]">{t.q}</p>
      </div>
      {t.status === "work" && (
        <p role="status" className="mt-8 flex items-center gap-3 text-grey-6">
          <Alive className="live-blink" />
          <span>{t.slow ? B.slow : B.working}</span>
        </p>
      )}
      {t.status === "msg" && t.say && (
        <p className={`${motion} mt-6 flex items-center gap-3 leading-[1.45] text-grey-6`}>
          <i
            aria-hidden="true"
            className={`block size-2 flex-none ${t.say === "failed" ? "bg-risk" : "bg-grey-4"}`}
          />
          <span>{SAYS[t.say]}</span>
          {t.say === "failed" && (
            <BareButton
              onPress={onAgain}
              className="lbl-plain h-6 border border-grey-3 px-3 text-grey-6 hov:bg-grey-2 hov:text-paper prs:bg-grey-3"
            >
              {B.again}
            </BareButton>
          )}
        </p>
      )}
      {t.status === "done" && !t.found && (
        <p className={`${motion} mt-8 max-w-[62ch] text-[18px] leading-[1.62]`}>{B.unknown}</p>
      )}
      {t.status === "done" && t.found && (
        <>
          <p className="mt-8 max-w-[62ch] text-[18px] leading-[1.62]">
            {(t.known ?? []).map((k, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: the sentences of one answer never change order
                key={i}
                className={`${motion} ${AFTER[Math.min(i, AFTER.length - 1)]}`}
              >
                {k.sentence}
                {k.ns.map((n) =>
                  sources[n - 1]?.claim ? (
                    <BareButton
                      key={n}
                      data={["source", String(n)]}
                      label={sourceName(n)}
                      pressed={noted === n}
                      onPress={() => onSource(n)}
                      className={`relative mr-0.5 ml-1 inline-flex h-4 min-w-4 items-center justify-center align-[2px] text-lbl leading-none tabular-nums after:absolute after:-inset-1.5 after:content-[''] ${noted === n ? "bg-paper text-night" : "bg-grey-2 text-grey-6 hov:bg-grey-3 hov:text-paper"}`}
                    >
                      {n}
                    </BareButton>
                  ) : (
                    <span
                      key={n}
                      className="mr-0.5 ml-1 inline-flex h-4 min-w-4 items-center justify-center bg-grey-2 align-[2px] text-lbl leading-none text-grey-6 tabular-nums"
                    >
                      {n}
                    </span>
                  ),
                )}{" "}
              </span>
            ))}
          </p>
          <div className="mt-5 -ml-2 flex min-h-8 items-center gap-1">
            {named.length > 0 && <span className="lbl mx-2 text-grey-5">{B.sources}</span>}
            {named.map((s) => (
              <BareButton
                key={s.n}
                data={["source", String(s.n)]}
                pressed={noted === s.n}
                onPress={() => onSource(s.n)}
                className={`flex h-6 items-center gap-2 px-2 text-lbl whitespace-nowrap ${noted === s.n ? "bg-grey-2 text-paper" : "text-grey-6 hov:bg-grey-1 hov:text-paper"}`}
              >
                <span className="text-grey-5 tabular-nums">{s.n}</span>
                {s.title && <span>{s.title}</span>}
              </BareButton>
            ))}
            <span className="flex-1" />
            <BareButton
              onPress={onCopy}
              className="flex h-6 items-center gap-2 px-2 text-lbl text-grey-5 hov:bg-grey-1 hov:text-paper"
            >
              <Glyph name="copy" size={14} />
              <span>{copied ? B.copied : B.copy}</span>
            </BareButton>
          </div>
        </>
      )}
    </div>
  );
}
