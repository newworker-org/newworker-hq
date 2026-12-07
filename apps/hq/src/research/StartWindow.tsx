// "Yeni araştırma" and "Araştır": the window that starts one research round (api.md, C5).
// A new company is two calls (the Brain, then the round); if the second is refused the window keeps
// the Brain and its next press sends only the round.

import { Dialog } from "@base-ui/react/dialog";
import { researchBody } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, type RefObject, useEffect, useId, useMemo, useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { brainsQuery, cardQuery, monthQuery, roundsQuery } from "../api/queries.js";
import { useVerb } from "../shell/keyboard.js";
import { button, Note } from "../ui/bits.js";
import { fixed } from "../ui/money.js";
import { Alive } from "../upload/Alive.js";
import { webAddress } from "./address.js";
import { CardRows, type Row } from "./CardRows.js";
import { isOpen, Rounds } from "./Rounds.js";
import {
  DEPTH_ORDER,
  DEPTHS,
  type Depth,
  NOTE_COUNT_FROM,
  NOTE_MAX,
  WEB_LABEL,
  words,
} from "./words.js";

const field = "grid gap-2 border-b border-grey-2 px-pad py-3";
const input = "w-full placeholder:text-grey-5";
const fold = (text: string) => text.trim().toLocaleLowerCase("tr-TR");

/** Who the window is for: a company still to be made, or a Brain that exists. */
export type Target = { slug: string; name: string } | null;
export type Started = { slug: string; isNew: boolean; word: string; questions: number };

type Wrong = { name?: string; address?: string; rows: Map<number, string> };

function Form({
  brain,
  sending,
  onMade,
  onStarted,
}: {
  brain: Target;
  sending: RefObject<boolean>;
  onMade: (slug: string) => void;
  onStarted: (done: Started) => void;
}) {
  const id = useId();
  const queries = useQueryClient();
  const form = useRef<HTMLFormElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const addressBox = useRef<HTMLInputElement>(null);
  const made = useRef<Target>(null);
  const [madeName, setMadeName] = useState<Target>(null);
  const target = brain ?? madeName;

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const touched = useRef(false);
  const [depth, setDepth] = useState<Depth>("standard");
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [deck, setDeck] = useState(false);
  const [wrong, setWrong] = useState<Wrong>({ rows: new Map() });
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const month = useQuery(monthQuery).data;
  // The Brain's rounds, asked again when the window opens.
  const read = useQuery({
    ...roundsQuery(target?.slug ?? ""),
    enabled: target !== null,
    refetchOnMount: "always",
  });
  const asked = read.data?.rounds;
  const running = asked?.some(isOpen) ?? false;
  const again = asked !== undefined && asked.length > 0 && !running;
  const newest = asked?.[0];
  // "Bir tur zaten sürüyor." belongs to the open round: once it ends, the sentence goes with it.
  useEffect(() => {
    if (!running) setRefused((was) => (was === words.alreadyRunning ? null : was));
  }, [running]);
  // "Bir tur daha" starts from the newest round's depth, once: from a list read since the window opened
  // (a cached one may be stale), and never over a depth or Sunum the person has already picked.
  const seeded = useRef(false);
  const picked = useRef(false);
  const readNow = read.isFetchedAfterMount && !read.isError;
  useEffect(() => {
    if (seeded.current || picked.current || !readNow || !newest) return;
    seeded.current = true;
    setDepth(newest.depth);
    setDeck(newest.make_deck && newest.depth !== "light");
  }, [newest, readNow]);
  const card = useQuery({
    ...cardQuery(target?.slug ?? "", target?.name ?? ""),
    enabled: target !== null,
  }).data?.card;

  // What the card already has: confirmed labels never change, and a known address fills the field.
  const { confirmed, known } = useMemo(() => {
    const confirmed = new Set<string>();
    let known: string | null = null;
    const web = fold(WEB_LABEL);
    for (const group of card?.groups ?? []) {
      for (const f of group.fields) {
        // Folded once a field: a card may hold a thousand.
        const label = fold(f.label);
        if (f.state === "confirmed") confirmed.add(label);
        if (label === web && f.value) known = f.value;
      }
    }
    return { confirmed, known };
  }, [card]);
  useEffect(() => {
    if (known !== null && !touched.current) setAddress(known);
  }, [known]);

  const room =
    month && month.cap_usd !== null ? Math.max(0, month.cap_usd - month.spent_usd) : null;
  const noCap = month !== undefined && month.cap_usd === null;
  const fits = (d: Depth) => room === null || room >= DEPTHS[d].cap;
  const nothingFits = month !== undefined && !DEPTH_ORDER.some(fits);
  // The depth chosen may not fit the month: the deepest shallower one that does is taken, else any.
  useEffect(() => {
    if (!fits(depth)) {
      const shallower = DEPTH_ORDER.slice(0, DEPTH_ORDER.indexOf(depth)).reverse();
      const first = shallower.find(fits) ?? DEPTH_ORDER.find(fits);
      if (first) {
        setDepth(first);
        if (first === "light") setDeck(false);
      }
    }
  });

  const deckOn = deck && depth !== "light";
  const lines = new Map(wrong.rows);
  for (const row of rows) {
    if (row.label.trim() && target && confirmed.has(fold(row.label)) && !lines.has(row.key)) {
      lines.set(row.key, words.confirmed);
    }
  }

  // The first wrong field takes the focus once its line is drawn.
  const focusWrong = useRef(false);
  useEffect(() => {
    if (!focusWrong.current) return;
    focusWrong.current = false;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const next: Wrong = { rows: new Map() };
    const typed = name.trim();
    if (!target && !typed) next.name = words.noName;
    // The card's own address, untouched, is neither checked nor sent: it may predate the check.
    const where = !touched.current && address === known ? known : webAddress(address);
    if (where === null) next.address = words.badAddress;
    const used = new Set<string>(where ? [fold(WEB_LABEL)] : []);
    const kept: { label: string; value: string }[] = [];
    for (const row of rows) {
      const label = row.label.trim();
      const value = row.value.trim();
      if (!label || !value) continue;
      if (used.has(fold(label))) {
        next.rows.set(row.key, words.twice);
        continue;
      }
      used.add(fold(label));
      if (target && confirmed.has(fold(label))) continue;
      kept.push({ label, value });
    }
    setWrong(next);
    if (next.name || next.address || next.rows.size > 0) {
      focusWrong.current = true;
      return;
    }
    if (noCap || nothingFits) return;

    const cardBody: Record<string, string> = {};
    if (where && where !== known) cardBody[WEB_LABEL] = where;
    for (const row of kept) cardBody[row.label] = row.value;
    const body = researchBody.safeParse({
      depth,
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(Object.keys(cardBody).length > 0 ? { card: cardBody } : {}),
      ...(deckOn ? { make_deck: true } : {}),
    });
    if (!body.success) {
      setRefused(words.refused.bad_request);
      return;
    }

    sending.current = true;
    setBusy(true);
    setRefused(null);
    let step: "brain" | "round" = "brain";
    try {
      let slug = (target ?? made.current)?.slug;
      const isNew = !brain;
      const madeNow = slug === undefined;
      if (slug === undefined) {
        const { brain: fresh } = await api.newBrain({ name: typed, kind: "company" });
        made.current = { slug: fresh.slug, name: fresh.name };
        setMadeName(made.current);
        onMade(fresh.slug);
        slug = fresh.slug;
        void queries.invalidateQueries({ queryKey: brainsQuery.queryKey });
      }
      step = "round";
      // The rounds read fresh right before the send, never from the cache: another tab or person may
      // have started one since the list was drawn. A Brain made by this press has none.
      const before = madeNow ? [] : (await api.rounds(slug)).rounds;
      if (before.some(isOpen)) {
        // Not sent. The list shows the open round; the note and rows stay as typed for later.
        queries.setQueryData(roundsQuery(slug).queryKey, { rounds: before });
        setRefused(words.alreadyRunning);
        return;
      }
      const { task_id } = await api.startResearch(slug, body.data);
      // The answer names a round the fresh read already listed: nothing new began. (A round opened
      // between the read and the send is still reported as new; only the 202 itself could tell.)
      if (before.some((r) => r.task_id === task_id)) {
        void queries.invalidateQueries({ queryKey: roundsQuery(slug).queryKey });
        setRefused(words.alreadyRunning);
        return;
      }
      void queries.invalidateQueries({ queryKey: roundsQuery(slug).queryKey });
      void queries.invalidateQueries({ queryKey: ["brains", slug, "card"] });
      onStarted({ slug, isNew, word: DEPTHS[depth].word, questions: DEPTHS[depth].questions });
    } catch (error) {
      const code = failureCode(error);
      if (step === "brain" && code === "slug_taken") {
        setWrong({ rows: new Map(), name: words.taken });
        focusWrong.current = true;
      } else {
        setRefused(
          code in words.refused
            ? words.refused[code as keyof typeof words.refused]
            : words.refused.other,
        );
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const noteLeft = note.length >= NOTE_COUNT_FROM;
  return (
    <form ref={form} onSubmit={submit} autoComplete="off" noValidate>
      <div className="flex h-row items-center justify-between border-b border-grey-2 pl-pad">
        <Dialog.Title className="lbl text-grey-6">
          {again
            ? words.headAgain(target?.name ?? "")
            : target
              ? words.headBrain(target.name)
              : words.headNew}
        </Dialog.Title>
        <Dialog.Close
          aria-label={words.close}
          className="grid h-[29px] w-row cursor-pointer place-items-center border-l border-grey-2 text-grey-6 -outline-offset-2 hover:bg-grey-2"
        >
          <svg viewBox="0 0 10 10" aria-hidden="true" className="size-2.5">
            <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" fill="none" />
          </svg>
        </Dialog.Close>
      </div>

      {target && asked !== undefined && <Rounds rounds={asked} />}
      {again && <p className="border-b border-grey-2 px-pad py-3 text-grey-6">{words.againNote}</p>}
      {running ? (
        <div className="grid gap-2 px-pad py-3">
          {refused !== null && <p role="alert">{refused}</p>}
          <p>{words.running}</p>
        </div>
      ) : (
        <>
          {!target && (
            <div className={field}>
              <label htmlFor={`${id}name`} className="lbl text-grey-6">
                {words.name}
              </label>
              <input
                ref={nameBox}
                id={`${id}name`}
                value={name}
                maxLength={120}
                spellCheck={false}
                aria-invalid={wrong.name !== undefined}
                aria-describedby={wrong.name === undefined ? undefined : `${id}nameline`}
                className={`${input} text-head leading-[1.3] font-medium`}
                onChange={(e) => {
                  setName(e.target.value);
                  if (wrong.name) setWrong({ ...wrong, name: undefined });
                }}
              />
              {wrong.name !== undefined && (
                <p id={`${id}nameline`} role="alert">
                  {wrong.name}
                </p>
              )}
            </div>
          )}

          <div className={field}>
            <label htmlFor={`${id}address`} className="lbl text-grey-6">
              {words.address}
            </label>
            <input
              ref={addressBox}
              id={`${id}address`}
              value={address}
              maxLength={300}
              inputMode="url"
              spellCheck={false}
              placeholder={words.addressHint}
              aria-invalid={wrong.address !== undefined}
              aria-describedby={wrong.address === undefined ? undefined : `${id}addressline`}
              className={input}
              onChange={(e) => {
                touched.current = true;
                setAddress(e.target.value);
                if (wrong.address) setWrong({ ...wrong, address: undefined });
              }}
            />
            {wrong.address !== undefined && (
              <p id={`${id}addressline`} role="alert">
                {wrong.address}
              </p>
            )}
          </div>

          <fieldset className="border-b border-grey-2">
            {/* Floated, so the legend stands as the other fields' labels do, in the field's padding. */}
            <legend className="lbl float-left w-full px-pad pt-3 text-grey-6">{words.depth}</legend>
            <div className="clear-both grid grid-cols-3">
              {DEPTH_ORDER.map((d, i) => {
                const off = !fits(d);
                return (
                  <label
                    key={d}
                    className={`grid cursor-pointer content-start gap-1 border-y-2 border-transparent px-pad py-3 -outline-offset-2 outline-paper has-checked:border-b-paper has-checked:bg-grey-3 has-focus-visible:outline-2 has-disabled:cursor-default has-disabled:text-grey-5 ${i > 0 ? "border-l border-l-grey-2" : ""}`}
                  >
                    <input
                      type="radio"
                      name="depth"
                      value={d}
                      checked={depth === d}
                      disabled={off}
                      className="sr-only"
                      onChange={() => {
                        picked.current = true;
                        setDepth(d);
                        if (d === "light") setDeck(false);
                      }}
                    />
                    <span className="font-medium">{DEPTHS[d].word}</span>
                    <span className="num text-grey-6">
                      {words.depthLine(DEPTHS[d].questions, DEPTHS[d].cap)}
                    </span>
                    {off && <span className="text-grey-5">{words.noRoom}</span>}
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className={field}>
            <label htmlFor={`${id}note`} className="lbl text-grey-6">
              {words.note}
            </label>
            <textarea
              id={`${id}note`}
              value={note}
              rows={4}
              maxLength={NOTE_MAX}
              placeholder={words.noteHint}
              className={`${input} resize-none`}
              onChange={(e) => setNote(e.target.value)}
            />
            {noteLeft && (
              <p className="num text-grey-6">
                {note.length.toLocaleString("tr-TR")} / {NOTE_MAX.toLocaleString("tr-TR")}
              </p>
            )}
          </div>

          <div className={field}>
            <span id={`${id}rows`} className="lbl text-grey-6">
              {words.fields}
            </span>
            <CardRows rows={rows} lines={lines} onChange={setRows} />
          </div>

          <div className={`${field} grid-cols-[auto_1fr] items-center gap-x-3`}>
            <label className="flex cursor-pointer items-center gap-2 has-disabled:cursor-default has-disabled:text-grey-5">
              <input
                type="checkbox"
                checked={deckOn}
                disabled={depth === "light"}
                onChange={(e) => {
                  picked.current = true;
                  setDeck(e.target.checked);
                }}
                className="size-3.5 accent-paper"
              />
              {words.deck}
            </label>
            {depth === "light" && <span className="text-grey-6">{words.deckNeeds}</span>}
          </div>

          <div className="grid gap-3 p-pad">
            {noCap ? (
              <p>{words.noCap}</p>
            ) : (
              <>
                <p className="num text-grey-6">
                  {words.cap(fixed(DEPTHS[depth].cap, 2), room === null ? null : fixed(room, 2))}
                </p>
                {nothingFits ? (
                  <p>{words.refused.budget_reached}</p>
                ) : (
                  <>
                    {refused !== null && <p role="alert">{refused}</p>}
                    <button
                      type="submit"
                      aria-disabled={busy}
                      className="flex h-9 w-full cursor-pointer items-center bg-paper px-pad font-medium text-night"
                    >
                      {busy ? words.starting : again ? words.again : words.start}
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </>
      )}
    </form>
  );
}

/** The dialog. `brain` is null for a new company. The form inside is drawn only while it is open. */
export function StartWindow({
  open,
  brain,
  onClose,
  onStarted,
}: {
  open: boolean;
  brain: Target;
  /** `made` is the slug of a Brain this window made whose round did not start, or null. */
  onClose: (made: string | null) => void;
  onStarted: (done: Started) => void;
}) {
  // True from the press on Başlat until the answer. A ref, because two presses can land before the
  // page has drawn the first one. No way out meanwhile: a Brain made cannot be taken back.
  const sending = useRef(false);
  // A Brain made here outlives the window: closing then goes to it, where Araştır starts the round.
  const made = useRef<string | null>(null);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !sending.current) {
          const slug = made.current;
          made.current = null;
          onClose(slug);
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-10 bg-night/60" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-10 max-h-[calc(100dvh-16px)] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto border border-grey-2 bg-night outline-none">
          <Form
            brain={brain}
            sending={sending}
            onMade={(slug) => {
              made.current = slug;
            }}
            onStarted={(done) => {
              made.current = null;
              onStarted(done);
            }}
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * What a new company's Brain page says once when it opens: the start was pressed on Beyinler, which
 * is left at once, so its own live note is never heard. Keyed by slug, taken on first read.
 */
const toSay = new Map<string, string>();

/** "Yeni araştırma" on Beyinler: a new company. `startOpen` is the address /brains?arastir=1. */
export function NewResearch({ startOpen = false }: { startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [said, setSaid] = useState("");
  const navigate = useNavigate();
  useEffect(() => {
    if (startOpen) setOpen(true);
  }, [startOpen]);
  const close = (made: string | null) => {
    setOpen(false);
    if (made !== null) void navigate({ to: "/brains/$slug", params: { slug: made } });
    else if (startOpen) void navigate({ to: "/brains", search: {}, replace: true });
  };
  return (
    <>
      <button type="button" className={button()} onClick={() => setOpen(true)}>
        {words.openNew}
      </button>
      <span className="sr-only">
        <Note live>{said}</Note>
      </span>
      <StartWindow
        open={open}
        brain={null}
        onClose={close}
        onStarted={(done) => {
          setSaid(words.started(done.word, done.questions));
          toSay.set(done.slug, words.started(done.word, done.questions));
          setOpen(false);
          void navigate({ to: "/brains/$slug", params: { slug: done.slug } });
        }}
      />
    </>
  );
}

/** "Araştır" on a company Brain's page, and the key `b`. */
export function BrainResearch({ brain }: { brain: { slug: string; name: string } }) {
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState("");
  useVerb("send-agent", () => setOpen(true));
  // Asked again every 10 s only while the newest round is open; this component lives on the Brain's page.
  // A failed read stops it (a reconnect asks again), so an error never asks every 10 s.
  const rounds = useQuery({
    ...roundsQuery(brain.slug),
    refetchInterval: (q) =>
      q.state.status !== "error" && q.state.data?.rounds.some(isOpen) ? 10_000 : false,
  }).data?.rounds;
  const alive = rounds?.[0] !== undefined && isOpen(rounds[0]);
  // Set after the note is drawn, so a reader of the live region hears it.
  useEffect(() => {
    const text = toSay.get(brain.slug);
    if (text === undefined) return;
    toSay.delete(brain.slug);
    setSaid(text);
  }, [brain.slug]);
  return (
    <>
      <button type="button" className={button()} onClick={() => setOpen(true)}>
        {words.openBrain}
        {alive && <Alive className="live-blink ml-2" />}
      </button>
      <span className="sr-only">
        <Note live>{said}</Note>
      </span>
      <StartWindow
        open={open}
        brain={brain}
        onClose={() => setOpen(false)}
        onStarted={(done) => {
          setSaid(words.started(done.word, done.questions));
          setOpen(false);
        }}
      />
    </>
  );
}
