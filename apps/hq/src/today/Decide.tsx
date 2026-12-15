// The decision window of Bugün (F10.b; screen book sitting 2, C2, ruled 14 Dec 2026). An odak window, 1,000 × 680
// (1,080 × 740 wide), that walks a list of waiting entries one at a time: the head names the kind, the step and the
// Brain, with "2 / 10", Önceki and Sonraki at its right; a track of squares (2 to 24 entries); the body in two
// columns (the question and its proof at the left, NE OLUR and İLGİLİ at the right); the foot with the hold line of
// the last answer, Sonraya bırak and the answers, the main one last. Tehlike's Onayla is a risk button at the foot's
// left. After an answer, or Sonraya bırak, the next entry comes in. At the end: "Bugünlük bu kadar.".
//
// Keys: 1, 2, 3 press the answers in their order (never a risk one); S Sonraya bırak; ← → previous and next; Z takes
// the last answer back; Esc closes (an answer still held is written all the same).

import type { RejectReason } from "@hq/contracts";
import { REJECT_REASONS } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Scale } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { fileAskQuery } from "../api/queries.js";
import { ChangeCard } from "../changes/ChangeCard.js";
import { usePanel } from "../shell/panel.js";
import { button } from "../ui/bits.js";
import { BareButton } from "../ui/parts/Bare.js";
import { Button } from "../ui/parts/Button.js";
import { Field } from "../ui/parts/Field.js";
import { type Colour, colourOf as colourById } from "../ui/parts/Swatch.js";
import { windows } from "../ui/parts/Window.js";
import { Compare, CompareLook, useClashFiles, useOrientedLine } from "../waiting/Compare.js";
import { DangerBody, DayLine, DayLink } from "../waiting/DangerCard.js";
import { cancelHold, useHold } from "../waiting/hold.js";
import { Fact } from "../waiting/Item.js";
import { age, parts, REASON_WORD } from "../waiting/words.js";
import { CapRoadView } from "./CapRoad.js";
import { keyOf } from "./decide.js";
import { type Choice, FileBody, saveAnswer } from "./FileWindow.js";
import type { Entry } from "./read.js";
import { type Answer, answersOf, STEP_NAME, type Who } from "./steps.js";
import { areaOf, draftFigures, kindWord, sentenceOf, T, valuesOf } from "./words.js";

export const DECIDE_ID = "karar";
/** The track of squares is drawn for 2 to 24 entries. */
export const TRACK_MAX = 24;

const n = (v: number) => v.toLocaleString("tr-TR");

export const D = {
  of: (at: number, all: number) => `${n(at)} / ${n(all)}`,
  prev: "Önceki",
  next: "Sonraki",
  later: "Sonraya bırak",
  undo: "Geri al",
  why: "Neden?",
  waits: (who: string | null, since: string) => `${who ? `${who} · ` : ""}${since} bekliyor`,
  happens: "Ne olur",
  related: "İlgili",
  agent: "Ajanın önerisi",
  end: "Bugünlük bu kadar.",
  decided: "Karar verildi",
  left: "Sonraya kaldı",
  back: (k: number) => `Kalanlara dön · ${n(k)}`,
  close: "Kapat",
  openFact: "Bilgiyi aç",
  openFile: "Dosyayı aç",
  openChange: "Değişikliği aç",
  openMoney: "Paket ve para'yı aç",
  old: "Eski",
  new: "Yeni",
  spent: "Harcanan",
  limitLine: "Sınıra gelince araştırma ve ekip işleri bekler. Sor çalışır.",
  since: "Yenisi hangi tarihten beri doğru?",
  badDay: "Gün.ay.yıl olarak, bugünden sonra olmayan bir gün yazın.",
  save: "Kaydet",
  byHand: (k: number) => `Elle seçilen ${n(k)} satır kendi seçimiyle karara bağlanır.`,
} as const;

/** What an answer does, in one line. The words are the lead's (not in the ruled book word for word). */
export function happens(line: Entry["line"], a: Answer, groupN?: number): string {
  const waiting = line.cap?.waiting ?? 0;
  switch (a.key) {
    case "dismiss":
      if (line.kind === "spend")
        return line.cap?.cap === "round"
          ? "Tur kapanır; rapor eldeki bilgiyle yazılır."
          : `İş burada biter${waiting > 0 ? `; bekleyen ${n(waiting)} adım yapılmaz` : ""}.`;
      if (line.kind === "allowance" || line.kind === "danger_day") return "Satır kapanır.";
      if (line.kind === "match") return "İkisi ayrı kalır.";
      if (line.approval === "team_output") return "Çıktı gönderilmez.";
      return "Reddedilir; Beyne bir şey yazılmaz.";
    case "raise":
      return `Sınır ${line.cap?.cap_usd != null ? `${n((line.cap.cap_usd ?? 0) + 3)} $` : "yükselir"}; bekleyen ${n(waiting)} adım sürer.`;
    case "approve":
      if (line.kind === "match") return "İkisi tek kayıt olur.";
      if (line.approval === "draft_brain") return "Taslak onaylanır; bağlantı verilebilir.";
      if (line.approval === "team_output") return "Çıktı onaylanır; ekip işi sürer.";
      return line.points_at?.type === "claim" ? "Bilgi Beyne yazılır." : "Onaylanır; iş sürer.";
    case "take_new":
      return groupN
        ? `${n(groupN)} satırda yenisi geçer.`
        : "Yeni bilgi geçer; eskisi geçmişe kalır.";
    case "keep_old":
      return groupN ? `${n(groupN)} satırda eskisi kalır.` : "Eski bilgi kalır; yenisi yazılmaz.";
    case "both_true":
      return "İkisi de kalır; her biri kendi zamanında doğru.";
    case "right":
      return "Kontrol doğru sayılır.";
    case "wrong":
      return "Bilgi yanlış sayılır; nedeni ajana geri döner.";
    case "cancel":
      return "İstek kapanır; hiçbir şey silinmez.";
    case "confirm":
      return "Önce yedek alınır, sonra iş çalışır. Geri alınmaz.";
    default:
      return a.key.startsWith("choose:") ? "Ajan bu yolla sürer." : "";
  }
}

/** The answers of the window: Karşılaştır is not drawn (both values are already in view), so the new one is the main. */
export function windowAnswers(line: Entry["line"], who: Who): Answer[] {
  const all = answersOf(line, who).filter((a) => a.act.type !== "open");
  if (line.kind === "clash") return all.map((a) => ({ ...a, main: a.key === "take_new" }));
  return all;
}

type Walk = {
  list: readonly Entry[];
  at: number;
  /** The word each answered entry was given, by id. */
  done: ReadonlyMap<string, string>;
  later: ReadonlySet<string>;
  end: boolean;
};

/** The next one to decide after `from` (not answered, not left for later), or -1. */
function nextOf(w: Walk, from: number): number {
  for (let i = from + 1; i < w.list.length; i++) {
    const e = w.list[i];
    if (e && !w.done.has(e.id) && !w.later.has(e.id)) return i;
  }
  return -1;
}

/**
 * The window itself. Mounted by the queue while a walk is open; it opens (and keeps up to date) the one odak window.
 * `onAnswer` starts an answer's hold, as a card does; `onEnd` is called once the window has gone.
 */
export function DecisionWindow({
  list,
  start,
  whoOf,
  colourOf,
  onAnswer,
  onEnd,
}: {
  list: readonly Entry[];
  start: number;
  whoOf: (e: Entry) => Who;
  colourOf: (slug: string | undefined) => Colour | "own";
  onAnswer: (e: Entry, a: Answer, reason?: RejectReason) => void;
  onEnd: () => void;
}) {
  const [walk, setWalk] = useState<Walk>(() => ({
    list,
    at: Math.max(0, Math.min(start, list.length - 1)),
    done: new Map(),
    later: new Set(),
    end: list.length === 0,
  }));
  const [asking, setAsking] = useState<Answer | null>(null);
  /** A clash group's rows set by hand (Eski / Yeni), by entry, then by item. */
  const [rows, setRows] = useState<ReadonlyMap<string, Rows>>(new Map());
  const [dir, setDir] = useState<"next" | "prev">("next");
  const last = useRef<{ key: string; id: string; word: string } | null>(null);
  const lastHold = useHold(last.current?.key ?? "");
  const entry = walk.end ? undefined : walk.list[walk.at];
  const who = entry ? whoOf(entry) : null;
  // Line E4: a file's window shows only its questions; its one foot button saves the choices made (FileWindow.tsx).
  const isFile = entry?.line.kind === "file";
  const [picks, setPicks] = useState<ReadonlyMap<string, Choice>>(new Map());
  const fileRead = useQuery({ ...fileAskQuery(entry?.id ?? ""), enabled: isFile });
  const save = isFile && fileRead.data ? saveAnswer(fileRead.data.items, picks) : null;
  const answers = entry && who && !isFile ? windowAnswers(entry.line, who) : [];

  const go = (i: number, d: "next" | "prev" = i >= walk.at ? "next" : "prev") => {
    setAsking(null);
    setDir(d);
    setWalk((w) => ({ ...w, at: i, end: false }));
  };
  const advance = (w: Walk): Walk => {
    const i = nextOf(w, w.at);
    const wrap = i < 0 ? nextOf(w, -1) : i;
    return wrap < 0 ? { ...w, end: true } : { ...w, at: wrap };
  };

  const give = (a: Answer, reason?: RejectReason, day?: string) => {
    if (!entry) return;
    // A page to go to closes nothing in the walk: the window hands it on and stays where it is.
    if (a.act.type === "go") {
      onAnswer(entry, a);
      return;
    }
    if ((a.reason && !reason) || (a.date && !day)) {
      setAsking(a);
      return;
    }
    const hand = rows.get(entry.id);
    const given =
      day && a.act.type === "decide"
        ? { ...a, act: { ...a.act, body: { ...a.act.body, true_from: day } } }
        : a.act.type === "group" && hand
          ? { ...a, act: { ...a.act, rows: hand } }
          : a;
    onAnswer(entry, given, reason);
    last.current = { key: keyOf(entry), id: entry.id, word: a.word };
    setAsking(null);
    setDir("next");
    setWalk((w) => advance({ ...w, done: new Map([...w.done, [entry.id, a.word]]) }));
  };
  const later = () => {
    if (!entry) return;
    setAsking(null);
    setDir("next");
    setWalk((w) => advance({ ...w, later: new Set([...w.later, entry.id]) }));
  };
  const undo = () => {
    const l = last.current;
    if (!l) return;
    cancelHold(l.key);
    last.current = null;
    setWalk((w) => {
      const done = new Map(w.done);
      done.delete(l.id);
      const at = w.list.findIndex((e) => e.id === l.id);
      return { ...w, done, at: at < 0 ? w.at : at, end: false };
    });
    setDir("prev");
  };
  const step = (by: 1 | -1) => {
    if (walk.end) return;
    const i = walk.at + by;
    if (i >= 0 && i < walk.list.length) go(i, by > 0 ? "next" : "prev");
  };
  const back = () => {
    setWalk((w) => {
      const again = { ...w, later: new Set<string>() };
      const i = nextOf(again, -1);
      return i < 0 ? { ...again, end: true } : { ...again, at: i, end: false };
    });
  };

  // The keys, from anywhere inside the window but a field.
  const latest = useRef({ give, later, undo, step, answers, asking, end: walk.end });
  latest.current = { give, later, undo, step, answers, asking, end: walk.end };
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      const box = document.querySelector(`[data-win-id="${DECIDE_ID}"]`);
      if (!box || !t || !box.contains(t) || t.closest("input,textarea,select")) return;
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const l = latest.current;
      if (ev.key === "ArrowRight") l.step(1);
      else if (ev.key === "ArrowLeft") l.step(-1);
      else if (ev.key === "z" || ev.key === "Z") l.undo();
      else if (!l.end && (ev.key === "s" || ev.key === "S")) l.later();
      else if (!l.end && /^[1-9]$/.test(ev.key)) {
        if (l.asking?.date) return;
        if (l.asking) {
          const r = REJECT_REASONS[Number(ev.key) - 1];
          if (r) l.give(l.asking, r);
        } else {
          const a = l.answers[Number(ev.key) - 1];
          if (a && !a.risk) l.give(a);
        }
      } else return;
      ev.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const total = walk.list.length;
  const decidedN = walk.done.size;
  const leftN = total - decidedN;
  const colour = entry ? colourOf(entry.line.brain?.slug) : "own";
  const brain = entry?.line.brain
    ? {
        name: entry.line.brain.name,
        colour: (colour === "own" ? colourById(entry.line.brain.slug) : colour) as Colour,
        ...(colour === "own" ? { fill: "bg-paper" } : {}),
      }
    : null;

  const headWalk = !walk.end && total > 1 && (
    <span data-walk="" className="mr-2 flex items-center gap-1">
      <span className="num mr-2 text-grey-6">{D.of(walk.at + 1, total)}</span>
      <Button
        kind="icon"
        size="M"
        glyph={ChevronLeft}
        label={D.prev}
        closed={walk.at === 0}
        onPress={() => step(-1)}
      />
      <Button
        kind="icon"
        size="M"
        glyph={ChevronRight}
        label={D.next}
        closed={walk.at === total - 1}
        onPress={() => step(1)}
      />
    </span>
  );

  const risk = answers.filter((a) => a.risk);
  const plain = answers.filter((a) => !a.risk);
  // The main one last; a question's choices stand in the body, so its foot holds only the agent's pick.
  const footAnswers = (entry?.line.kind === "question" ? plain.filter((a) => a.main) : plain)
    .slice()
    .sort((a, b) => Number(!!a.main) - Number(!!b.main));

  const holdLine = last.current && lastHold && lastHold.phase !== "failed" && (
    <span data-hold="" className="flex min-w-0 items-center gap-3">
      <span className="truncate text-paper">{T.decided(last.current.word)}</span>
      <BareButton
        onPress={undo}
        data={["undo", ""]}
        className="text-grey-6 underline underline-offset-4 hov:text-paper"
      >
        {D.undo}
      </BareButton>
    </span>
  );

  const foot = walk.end
    ? {
        actions: (
          <span className="flex items-center gap-3">
            {leftN > 0 && <Button label={D.back(leftN)} onPress={back} />}
            <Button kind="main" label={D.close} onPress={() => windows.close(DECIDE_ID)} />
          </span>
        ),
      }
    : {
        sum: (
          <>
            {risk.map((a) => (
              <Button key={a.key} kind="danger" label={a.word} onPress={() => give(a)} />
            ))}
            {holdLine}
          </>
        ),
        actions: (
          <span className="flex items-center gap-3">
            <Button label={D.later} onPress={later} />
            {isFile && (
              <Button
                kind="main"
                label={T.saveDecisions(save?.act.type === "items" ? save.act.decisions.length : 0)}
                closed={save === null}
                onPress={() => save && give(save)}
              />
            )}
            {footAnswers.map((a) => (
              <Button
                key={a.key}
                kind={a.main ? "main" : "quiet"}
                label={a.word}
                pressed={asking?.key === a.key ? true : undefined}
                onPress={() => give(a)}
              />
            ))}
          </span>
        ),
      };

  const body = walk.end ? (
    <End walk={walk} decided={decidedN} left={leftN} />
  ) : entry && who && isFile ? (
    <div className="flex h-full min-h-0 flex-col">
      <div
        key={entry.id}
        data-decide={entry.id}
        className={`grid min-h-0 flex-1 content-start gap-6 overflow-auto px-6 pt-6 pb-6 ${
          dir === "next" ? "walk-in-next" : "walk-in-prev"
        }`}
      >
        <div className="grid gap-3">
          <p className="text-grey-5">
            {D.waits(entry.line.file?.folder ?? null, age(entry.line.created_at))}
          </p>
          <h3 className="text-title leading-[1.2] font-medium">{sentenceOf(entry.line)}</h3>
        </div>
        <FileBody
          items={fileRead.data?.items}
          picks={picks}
          onPick={(id, c) => setPicks((m) => new Map(m).set(id, c))}
          state={fileRead.isError ? "failed" : fileRead.data ? "ready" : "loading"}
        />
      </div>
    </div>
  ) : entry && who ? (
    <div className="flex h-full min-h-0 flex-col">
      {total >= 2 && total <= TRACK_MAX && <Track walk={walk} onGo={(i) => go(i)} />}
      <div
        key={entry.id}
        data-decide={entry.id}
        className={`grid min-h-0 flex-1 grid-cols-[1fr_304px] gap-8 overflow-auto px-6 pt-6 pb-6 ${
          dir === "next" ? "walk-in-next" : "walk-in-prev"
        }`}
      >
        <Left
          entry={entry}
          answers={answers}
          who={who}
          onAnswer={give}
          hand={rows.get(entry.id) ?? NO_ROWS}
          onRow={(id, d) =>
            setRows((m) => new Map(m).set(entry.id, { ...(m.get(entry.id) ?? {}), [id]: d }))
          }
        />
        <Right entry={entry} answers={answers} hand={rows.get(entry.id) ?? NO_ROWS} />
      </div>
      {asking?.date && (
        <DayAsk
          key={entry.id}
          start={dayStart(entry.line)}
          onSave={(d) => give(asking, undefined, d)}
        />
      )}
      {asking && !asking.date && (
        <div
          data-reasons=""
          className="flex flex-none flex-wrap items-center gap-2 border-t border-grey-2 px-6 py-3"
        >
          <span className="lbl mr-2 text-grey-5">{D.why}</span>
          {REJECT_REASONS.map((r, i) => (
            <BareButton
              key={r}
              data={["reason", r]}
              onPress={() => give(asking, r)}
              className="h-8 border border-grey-3 px-3 text-body hov:bg-grey-2 prs:bg-grey-3"
            >
              <span className="num mr-2 text-grey-5">{i + 1}</span>
              {REASON_WORD[r]}
            </BareButton>
          ))}
        </div>
      )}
    </div>
  ) : null;

  const alive = useRef(true);
  const latestEnd = useRef(onEnd);
  latestEnd.current = onEnd;
  useEffect(() => {
    windows.open({
      id: DECIDE_ID,
      mode: "odak",
      icon: Scale,
      title: walk.end ? D.end.replace(/\.$/, "") : entry ? kindWord(entry.line) : "",
      sub: entry && !walk.end ? STEP_NAME[entry.step] : undefined,
      brain: walk.end ? undefined : brain,
      walk: headWalk,
      size: { w: 1000, h: 680, wl: 1080, hl: 740 },
      body,
      foot,
      // Closed by the person (Kapat, Esc, a link): the walk ends. Not when this component goes away itself.
      onClose: () => {
        if (alive.current) latestEnd.current();
      },
    });
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const there = windows.get().find((w) => w.id === DECIDE_ID);
      if (there && !there.closing) windows.close(DECIDE_ID, "page");
    };
  }, []);
  return null;
}

/** İkisi de doğru's day, preset to the day the new fact was written (the file's own date is not on the line). */
export const dayStart = (line: Entry["line"]): string => {
  const at = line.sides?.[0].at;
  const d = at ? new Date(at) : new Date();
  return d.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
};

/** A day as a person writes it ("3.12.2026"), as the service takes it ("2026-12-03"); null when it is no day. */
export function isoDay(typed: string): string | null {
  const m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(typed.trim());
  if (!m) return null;
  const [, d = "", mo = "", y = ""] = m;
  const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const back = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(back.getTime()) || back.toISOString().slice(0, 10) !== iso ? null : iso;
}
const trDayOf = (iso: string) => {
  const [y, mo, d] = iso.split("-");
  return `${Number(d)}.${Number(mo)}.${y}`;
};

/** "Yenisi hangi tarihten beri doğru?": one day, then Kaydet (F11.2's `true_from`). No day after today. */
function DayAsk({ start, onSave }: { start: string; onSave: (day: string) => void }) {
  const [typed, setTyped] = useState(trDayOf(start));
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  const day = isoDay(typed);
  const ok = day !== null && day <= today;
  const save = () => ok && day && onSave(day);
  return (
    <div
      data-day-ask=""
      className="flex flex-none flex-wrap items-end gap-3 border-t border-grey-2 px-6 py-3"
    >
      <div className="w-[320px]">
        <Field
          label={D.since}
          example="3.12.2026"
          value={typed}
          onChange={setTyped}
          onSend={save}
          error={typed.trim() !== "" && !ok ? D.badDay : undefined}
        />
      </div>
      <Button kind="main" label={D.save} closed={!ok} onPress={save} />
    </div>
  );
}

/** The track: one 8 px square for each entry, 12 apart. Answered grey-6, the current one paper and framed, the rest an outline. */
function Track({ walk, onGo }: { walk: Walk; onGo: (i: number) => void }) {
  return (
    <div
      data-walk-track=""
      className="flex h-6 flex-none items-center gap-1 border-b border-grey-2 px-6"
    >
      {walk.list.map((e, i) => {
        const on = i === walk.at;
        const done = walk.done.has(e.id);
        return (
          <BareButton
            key={e.id}
            onPress={() => onGo(i)}
            pressed={on}
            label={`${n(i + 1)}. ${kindWord(e.line)}`}
            data={["track", done ? "done" : on ? "now" : "coming"]}
            className="grid size-5 place-items-center"
          >
            <i
              aria-hidden="true"
              className={`block size-2 ${
                on
                  ? "bg-paper outline outline-1 outline-offset-2 outline-paper"
                  : done
                    ? "bg-grey-6"
                    : "border border-grey-4"
              }`}
            />
          </BareButton>
        );
      })}
    </div>
  );
}

/** The left column: who and how long, the question at 28, then the kind's proof. */
function Left({
  entry,
  answers,
  who,
  onAnswer,
  hand,
  onRow,
}: {
  entry: Entry;
  answers: Answer[];
  who: Who;
  onAnswer: (a: Answer) => void;
  hand: Rows;
  onRow: (id: string, d: RowChoice) => void;
}) {
  const line = entry.line;
  return (
    <div className="grid min-w-0 content-start gap-6">
      <div className="grid gap-3">
        <p className="text-grey-5">{D.waits(areaOf(line), age(line.created_at))}</p>
        <h3 className="text-title leading-[1.2] font-medium">
          {sentenceOf(line, { askedByMe: who.askedByMe })}
        </h3>
      </div>
      <Proof entry={entry} answers={answers} onAnswer={onAnswer} hand={hand} onRow={onRow} />
    </div>
  );
}

function Values({ entry, all }: { entry: Entry; all?: { value: string; label: string }[] }) {
  const vs = all ?? valuesOf(entry.line);
  if (vs.length === 0) return null;
  return (
    <dl className="flex flex-wrap gap-10">
      {vs.map((v) => (
        <div key={v.label} className="grid gap-1">
          <dd className="text-figure leading-none font-medium tabular-nums text-paper">
            {v.value}
          </dd>
          <dt className="lbl text-grey-5">{v.label}</dt>
        </div>
      ))}
    </dl>
  );
}

/** A bar of spent against the cap: grey-2 ground, paper up to the share spent. */
function SpentBar({ spent, cap }: { spent: number; cap: number }) {
  const share = cap > 0 ? Math.min(1, spent / cap) : 0;
  const steps = 24;
  const lit = Math.round(share * steps);
  return (
    <div aria-hidden="true" className="flex h-2 gap-px">
      {Array.from({ length: steps }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the bar's cells are places, not items
        <i key={i} className={`block h-2 flex-1 ${i < lit ? "bg-paper" : "bg-grey-3"}`} />
      ))}
    </div>
  );
}

function Proof({
  entry,
  answers,
  onAnswer,
  hand,
  onRow,
}: {
  entry: Entry;
  answers: Answer[];
  onAnswer: (a: Answer) => void;
  hand: Rows;
  onRow: (id: string, d: RowChoice) => void;
}) {
  const line = entry.line;
  const slug = line.brain?.slug ?? null;
  switch (line.kind) {
    case "spend": {
      const cap = line.cap;
      return (
        <div className="grid gap-4">
          <Values entry={entry} />
          {cap?.cap_usd != null && cap.spent_usd != null && (
            <SpentBar spent={cap.spent_usd} cap={cap.cap_usd} />
          )}
          {slug !== null && cap?.job && (
            <CapRoadView slug={slug} job={cap.job} team={line.team?.key ?? null} />
          )}
        </div>
      );
    }
    case "question": {
      const q = line.question;
      if (!q) return null;
      return (
        <div className="grid gap-4">
          <div className="grid border-t border-grey-2">
            {answers.map((a, i) => (
              <BareButton
                key={a.key}
                onPress={() => onAnswer(a)}
                data={["choice", a.key]}
                className="flex h-14 items-center gap-4 border-b border-grey-2 px-2 text-left hov:bg-grey-2 prs:bg-grey-3"
              >
                <span className="num w-4 text-grey-5">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-head">{a.word}</span>
                {a.main && <span className="lbl text-grey-6">{D.agent}</span>}
              </BareButton>
            ))}
          </div>
          {q.question !== sentenceOf(line) && <p className="text-grey-6">{q.question}</p>}
        </div>
      );
    }
    case "clash":
      if (entry.group) return <GroupProof entry={entry} hand={hand} onRow={onRow} />;
      if (slug === null || line.points_at?.type !== "claim") return null;
      return <ClashProof entry={entry} slug={slug} />;
    case "match": {
      const m = parts(line).match;
      if (!m) return null;
      return (
        <div className="grid grid-cols-2 gap-6">
          {[m.a, m.b].map((side, i) => (
            <div
              key={i === 0 ? "a" : "b"}
              className="grid content-start gap-2 border-t border-grey-2 pt-3"
            >
              <p className="text-head font-medium">{side.name}</p>
              <p className="text-grey-5">
                Kaynak: <span className="text-grey-7">{side.source || "Yok"}</span>
              </p>
            </div>
          ))}
        </div>
      );
    }
    case "allowance": {
      const a = line.allowance;
      return (
        <div className="grid gap-4">
          <Values entry={entry} />
          {a?.spent_usd != null && a.allowance_usd != null && (
            <SpentBar spent={a.spent_usd} cap={a.allowance_usd} />
          )}
          <p className="text-grey-6">{D.limitLine}</p>
        </div>
      );
    }
    case "danger":
      return (
        <div className="border-l-2 border-risk pl-4">
          <DangerBody line={line} />
        </div>
      );
    case "danger_day":
      return (
        <div className="grid justify-items-start gap-3">
          <DayLine line={line} />
          <DayLink line={line} />
        </div>
      );
    default:
      // F11.6 (451): a draft Brain's four figures; its report opens from Taslağı aç.
      if (line.approval === "draft_brain" && line.draft)
        return <Values entry={entry} all={draftFigures(line)} />;
      if (slug === null || !line.points_at) return null;
      if (line.points_at.type === "change_set")
        return <ChangeCard slug={slug} id={line.points_at.id} />;
      if (line.points_at.type === "claim") return <Fact line={line} slug={slug} />;
      return null;
  }
}

function ClashProof({ entry, slug }: { entry: Entry; slug: string }) {
  const turned = useOrientedLine(slug, entry.line, true);
  const sides = useClashFiles(slug, entry.line, !turned.pending, turned.newId);
  return (
    <CompareLook.Provider value={{ wide: true }}>
      <Compare
        slug={slug}
        newClaimId={turned.newId}
        olderClaimIds={turned.olderIds}
        oldFile={sides.oldFile}
      />
    </CompareLook.Provider>
  );
}

/** A clash group: the two files as heads, one row per pair (its subject, the old value, the new one), and the
 * two-part switch Eski / Yeni. A row set by hand keeps its own answer; the foot's answer sets every other row. */
function GroupProof({
  entry,
  hand,
  onRow,
}: {
  entry: Entry;
  hand: Rows;
  onRow: (id: string, d: RowChoice) => void;
}) {
  const data = entry.group?.data;
  if (!data) return <p className="text-grey-6">Okunuyor.</p>;
  const [a, b] = data.group.records;
  const cols =
    "grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_112px] items-center gap-4";
  return (
    <div className="grid">
      <div className={`${cols} items-end pb-3`}>
        <span className="lbl text-grey-5">Konu</span>
        <span className="grid min-w-0 gap-0.5">
          <span className="lbl text-grey-5">{D.old}</span>
          <span className="truncate font-medium" title={b.title}>
            {b.title}
          </span>
        </span>
        <span className="grid min-w-0 gap-0.5">
          <span className="lbl text-grey-5">{D.new}</span>
          <span className="truncate font-medium" title={a.title}>
            {a.title}
          </span>
        </span>
        <span />
      </div>
      {data.items.map((l) => {
        const v = hand[l.id];
        const subject = parts(l).headline;
        const tone = (side: RowChoice) =>
          v === side ? "text-paper" : v === undefined ? "text-grey-6" : "text-grey-5";
        return (
          <div
            key={l.id}
            data-pair=""
            data-hand={v ?? undefined}
            className={`${cols} h-14 border-t border-grey-2`}
          >
            <span className="truncate font-medium">{subject}</span>
            <span className={`truncate text-lead transition-colors ${tone("keep_old")}`}>
              {l.sides?.[1].body ?? "—"}
            </span>
            <span className={`truncate text-lead transition-colors ${tone("take_new")}`}>
              {l.sides?.[0].body ?? "—"}
            </span>
            {/* biome-ignore lint/a11y/useSemanticElements: a two-part switch, as the book draws it */}
            <span role="group" aria-label={subject} className="flex w-[112px] border border-grey-3">
              {(["keep_old", "take_new"] as const).map((side) => (
                <BareButton
                  key={side}
                  onPress={() => onRow(l.id, side)}
                  pressed={v === side}
                  data={["row", side]}
                  className={`h-[30px] flex-1 px-3 font-medium transition-colors ${
                    v === side
                      ? "bg-paper text-night"
                      : "text-grey-6 hov:bg-grey-2 hov:text-paper prs:bg-grey-3"
                  }`}
                >
                  {side === "keep_old" ? D.old : D.new}
                </BareButton>
              ))}
            </span>
          </div>
        );
      })}
      {entry.group && entry.group.n > data.items.length && (
        <p className="pt-3 text-grey-5">{T.more(entry.group.n - data.items.length)}</p>
      )}
    </div>
  );
}

/** A row's answer by hand in a clash group. */
export type RowChoice = "keep_old" | "take_new";
type Rows = Readonly<Record<string, RowChoice>>;
const NO_ROWS: Rows = {};

/** How many rows set by hand go the other way from a group answer (each is then decided alone). */
const byHand = (a: Answer, hand: Rows): number =>
  a.act.type === "group" ? Object.values(hand).filter((d) => d !== a.key).length : 0;

/** How many rows a group answer sets: the group's open clashes, less the rows set the other way by hand. */
const groupCount = (entry: Entry, a: Answer, hand: Rows): number | undefined =>
  entry.group ? entry.group.n - byHand(a, hand) : undefined;

/** The right column: NE OLUR, one block per answer, then İLGİLİ. */
function Right({ entry, answers, hand }: { entry: Entry; answers: Answer[]; hand: Rows }) {
  const line = entry.line;
  const pick = line.question?.pick;
  return (
    <aside className="grid min-w-0 content-start gap-8">
      <section className="grid gap-4">
        <h4 className="lbl text-grey-5">{D.happens}</h4>
        {answers.map((a) => {
          const agent = pick !== undefined && a.key === `choose:${pick}`;
          return (
            <div
              key={a.key}
              data-happens={a.key}
              className="grid gap-1 border-l border-grey-3 pl-3"
            >
              <p className="font-medium text-paper">{a.word}</p>
              <p className="text-grey-6">{happens(line, a, groupCount(entry, a, hand))}</p>
              {byHand(a, hand) > 0 && <p className="text-grey-5">{D.byHand(byHand(a, hand))}</p>}
              {agent && line.question && (
                <p className="text-grey-5">
                  {D.agent}: {line.question.why}
                </p>
              )}
            </div>
          );
        })}
      </section>
      <Related entry={entry} />
    </aside>
  );
}

function Related({ entry }: { entry: Entry }) {
  const panel = usePanel();
  const line = entry.line;
  const slug = line.brain?.slug ?? null;
  const at = line.points_at;
  const links: ReactNode[] = [];
  const quiet = "text-left text-grey-6 underline underline-offset-4 hov:text-paper";
  const leave = (fn: () => void) => () => {
    windows.close(DECIDE_ID);
    fn();
  };
  if (slug !== null && at?.type === "claim")
    links.push(
      <BareButton
        key="fact"
        className={quiet}
        onPress={leave(() => panel.open("fact", { slug, id: at.id }))}
      >
        {D.openFact}
      </BareButton>,
    );
  if (slug !== null && at?.type === "record")
    links.push(
      <BareButton
        key="file"
        className={quiet}
        onPress={leave(() => panel.open("source", { slug, id: at.id }))}
      >
        {D.openFile}
      </BareButton>,
    );
  if (slug !== null && at?.type === "change_set")
    links.push(
      <BareButton
        key="change"
        className={quiet}
        onPress={leave(() => panel.open("change", { slug, id: at.id }))}
      >
        {D.openChange}
      </BareButton>,
    );
  if (slug !== null && line.kind === "allowance")
    links.push(
      <Link
        key="money"
        to="/brains/$slug/$tab"
        params={{ slug, tab: "settings" }}
        hash="bu-ay"
        className={button()}
        onClick={() => windows.close(DECIDE_ID)}
      >
        {D.openMoney}
      </Link>,
    );
  if (links.length === 0) return null;
  return (
    <section className="grid justify-items-start gap-2">
      <h4 className="lbl text-grey-5">{D.related}</h4>
      {links.slice(0, 2)}
    </section>
  );
}

/** The end: two figures, and what each answer set going. */
function End({ walk, decided, left }: { walk: Walk; decided: number; left: number }) {
  const lines = walk.list.filter((e) => walk.done.has(e.id)).slice(0, 6);
  return (
    <div data-end="" className="grid content-start gap-10 px-10 pt-12">
      <h3 className="text-title font-medium">{D.end}</h3>
      <dl className="flex gap-16">
        <div className="grid gap-2">
          <dd className="text-figure leading-none font-medium tabular-nums text-paper">
            {n(decided)}
          </dd>
          <dt className="lbl text-grey-5">{D.decided}</dt>
        </div>
        <div className="grid gap-2">
          <dd className="text-figure leading-none font-medium tabular-nums text-paper">
            {n(left)}
          </dd>
          <dt className="lbl text-grey-5">{D.left}</dt>
        </div>
      </dl>
      {lines.length > 0 && (
        <ul className="grid gap-2">
          {lines.map((e) => (
            <li key={e.id} className="text-grey-6">
              {e.line.brain?.name ? `${e.line.brain.name} · ` : ""}
              {T.decided(walk.done.get(e.id) ?? "")}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
