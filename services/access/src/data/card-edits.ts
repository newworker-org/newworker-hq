// Contract line F5.8 (his yes of 13 Dec 2026, 9:27 PM; migration 0082): a person's own edits of a Brain's company card
// (Şirket kartı), and their history. Signed-in work, as hq_app, founders and engineers only (the route checks).
//
// The card is held under its row lock (`select card from brain where id = $1 for update`), the same lock a research
// round's close takes (data/close.ts writeCloseCard), so an edit and a close never lose each other. A field a person
// writes is "ours" or "confirmed", which the close's merge keeps (work/close-rules.ts mergeFound). An edited field keeps
// no `claims`: its proof is who and when, in card_edit, written in the same piece of work.

import {
  type BrainLife,
  CARD_GROUPS,
  CARD_LABEL_MAX,
  type CardField,
  type CompanyCard,
  companyCard,
  isClosedLife,
} from "@hq/contracts";
import type { DbPool } from "../platform/types.js";
import { inBrain, work } from "./tx.js";

export type CardEditGroup = "who" | "shape" | "what" | "run" | "voice" | "for_us";

export type CardFieldEdit = {
  group: CardEditGroup;
  /** Trimmed by the route. Ignored for voice, which keeps its own label. */
  label: string;
  /** Trimmed by the route. Null: remove a field a person wrote. */
  value: string | null;
  /** Ignored for for_us, whose rows have no state. */
  state: "ours" | "confirmed";
};

export type CardEdited =
  | { card: CompanyCard }
  | {
      refused:
        | "not_found"
        | "brain_archived"
        /** The stored card does not read as a company card: it is never replaced. */
        | "card_unreadable"
        /** A remove of a field the card does not hold. */
        | "no_field"
        /** A remove of a field research found: a person may only overwrite it. */
        | "found_field";
    };

export type CardEditLine = {
  at: string;
  by: { id: string; name: string | null };
  group: CardEditGroup;
  label: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

/** The voice's label when the card has none yet ("Kendi sözleriyle" on the screen). */
export const VOICE_LABEL = "Ses";

const fold = (s: string): string => s.trim().toLocaleLowerCase("tr-TR");

/**
 * The label a history row keeps: a stored label is not checked (research and older cards write any text), so it is
 * cleaned to the row's rule (no control character, trimmed, at most 80 characters); an empty one takes the typed label.
 */
export function historyLabel(stored: string, typed: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are taken out of the history's label
  const clean = Array.from(stored.replace(/[\u0000-\u001f\u007f]/g, " ").trim())
    .slice(0, CARD_LABEL_MAX)
    .join("")
    .trim();
  return clean === "" ? typed : clean;
}

export const emptyCard = (): CompanyCard => ({
  title: null,
  tags: [],
  groups: CARD_GROUPS.map((key) => ({ key, fields: [] })),
  voice: null,
  for_us: [],
});

/** A field as it is kept in the history: its label, value and state, never the facts it rested on. */
const kept = (f: { label: string; value: string | null; state?: string | null }) =>
  f.state === undefined
    ? { label: f.label, value: f.value }
    : { label: f.label, value: f.value, state: f.state };

type Applied =
  | { card: CompanyCard; label: string; before: object | null; after: object | null }
  | { refused: "no_field" | "found_field" };

/** A person may remove what a person wrote; research's found values are only ever overwritten. */
const written = (state: string | null | undefined) => state === "ours" || state === "confirmed";

/**
 * The card with one field set or removed. Pure: the stored card is not changed. A label is matched inside its own
 * group, trimmed and case folded (tr-TR), as the close's merge matches it.
 */
export function applyFieldEdit(stored: CompanyCard, edit: CardFieldEdit): Applied {
  const card = structuredClone(stored);
  for (const key of CARD_GROUPS) {
    if (!card.groups.some((g) => g.key === key)) card.groups.push({ key, fields: [] });
  }

  if (edit.group === "voice") {
    const was = card.voice;
    if (edit.value === null) {
      if (was === null || was.value === null) return { refused: "no_field" };
      if (!written(was.state)) return { refused: "found_field" };
      card.voice = null;
      return { card, label: was.label, before: kept(was), after: null };
    }
    const label = was?.label?.trim() ? was.label : VOICE_LABEL;
    const next: CardField = { label, value: edit.value, state: edit.state };
    card.voice = next;
    return { card, label, before: was === null ? null : kept(was), after: kept(next) };
  }

  if (edit.group === "for_us") {
    const at = card.for_us.findIndex((r) => fold(r.label) === fold(edit.label));
    const was = at === -1 ? undefined : card.for_us[at];
    if (edit.value === null) {
      if (was === undefined) return { refused: "no_field" };
      card.for_us.splice(at, 1);
      return { card, label: was.label, before: kept(was), after: null };
    }
    if (was === undefined) {
      card.for_us.push({ label: edit.label, value: edit.value });
      return {
        card,
        label: edit.label,
        before: null,
        after: { label: edit.label, value: edit.value },
      };
    }
    const next = { label: was.label, value: edit.value };
    card.for_us[at] = next;
    return { card, label: was.label, before: kept(was), after: next };
  }

  const group = card.groups.find((g) => g.key === edit.group);
  if (!group) throw new Error("a card group is missing after it was added");
  const at = group.fields.findIndex((f) => fold(f.label) === fold(edit.label));
  const was = at === -1 ? undefined : group.fields[at];
  if (edit.value === null) {
    if (was === undefined) return { refused: "no_field" };
    if (!written(was.state)) return { refused: "found_field" };
    group.fields.splice(at, 1);
    return { card, label: was.label, before: kept(was), after: null };
  }
  // A value a person typed rests on nobody's fact (contract line C4): the found value's list goes with it.
  const next: CardField = { label: was?.label ?? edit.label, value: edit.value, state: edit.state };
  if (was === undefined) group.fields.push(next);
  else group.fields[at] = next;
  return {
    card,
    label: next.label,
    before: was === undefined ? null : kept(was),
    after: kept(next),
  };
}

/** One field set or removed, under the card's lock, with its line in card_edit. At most 5 statements. */
export async function editCardField(
  pool: DbPool,
  slug: string,
  personId: string,
  edit: CardFieldEdit,
): Promise<CardEdited> {
  return work(pool, async (tx) => {
    // One statement: the Brain, its life and its card, under the card's row lock, so an archive that commits meanwhile
    // is seen (archive locks the same row) and the card is never read stale.
    const held = await tx.query<{ id: string; life: BrainLife; card: unknown }>(
      "select id::text, life, card from brain where slug = $1 for update",
      [slug],
    );
    const brain = held[0];
    if (!brain) return { refused: "not_found" as const };
    if (isClosedLife(brain.life)) return { refused: "brain_archived" as const };
    const stored = brain.card ?? null;
    let card: CompanyCard;
    if (stored === null) card = emptyCard();
    else {
      // As the close's merge reads it: a key this code does not know stays as it is.
      if (!companyCard.safeParse(stored).success) return { refused: "card_unreadable" as const };
      card = stored as CompanyCard;
    }
    const applied = applyFieldEdit(card, edit);
    if ("refused" in applied) return { refused: applied.refused };
    return inBrain(tx, brain.id, async () => {
      // 0069 reads every fact the card adds; an edit adds none, so the Brain is named only for the seal.
      await tx.query("update brain set card = $2::jsonb where id = $1", [
        brain.id,
        JSON.stringify(applied.card),
      ]);
      await tx.query(
        `insert into card_edit (brain_id, person_id, group_key, label, before, after)
         values ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
        [
          brain.id,
          personId,
          edit.group,
          historyLabel(applied.label, edit.label),
          applied.before === null ? null : JSON.stringify(applied.before),
          applied.after === null ? null : JSON.stringify(applied.after),
        ],
      );
      return { card: applied.card };
    });
  });
}

/** A Brain's card edits, newest first, at most `limit`. Null: no such Brain. */
export async function cardHistory(
  pool: DbPool,
  slug: string,
  limit: number,
): Promise<CardEditLine[] | null> {
  return work(pool, async (tx) => {
    const brains = await tx.query<{ id: string }>("select id::text from brain where slug = $1", [
      slug,
    ]);
    const brain = brains[0];
    if (!brain) return null;
    return inBrain(tx, brain.id, async () => {
      const rows = await tx.query<{
        at: Date;
        person_id: string;
        name: string | null;
        group_key: CardEditGroup;
        label: string;
        before: Record<string, unknown> | null;
        after: Record<string, unknown> | null;
      }>(
        `select e.at, e.person_id::text, p.name, e.group_key, e.label, e.before, e.after
           from card_edit e
           left join person p on p.id = e.person_id
          where e.brain_id = $1
          order by e.at desc, e.id desc
          limit $2`,
        [brain.id, limit],
      );
      return rows.map((r) => ({
        at: r.at.toISOString(),
        by: { id: r.person_id, name: r.name },
        group: r.group_key,
        label: r.label,
        before: r.before,
        after: r.after,
      }));
    });
  });
}
