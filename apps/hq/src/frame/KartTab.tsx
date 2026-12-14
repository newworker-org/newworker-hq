// Şirket kartı, the first tab of the Brain window (sitting 1, A3), with the hand edit (task F6, on F5.8).
//
// Tags; KİM, BİÇİM, NE YAPAR, NASIL ÇALIŞIR in two columns; KENDİ SÖZLERİYLE; the dashed "Bizim için"
// block, which the Onlar view never has. Each row: its label (116 wide), the value, the source chip
// (Bulundu 1 px grey-3, Bizden dashed grey-4, Onaylı 1 px paper).
//
// The hand edit (PUT /api/brains/:slug/card/field), only when `onSave` is given: our founders and
// engineers, in the Biz view (KartTab decides). Hover a row: grey-2 ground and the pencil. A press on
// the value (or Enter on it) turns it into a field in place, the old text selected. Enter saves, Esc
// leaves it as it was, leaving the field saves what was typed. On save the value changes at once, the
// chip turns Bizden (180), and "Kaydedildi · Geri al" stands in the row for 5 s. "+ Alan ekle" stands
// in each block's label line: label and value, two fields in one row. Kendi sözleriyle and each line
// of Bizim için are edited the same way, as one text of up to three lines.
//
// Tags (PUT /api/brains/:slug/card/tag, F7.5, only when `onTag` is given): "×" on a tag (grey-4,
// brighter under the pointer) removes it, "+ Etiket" at the end of the line adds one in place (Enter adds,
// Esc leaves). A tag a person wrote stands dashed, as Bizden does. "+ Etiket" is not drawn on a card
// that holds 12 (CARD_TAGS_MAX). After a write "Kaydedildi · Geri al" stands at the end of the line
// for 5 s. Geri al shows only where it can put back exactly what stood: a found value (or a found
// tag) written over or removed cannot be found again by a person's write, so it says "Kaydedildi" alone.

import type { CardField, CompanyCard, cardFieldBody, cardTagBody, FieldState } from "@hq/contracts";
import { CARD_TAGS_MAX } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { ApiFailure, api } from "../api/client.js";
import { cardQuery, meQuery } from "../api/queries.js";
import type { MapView } from "../map/types.js";
import { BareButton } from "../ui/parts/Bare.js";
import { Field } from "../ui/parts/Field.js";
import { HoldSwitch } from "./HoldSwitch.js";

export const STATE_WORD: Record<FieldState, string> = {
  found: "Bulundu",
  ours: "Bizden",
  confirmed: "Onaylı",
};
const CHIP: Record<FieldState, string> = {
  found: "border-grey-3 text-grey-5",
  ours: "border-dashed border-grey-4 text-grey-6",
  confirmed: "border-paper text-paper",
};
const GROUP: Record<CompanyCard["groups"][number]["key"], string> = {
  who: "Kim",
  shape: "Biçim",
  what: "Ne yapar",
  run: "Nasıl çalışır",
};

/** Every sentence of the hand edit. */
export const EDIT = {
  saved: "Kaydedildi",
  undo: "Geri al",
  add: "+ Alan ekle",
  addVoice: "+ Ekle",
  label: "Alan",
  value: "Değer",
  voiceLabel: "Kendi sözleriyle",
  voiceName: "Ses",
  edit: (label: string, value: string) => `${label}: ${value}, düzenle`,
  addTag: "+ Etiket",
  tagName: "Etiket",
  tags: "Etiketler",
  removeTag: (tag: string) => `${tag} etiketini kaldır`,
  failed: {
    no_tag: "Bu etiket artık yok.",
    tag_exists: "Bu etiket zaten var.",
    tags_full: "Kartta en çok 12 etiket olur.",
    found_field: "Bulunan bir alan silinemez; üzerine yazılabilir.",
    no_field: "Bu alan artık yok.",
    card_unreadable: "Kart okunamadı; kaydedilmedi.",
    brain_archived: "Bu Beyin arşivde.",
    not_allowed: "Bunu yalnız kurucu ya da mühendis yapabilir.",
    bad_request: "Bu yazılamaz: en çok 80 harflik ad, 500 harflik değer.",
  } as Record<string, string>,
  failedOther: "Kaydedilemedi. Biraz sonra yeniden deneyin.",
} as const;

/** The source chip: 20 high, the label size. Its look changes in 180 when a save turns it Bizden. */
export function SourceChip({ state }: { state: FieldState }) {
  return (
    <span
      data-state={state}
      className={`inline-flex h-5 flex-none items-center border px-1.5 text-num whitespace-nowrap transition-colors ${CHIP[state]}`}
    >
      {STATE_WORD[state]}
    </span>
  );
}

export type CardFieldBody = z.input<typeof cardFieldBody>;
export type CardTagBody = z.input<typeof cardTagBody>;
/** Adds or removes one tag; resolves when the card is saved, throws an ApiFailure when it is refused. */
export type SaveTag = (body: CardTagBody) => Promise<void>;
type EditGroup = CardFieldBody["group"];
/** Writes one field; resolves when the card is saved, throws an ApiFailure when it is refused. */
export type SaveField = (body: CardFieldBody) => Promise<void>;

/** A row's place: its group and its label (a voice has one row, "voice"). */
const keyOf = (group: EditGroup, label: string) => `${group}\u0000${label}`;

/** The sentence for a refusal: the service's own word where the contract's list lacks it (found_field, no_field). */
function failedLine(error: unknown): string {
  if (error instanceof ApiFailure) {
    const word = error.said?.error ?? error.code;
    return EDIT.failed[word] ?? EDIT.failed[error.code] ?? EDIT.failedOther;
  }
  return EDIT.failedOther;
}

/**
 * The field in place: focused with its text selected. Enter saves (Ctrl or Shift+Enter is not a line: a card's text
 * holds no line break), Esc leaves it as it was, at once, and the window stays. Leaving the field saves.
 */
function InPlace({
  label,
  start,
  many = false,
  onDone,
}: {
  label: string;
  start: string;
  many?: boolean;
  /** null: leave it as it was. */
  onDone: (value: string | null) => void;
}) {
  const [draft, setDraft] = useState(start);
  const box = useRef<HTMLFieldSetElement>(null);
  const done = useRef(false);
  const finish = (value: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  useEffect(() => {
    const input = box.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      "input, textarea",
    );
    input?.focus({ preventScroll: true });
    input?.select();
  }, []);
  const keys = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      finish(null);
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      finish(draft);
    }
  };
  return (
    <fieldset
      ref={box}
      aria-label={label}
      data-editing=""
      onKeyDownCapture={keys}
      onBlur={(event) => {
        if (!box.current?.contains(event.relatedTarget as Node | null)) finish(draft);
      }}
      className="min-w-0 flex-1"
    >
      <Field
        kind={many ? "many" : "one"}
        label={label}
        hideLabel
        value={draft}
        onChange={setDraft}
      />
    </fieldset>
  );
}

/** "+ Alan ekle": a label and a value, two fields in one row. Saved when both are written. */
function AddRow({ onDone }: { onDone: (added: { label: string; value: string } | null) => void }) {
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  const box = useRef<HTMLFieldSetElement>(null);
  const done = useRef(false);
  const finish = (added: { label: string; value: string } | null) => {
    if (done.current) return;
    done.current = true;
    onDone(added);
  };
  const both = () => {
    const l = label.trim();
    const v = value.trim();
    return l !== "" && v !== "" ? { label: l, value: v } : null;
  };
  useEffect(() => {
    box.current?.querySelector("input")?.focus({ preventScroll: true });
  }, []);
  return (
    <fieldset
      ref={box}
      aria-label={EDIT.add}
      data-adding=""
      onKeyDownCapture={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish(null);
        } else if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          const added = both();
          if (added) finish(added);
          else if (event.target instanceof HTMLInputElement && label.trim() !== "")
            // Enter on a written label goes on to the value.
            box.current?.querySelectorAll("input")[1]?.focus();
        }
      }}
      onBlur={(event) => {
        if (box.current?.contains(event.relatedTarget as Node | null)) return;
        const added = both();
        if (added) finish(added);
        else if (label.trim() === "" && value.trim() === "") finish(null);
      }}
      className="grid grid-cols-[116px_minmax(0,1fr)] gap-2 border-b border-grey-2 py-0.5"
    >
      <Field label={EDIT.label} hideLabel example={EDIT.label} value={label} onChange={setLabel} />
      <Field label={EDIT.value} hideLabel example={EDIT.value} value={value} onChange={setValue} />
    </fieldset>
  );
}

/** What stands in a row for 5 s after a save: "Kaydedildi · Geri al", or "Kaydedildi" where no undo is exact. */
function SavedMark({ onUndo }: { onUndo: (() => void) | null }) {
  return (
    <span
      data-saved=""
      aria-live="polite"
      className="inline-flex flex-none items-center gap-1 text-num whitespace-nowrap text-grey-6"
    >
      {EDIT.saved}
      {onUndo && (
        <>
          <span aria-hidden="true">·</span>
          <BareButton
            onPress={onUndo}
            className="h-6 px-1 text-paper underline-offset-2 hov:underline"
          >
            {EDIT.undo}
          </BareButton>
        </>
      )}
    </span>
  );
}

/** A row's own state in the edit: being edited, just saved (with its undo), refused. */
type Mark =
  | { at: string; kind: "editing" }
  | { at: string; kind: "saved"; undo: CardFieldBody | null }
  | { at: string; kind: "failed"; line: string };

/** The hand edit's state for the whole card: one row at a time, and the values shown while a save runs. */
function useCardEdit(save: SaveField | undefined) {
  const [mark, setMark] = useState<Mark | null>(null);
  const [adding, setAdding] = useState<EditGroup | null>(null);
  /** The value shown at once while its save runs (null: removed). */
  const [shown, setShown] = useState<Map<string, string | null>>(new Map());
  useEffect(() => {
    if (mark?.kind !== "saved") return;
    const t = setTimeout(() => setMark((m) => (m === mark ? null : m)), 5000);
    return () => clearTimeout(t);
  }, [mark]);

  const write = async (body: CardFieldBody, undo: CardFieldBody | null) => {
    if (!save) return;
    const at = keyOf(body.group, body.label);
    setShown((m) => new Map(m).set(at, body.value));
    setMark(null);
    // A slow answer never takes the place of a row the reader has moved on to.
    const settle = (next: Mark) => setMark((m) => (m === null || m.at === at ? next : m));
    try {
      await save(body);
      settle({ at, kind: "saved", undo });
    } catch (error) {
      settle({ at, kind: "failed", line: failedLine(error) });
    } finally {
      setShown((m) => {
        const next = new Map(m);
        next.delete(at);
        return next;
      });
    }
  };

  /** A row's value changed by hand. `before` is the field as it stood (null: a new field). */
  const change = (
    group: EditGroup,
    label: string,
    before: { value: string | null; state: FieldState | null } | null,
    typed: string | null,
  ) => {
    setMark(null);
    if (typed === null) return;
    // A card's text holds no line break or tab (the service refuses them): a pasted one becomes a space.
    const value = typed.replace(/\s+/g, " ").trim();
    const old = before?.value ?? null;
    // An empty value leaves the field as it was: the spec has no removal by hand.
    if (value === "" || value === (old ?? "")) return;
    // Geri al writes back exactly what stood: a person's field, or nothing where there was none.
    const undo: CardFieldBody | null =
      before === null
        ? { group, label, value: null, state: "ours" }
        : old !== null &&
            (group === "for_us" || before.state === "ours" || before.state === "confirmed")
          ? { group, label, value: old, state: before.state === "confirmed" ? "confirmed" : "ours" }
          : null;
    void write({ group, label, value, state: "ours" }, undo);
  };

  const undo = (body: CardFieldBody) => void write(body, null);
  return { mark, setMark, adding, setAdding, shown, change, undo };
}

/** When an edit ends and the focus fell to the page, it goes back to the row's own button. */
function useFocusBack<E extends HTMLElement>(editing: boolean) {
  const box = useRef<E>(null);
  const was = useRef(editing);
  useEffect(() => {
    if (was.current && !editing) {
      const lost = document.activeElement === null || document.activeElement === document.body;
      if (lost) box.current?.querySelector("button")?.focus({ preventScroll: true });
    }
    was.current = editing;
  }, [editing]);
  return box;
}

/** What a hand edit would be given: the group and the row, and the field. */
export type EditAt = { group: CompanyCard["groups"][number]["key"] | "voice"; field: CardField };

/** A section label: the label type, grey-5, over a grey-2 line. */
const label = "lbl tracking-[0.07em] text-grey-5";

/** A value longer than this is a paragraph: three lines first, then "Tümü". A sentence is never cut. */
export const LONG_VALUE = 240;

function Row({
  field,
  value: shownValue,
  editing,
  mark,
  onEdit,
  onDone,
  onUndo,
}: {
  field: CardField;
  /** The value shown while a save runs (null: removed); undefined: the field's own. */
  value?: string | null | undefined;
  editing: boolean;
  mark: Mark | null;
  onEdit?: (() => void) | undefined;
  onDone: (typed: string | null) => void;
  onUndo: (() => void) | null;
}) {
  const own = shownValue === undefined ? field.value : shownValue;
  const value = own ?? "Bilinmiyor";
  const tone = own === null ? "text-grey-5" : "text-paper";
  // A field saved by hand is Bizden from the moment it is written.
  const state: FieldState | null = shownValue !== undefined ? "ours" : field.state;
  const box = useFocusBack<HTMLDivElement>(editing);
  // Every sentence is shown whole (his word of 14 Dec: "why does every sentence get cut"). Only a long paragraph
  // stands in three lines at first, with "Tümü" to open it.
  const long = own !== null && own.length > LONG_VALUE;
  const [whole, setWhole] = useState(false);
  const clamp = long && !whole ? "line-clamp-3" : "";
  return (
    <div
      ref={box}
      data-row=""
      className={`group relative flex min-h-9 items-start gap-2 border-b border-grey-2 py-1 pr-1 ${onEdit && !editing ? "hov:bg-grey-2" : ""}`}
    >
      <span className="w-[116px] flex-none py-1 pl-2 break-words text-grey-5">{field.label}</span>
      {editing ? (
        <InPlace label={field.label} start={field.value ?? ""} onDone={onDone} />
      ) : (
        <div className="flex min-w-0 flex-1 flex-col items-start">
          {onEdit ? (
            <BareButton
              onPress={onEdit}
              label={EDIT.edit(field.label, value)}
              className={`min-h-7 w-full cursor-text px-2 py-1 text-left break-words whitespace-pre-line ${clamp} ${tone}`}
            >
              {value}
            </BareButton>
          ) : (
            <span className={`w-full px-2 py-1 break-words whitespace-pre-line ${clamp} ${tone}`}>
              {value}
            </span>
          )}
          {long && (
            <BareButton
              onPress={() => setWhole(!whole)}
              data={["whole", whole ? "open" : "folded"]}
              className="cursor-pointer px-2 text-num text-grey-5 underline underline-offset-4 hover:text-paper"
            >
              {whole ? "Kısalt" : "Tümü"}
            </BareButton>
          )}
        </div>
      )}
      {mark?.kind === "saved" ? (
        <SavedMark onUndo={onUndo} />
      ) : (
        onEdit &&
        !editing && (
          <Pencil
            aria-hidden="true"
            size={12}
            className="invisible flex-none group-hover:visible"
          />
        )
      )}
      {!editing && own !== null && state !== null && <SourceChip state={state} />}
      {mark?.kind === "failed" && (
        <span
          role="alert"
          className="absolute top-full right-1 z-10 bg-night px-1 text-num text-risk"
        >
          {mark.line}
        </span>
      )}
    </div>
  );
}

/** The fold of a tag, as the service matches them (tr-TR, case folded). */
const fold = (tag: string) => tag.trim().toLocaleLowerCase("tr-TR");

/** The tag line's own state: adding, just saved (with its undo), refused. */
type TagMark =
  | { kind: "adding" }
  | { kind: "saved"; undo: CardTagBody | null }
  | { kind: "failed"; line: string };

/** The tags: chips, "×" on the one under the pointer, "+ Etiket" at the end (F7.5). */
function Tags({ card, onTag }: { card: CompanyCard; onTag?: SaveTag | undefined }) {
  const [mark, setMark] = useState<TagMark | null>(null);
  /** The tags shown at once while a write runs: added ones in, removed ones out. */
  const [shown, setShown] = useState<{ add: string | null; gone: string | null }>({
    add: null,
    gone: null,
  });
  useEffect(() => {
    if (mark?.kind !== "saved") return;
    const t = setTimeout(() => setMark((m) => (m === mark ? null : m)), 5000);
    return () => clearTimeout(t);
  }, [mark]);
  const ours = new Set((card.tags_ours ?? []).map(fold));
  const tags = card.tags.filter((t) => shown.gone === null || fold(t) !== fold(shown.gone));
  if (shown.add !== null && !tags.some((t) => fold(t) === fold(shown.add as string)))
    tags.push(shown.add);
  const editable = onTag !== undefined;
  if (tags.length === 0 && !editable) return null;

  const write = async (body: CardTagBody, undo: CardTagBody | null) => {
    if (!onTag) return;
    setShown(body.op === "add" ? { add: body.tag, gone: null } : { add: null, gone: body.tag });
    setMark(null);
    try {
      await onTag(body);
      setMark({ kind: "saved", undo });
    } catch (error) {
      setMark({ kind: "failed", line: failedLine(error) });
    } finally {
      setShown({ add: null, gone: null });
    }
  };
  const add = (typed: string | null) => {
    setMark(null);
    const tag = (typed ?? "").replace(/\s+/g, " ").trim();
    if (tag === "") return;
    const had = card.tags.find((t) => fold(t) === fold(tag));
    // A tag research found, added by hand, becomes ours: removing it again would drop it, not put it back.
    void write({ tag, op: "add" }, had ? null : { tag, op: "remove" });
  };
  const remove = (tag: string) =>
    // Only a tag of our own comes back exactly by an add; a found one would come back as ours.
    void write({ tag, op: "remove" }, ours.has(fold(tag)) ? { tag, op: "add" } : null);

  const full = card.tags.length >= CARD_TAGS_MAX;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 min-[2200px]:mb-6">
      {tags.length > 0 && (
        <ul aria-label={EDIT.tags} className="contents">
          {tags.map((tag) => (
            <li
              key={tag}
              data-tag={tag}
              data-ours={ours.has(fold(tag)) || tag === shown.add ? "" : undefined}
              className={`group inline-flex h-6 items-center gap-1 border pl-2 text-num text-grey-6 ${
                ours.has(fold(tag)) || tag === shown.add
                  ? "border-dashed border-grey-4"
                  : "border-grey-3"
              } ${editable ? "pr-[3px]" : "pr-2"}`}
            >
              {tag}
              {editable && (
                <BareButton
                  onPress={() => remove(tag)}
                  label={EDIT.removeTag(tag)}
                  className="inline-flex size-[18px] items-center justify-center text-grey-4 group-hover:text-grey-6 hov:bg-grey-3 hov:text-paper"
                >
                  <X aria-hidden="true" size={12} />
                </BareButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable &&
        (mark?.kind === "adding" ? (
          <span className="w-[136px]">
            <InPlace label={EDIT.tagName} start="" onDone={add} />
          </span>
        ) : (
          !full && (
            <BareButton
              onPress={() => setMark({ kind: "adding" })}
              label={EDIT.addTag}
              className="inline-flex h-6 items-center gap-1 border border-grey-2 pr-2 pl-1.5 text-num text-grey-5 hov:border-grey-3 hov:text-paper prs:bg-grey-3"
            >
              <Plus aria-hidden="true" size={12} />
              {EDIT.tagName}
            </BareButton>
          )
        ))}
      {mark?.kind === "saved" && (
        <SavedMark onUndo={mark.undo ? () => void write(mark.undo as CardTagBody, null) : null} />
      )}
      {mark?.kind === "failed" && (
        <span role="alert" className="text-num text-risk">
          {mark.line}
        </span>
      )}
    </div>
  );
}

/** "+ Alan ekle" in a block's label line. */
function AddButton({ onPress, word = EDIT.add }: { onPress: () => void; word?: string }) {
  return (
    <BareButton
      onPress={onPress}
      className="lbl-plain ml-auto h-6 px-1.5 text-grey-6 hov:bg-grey-2 hov:text-paper"
    >
      {word}
    </BareButton>
  );
}

export function KartBody({
  card,
  view,
  slug,
  onSave,
  onTag,
  onEdit,
}: {
  card: CompanyCard;
  view: MapView;
  slug: string;
  /** The hand edit (F5.8). Given, rows turn editable and the add buttons are drawn. */
  onSave?: SaveField | undefined;
  /** The tags by hand (F7.5). Given, "×" and "+ Etiket" are drawn. */
  onTag?: SaveTag | undefined;
  /** The old seam: given (and no onSave), a press hands the row over and the caller owns the field. */
  onEdit?: ((at: EditAt) => void) | undefined;
}) {
  const our = view === "our";
  const edit = useCardEdit(onSave);
  const editable = onSave !== undefined;
  const markOf = (at: string) => (edit.mark?.at === at ? edit.mark : null);
  const editingAt = (at: string) => edit.mark?.kind === "editing" && edit.mark.at === at;
  const startEdit = (at: string) => edit.setMark({ at, kind: "editing" });
  const undoOf = (at: string) => {
    const m = markOf(at);
    return m?.kind === "saved" && m.undo ? () => edit.undo(m.undo as CardFieldBody) : null;
  };
  const addTo = (group: EditGroup) => (added: { label: string; value: string } | null) => {
    edit.setAdding(null);
    if (!added) return;
    const name = added.label.replace(/\s+/g, " ").trim();
    // A label the block already has is that field written over, with its own undo.
    const had =
      group === "for_us"
        ? card.for_us.find((f) => f.label === name)
        : card.groups.find((g) => g.key === group)?.fields.find((f) => f.label === name);
    const before = had ? { value: had.value, state: "state" in had ? had.state : null } : null;
    edit.change(group, name, before, added.value);
  };

  const voiceLabel = card.voice?.label ?? EDIT.voiceName;
  const voiceAt = keyOf("voice", voiceLabel);
  const voiceShown = edit.shown.has(voiceAt) ? edit.shown.get(voiceAt) : undefined;
  const voiceValue = voiceShown === undefined ? (card.voice?.value ?? null) : voiceShown;
  const voiceState: FieldState | null =
    voiceShown !== undefined ? "ours" : (card.voice?.state ?? null);
  const voiceMark = markOf(voiceAt);

  return (
    <div data-kart="" className="px-8 py-4 min-[2200px]:py-6">
      <Tags card={card} onTag={onTag} />
      <div className="grid grid-cols-2 gap-x-8 gap-y-6 min-[2200px]:gap-y-8">
        {card.groups.map((group) => (
          <section key={group.key} aria-label={GROUP[group.key]} className="min-w-0">
            <h3 className={`${label} flex h-7 items-end border-b border-grey-2 pb-2 pl-2`}>
              {GROUP[group.key]}
              {editable && edit.adding !== group.key && (
                <AddButton onPress={() => edit.setAdding(group.key)} />
              )}
            </h3>
            {group.fields.map((field) => {
              const at = keyOf(group.key, field.label);
              return (
                <Row
                  key={field.label}
                  field={field}
                  value={edit.shown.has(at) ? edit.shown.get(at) : undefined}
                  editing={editingAt(at)}
                  mark={markOf(at)}
                  onEdit={
                    editable
                      ? () => startEdit(at)
                      : onEdit
                        ? () => onEdit({ group: group.key, field })
                        : undefined
                  }
                  onDone={(typed) =>
                    edit.change(
                      group.key,
                      field.label,
                      { value: field.value, state: field.state },
                      typed,
                    )
                  }
                  onUndo={undoOf(at)}
                />
              );
            })}
            {edit.adding === group.key && <AddRow onDone={addTo(group.key)} />}
          </section>
        ))}
      </div>
      <div className="mt-6 grid grid-cols-2 items-start gap-x-8 min-[2200px]:mt-8">
        <section aria-label="Kendi sözleriyle" className="min-w-0">
          <h3 className={`${label} flex items-end border-b border-grey-2 pb-2 pl-2`}>
            Kendi sözleriyle
            {editable && voiceValue === null && !editingAt(voiceAt) && (
              <AddButton word={EDIT.addVoice} onPress={() => startEdit(voiceAt)} />
            )}
          </h3>
          {editingAt(voiceAt) ? (
            <div className="mt-4 flex pl-2">
              <InPlace
                many
                label={EDIT.voiceLabel}
                start={card.voice?.value ?? ""}
                onDone={(typed) =>
                  edit.change(
                    "voice",
                    voiceLabel,
                    card.voice ? { value: card.voice.value, state: card.voice.state } : null,
                    typed,
                  )
                }
              />
            </div>
          ) : voiceValue ? (
            <>
              {editable ? (
                <BareButton
                  onPress={() => startEdit(voiceAt)}
                  label={EDIT.edit(EDIT.voiceLabel, voiceValue)}
                  className="group mt-4 mb-2 block w-full cursor-text pl-2 text-left hov:bg-grey-2"
                >
                  <blockquote className="text-head leading-[1.35] text-paper">
                    “{voiceValue}”
                  </blockquote>
                </BareButton>
              ) : (
                <blockquote className="mt-4 mb-2 pl-2 text-head leading-[1.35] text-paper">
                  “{voiceValue}”
                </blockquote>
              )}
              {(voiceState || voiceMark) && (
                <p className="flex items-center gap-2 pl-2">
                  {voiceState && <SourceChip state={voiceState} />}
                  {voiceMark?.kind === "saved" && <SavedMark onUndo={undoOf(voiceAt)} />}
                </p>
              )}
            </>
          ) : (
            <p className="mt-4 pl-2 text-grey-5">Henüz yok.</p>
          )}
          {voiceMark?.kind === "failed" && (
            <p role="alert" className="mt-1 pl-2 text-num text-risk">
              {voiceMark.line}
            </p>
          )}
        </section>
        {our && (card.for_us.length > 0 || editable) && (
          <section
            aria-label="Bizim için"
            className="border border-dashed border-grey-3 bg-night px-4 py-3"
          >
            <h3 className={`${label} flex items-center`}>
              Bizim için · yalnız newworker görür
              {editable && edit.adding !== "for_us" && (
                <AddButton onPress={() => edit.setAdding("for_us")} />
              )}
            </h3>
            <div className="mt-1 grid gap-1 text-lead text-grey-6">
              {card.for_us.map((item) => {
                const at = keyOf("for_us", item.label);
                const shown = edit.shown.has(at) ? edit.shown.get(at) : undefined;
                const value = shown === undefined ? item.value : shown;
                const m = markOf(at);
                if (value === null) return null;
                return (
                  <div key={item.label} data-for-us="">
                    {editingAt(at) ? (
                      <div className="flex items-start gap-2">
                        <span className="pt-1.5 text-grey-5">{item.label}: </span>
                        <InPlace
                          many
                          label={item.label}
                          start={item.value}
                          onDone={(typed) =>
                            edit.change(
                              "for_us",
                              item.label,
                              { value: item.value, state: null },
                              typed,
                            )
                          }
                        />
                      </div>
                    ) : editable ? (
                      <BareButton
                        onPress={() => startEdit(at)}
                        label={EDIT.edit(item.label, value)}
                        className="block w-full cursor-text text-left hov:bg-grey-2"
                      >
                        <span className="text-grey-5">{item.label}: </span>
                        {value}
                      </BareButton>
                    ) : (
                      <p>
                        <span className="text-grey-5">{item.label}: </span>
                        {value}
                      </p>
                    )}
                    {m?.kind === "saved" && <SavedMark onUndo={undoOf(at)} />}
                    {m?.kind === "failed" && (
                      <p role="alert" className="text-num text-risk">
                        {m.line}
                      </p>
                    )}
                  </div>
                );
              })}
              {edit.adding === "for_us" && <AddRow onDone={addTo("for_us")} />}
            </div>
          </section>
        )}
      </div>
      {our && <HoldSwitch slug={slug} />}
    </div>
  );
}

/** Our founders and engineers edit the card, in the Biz view (F5.8's editCard; a customer is refused). */
export function mayEditCard(role: string | undefined, view: MapView): boolean {
  return view === "our" && (role === "founder" || role === "engineer");
}

const EMPTY_CARD: CompanyCard = {
  title: null,
  tags: [],
  groups: (["who", "shape", "what", "run"] as const).map((key) => ({ key, fields: [] })),
  voice: null,
  for_us: [],
};

/** The tab: asks the card, then draws it. A Brain with no card says so. */
export function KartTab({
  slug,
  name,
  view = "our",
}: {
  slug: string;
  name: string;
  view?: MapView;
}) {
  const asked = useQuery(cardQuery(slug, name));
  const role = useQuery(meQuery).data?.person.role;
  const client = useQueryClient();
  const may = mayEditCard(role, view);
  // A Brain with no card yet: our people may start one (the service makes an empty card on the first write).
  const card = asked.data?.card ?? (asked.isSuccess && may ? EMPTY_CARD : undefined);
  if (!card) {
    return (
      <p role="status" className="px-8 py-6 text-grey-5">
        {asked.isPending ? "Yükleniyor" : "Şirket kartı henüz yok."}
      </p>
    );
  }
  const save: SaveField = async (body) => {
    const reply = await api.cardField(slug, body);
    client.setQueryData(cardQuery(slug, name).queryKey, (old) =>
      old ? { ...old, card: reply.card } : { phase: null, card: reply.card },
    );
  };
  const tag: SaveTag = async (body) => {
    const reply = await api.cardTag(slug, body);
    client.setQueryData(cardQuery(slug, name).queryKey, (old) =>
      old ? { ...old, card: reply.card } : { phase: null, card: reply.card },
    );
  };
  return (
    <KartBody
      card={card}
      view={view}
      slug={slug}
      onSave={may ? save : undefined}
      onTag={may ? tag : undefined}
    />
  );
}
