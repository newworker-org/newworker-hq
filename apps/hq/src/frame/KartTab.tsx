// Şirket kartı, the first tab of the Brain window (sitting 1, A3), READ ONLY.
//
// Tags; KİM, BİÇİM, NE YAPAR, NASIL ÇALIŞIR in two columns; KENDİ SÖZLERİYLE; the dashed "Bizim için"
// block, which the Onlar view never has. Each row: its label (116 wide), the value, the source chip
// (Bulundu 1 px grey-3, Bizden dashed grey-4, Onaylı 1 px paper).
//
// No hand edit: no call writes the card (no PATCH in packages/contracts). So no pencil, no "+ Alan
// ekle", no "+ Etiket", no "×" is drawn. The one seam is `onEdit`: given, a row becomes a button, its
// ground goes grey-2 on hover and the pencil shows; the caller owns the field. Nothing gives it today.

import type { CardField, CompanyCard, FieldState } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { cardQuery } from "../api/queries.js";
import type { MapView } from "../map/types.js";
import { BareButton } from "../ui/parts/Bare.js";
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

/** The source chip: 20 high, the label size. */
export function SourceChip({ state }: { state: FieldState }) {
  return (
    <span
      data-state={state}
      className={`inline-flex h-5 flex-none items-center border px-1.5 text-num whitespace-nowrap ${CHIP[state]}`}
    >
      {STATE_WORD[state]}
    </span>
  );
}

/** What a hand edit would be given: the group and the row, and the field. */
export type EditAt = { group: CompanyCard["groups"][number]["key"] | "voice"; field: CardField };

/** A section label: the label type, grey-5, over a grey-2 line. */
const label = "lbl tracking-[0.07em] text-grey-5";

function Row({ field, onEdit }: { field: CardField; onEdit?: (() => void) | undefined }) {
  const value = field.value ?? "Bilinmiyor";
  const tone = field.value === null ? "text-grey-5" : "text-paper";
  return (
    <div
      data-row=""
      className={`group relative flex h-9 items-center gap-2 border-b border-grey-2 pr-1 ${onEdit ? "hov:bg-grey-2" : ""}`}
    >
      <span className="w-[116px] flex-none truncate pl-2 text-grey-5">{field.label}</span>
      {onEdit ? (
        <BareButton
          onPress={onEdit}
          title={value}
          className={`h-8 min-w-0 flex-1 cursor-text truncate px-2 text-left ${tone}`}
        >
          {value}
        </BareButton>
      ) : (
        <span title={value} className={`min-w-0 flex-1 truncate px-2 ${tone}`}>
          {value}
        </span>
      )}
      {onEdit && (
        <Pencil aria-hidden="true" size={12} className="invisible flex-none group-hover:visible" />
      )}
      {field.value !== null && field.state !== null && <SourceChip state={field.state} />}
    </div>
  );
}

export function KartBody({
  card,
  view,
  slug,
  onEdit,
}: {
  card: CompanyCard;
  view: MapView;
  slug: string;
  /** The seam to a hand edit (a gap: no endpoint writes the card). Given, rows turn editable. */
  onEdit?: ((at: EditAt) => void) | undefined;
}) {
  const our = view === "our";
  return (
    <div data-kart="" className="px-8 py-4 min-[2200px]:py-6">
      {card.tags.length > 0 && (
        <ul aria-label="Etiketler" className="mb-4 flex flex-wrap gap-2 min-[2200px]:mb-6">
          {card.tags.map((tag) => (
            <li
              key={tag}
              className="inline-flex h-6 items-center border border-grey-3 px-2 text-num text-grey-6"
            >
              {tag}
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-x-8 gap-y-6 min-[2200px]:gap-y-8">
        {card.groups.map((group) => (
          <section key={group.key} aria-label={GROUP[group.key]} className="min-w-0">
            <h3 className={`${label} flex h-7 items-end border-b border-grey-2 pb-2 pl-2`}>
              {GROUP[group.key]}
            </h3>
            {group.fields.map((field) => (
              <Row
                key={field.label}
                field={field}
                onEdit={onEdit ? () => onEdit({ group: group.key, field }) : undefined}
              />
            ))}
          </section>
        ))}
      </div>
      <div className="mt-6 grid grid-cols-2 items-start gap-x-8 min-[2200px]:mt-8">
        <section aria-label="Kendi sözleriyle" className="min-w-0">
          <h3 className={`${label} border-b border-grey-2 pb-2 pl-2`}>Kendi sözleriyle</h3>
          {card.voice?.value ? (
            <>
              <blockquote className="mt-4 mb-2 pl-2 text-title leading-[1.35] text-paper">
                “{card.voice.value}”
              </blockquote>
              {card.voice.state && (
                <p className="pl-2">
                  <SourceChip state={card.voice.state} />
                </p>
              )}
            </>
          ) : (
            <p className="mt-4 pl-2 text-grey-5">Henüz yok.</p>
          )}
        </section>
        {our && card.for_us.length > 0 && (
          <section
            aria-label="Bizim için"
            className="border border-dashed border-grey-3 bg-night px-4 py-3"
          >
            <h3 className={label}>Bizim için · yalnız newworker görür</h3>
            <div className="mt-1 grid gap-1 text-lead text-grey-6">
              {card.for_us.map((item) => (
                <p key={item.label}>
                  <span className="text-grey-5">{item.label}: </span>
                  {item.value}
                </p>
              ))}
            </div>
          </section>
        )}
      </div>
      {our && <HoldSwitch slug={slug} />}
    </div>
  );
}

/** The tab: asks the card, then draws it. A Brain with no card says so. */
export function KartTab({
  slug,
  name,
  view = "our",
  onEdit,
}: {
  slug: string;
  name: string;
  view?: MapView;
  onEdit?: ((at: EditAt) => void) | undefined;
}) {
  const asked = useQuery(cardQuery(slug, name));
  const card = asked.data?.card;
  if (!card) {
    return (
      <p role="status" className="px-8 py-6 text-grey-5">
        {asked.isPending ? "Yükleniyor" : "Şirket kartı henüz yok."}
      </p>
    );
  }
  return <KartBody card={card} view={view} slug={slug} onEdit={onEdit} />;
}
