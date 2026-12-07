// The company window: the card drawing in the Brain bar opens it (frame round 3, coModal).
// Tags, then Kim / Biçim / Ne yapar / Nasıl çalışır with each field's state mark (Bulundu, Bizden,
// Onaylı), their own words, and "Bizim için", which the Onlar view never shows. Esc closes it.

import { Dialog } from "@base-ui/react/dialog";
import type { CardField, CompanyCard, FieldState } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { cardQuery } from "../api/queries.js";
import type { MapView } from "../map/types.js";
import { Icon } from "../shell/icons.js";
import { HoldSwitch } from "./HoldSwitch.js";

const GROUP_NAME: Record<CompanyCard["groups"][number]["key"], string> = {
  who: "Kim",
  shape: "Biçim",
  what: "Ne yapar",
  run: "Nasıl çalışır",
};

export const STATE_WORD: Record<FieldState, string> = {
  found: "Bulundu",
  ours: "Bizden",
  confirmed: "Onaylı",
};
/** Bulundu: an empty square. Bizden: a grey one. Onaylı: a filled data colour, as the preview. */
const STATE_MARK: Record<FieldState, string> = {
  found: "border border-grey-5",
  ours: "bg-grey-5",
  confirmed: "bg-data-5",
};

function StateMark({ state }: { state: FieldState }) {
  return (
    <i
      role="img"
      aria-label={STATE_WORD[state]}
      title={STATE_WORD[state]}
      data-state={state}
      className={`block size-2 flex-none self-center ${STATE_MARK[state]}`}
    />
  );
}

function Field({ field }: { field: CardField }) {
  return (
    <div className="grid grid-cols-[96px_1fr_12px] items-baseline gap-2.5 py-1 text-[13px] desk:grid-cols-[110px_1fr_12px]">
      <span className="text-grey-5">{field.label}</span>
      <span className={field.value === null ? "text-grey-5" : "text-paper"}>
        {field.value ?? "Bilinmiyor"}
      </span>
      {field.value !== null && field.state !== null ? <StateMark state={field.state} /> : <i />}
    </div>
  );
}

const head = "mb-2 text-[11px] font-medium tracking-[0.09em] text-grey-5";
/** The headings in capitals, typed so (no case is changed by code). */
const GROUP_HEAD: Record<CompanyCard["groups"][number]["key"], string> = {
  who: "KİM",
  shape: "BİÇİM",
  what: "NE YAPAR",
  run: "NASIL ÇALIŞIR",
};

/** "ÖT" for "Örnek Tekstil": the first letter of the first two words, as typed. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("");
}

function Body({
  slug,
  name,
  card,
  view,
}: {
  slug: string;
  name: string;
  card: CompanyCard;
  view: MapView;
}) {
  return (
    <>
      <div className="sticky top-0 flex items-start gap-4 border-b border-grey-2 bg-grey-1 py-4 pr-3 pl-6">
        <span
          aria-hidden="true"
          data-initials=""
          className="grid size-12 flex-none place-items-center bg-grey-2 text-[15px] font-medium"
        >
          {initials(name)}
        </span>
        <div className="min-w-0 flex-1">
          <Dialog.Title className="text-[20px] font-medium">{name}</Dialog.Title>
          {card.title && <p className="mt-0.5 text-[13px] text-grey-5">{card.title}</p>}
          {card.tags.length > 0 && (
            <ul aria-label="Etiketler" className="mt-2.5 flex flex-wrap gap-1.5">
              {card.tags.map((tag) => (
                <li key={tag} className="border border-grey-3 px-2 py-0.5 text-[12px] text-grey-7">
                  {tag}
                </li>
              ))}
            </ul>
          )}
        </div>
        <Dialog.Close
          aria-label="Kapat"
          className="grid size-[34px] flex-none cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper"
        >
          <Icon name="close" />
        </Dialog.Close>
      </div>
      <div className="grid desk:grid-cols-2">
        {card.groups.map((group) => (
          <section
            key={group.key}
            aria-label={GROUP_NAME[group.key]}
            className="border-b border-grey-2 px-6 py-4 desk:odd:border-r"
          >
            <h3 className={head}>{GROUP_HEAD[group.key]}</h3>
            {group.fields.map((field) => (
              <Field key={field.label} field={field} />
            ))}
          </section>
        ))}
      </div>
      {card.voice?.value && (
        <blockquote className="border-b border-grey-2 px-6 py-4 text-[15px] leading-normal text-grey-7">
          “{card.voice.value}”
          <span className="mt-1.5 block text-[12px] text-grey-5">Kendi sözleriyle</span>
        </blockquote>
      )}
      {view === "our" && card.for_us.length > 0 && (
        <section aria-label="Bizim için" className="border-b border-grey-2 px-6 py-4">
          <h3 className={head}>BİZİM İÇİN</h3>
          {card.for_us.map((item) => (
            <Field key={item.label} field={{ label: item.label, value: item.value, state: null }} />
          ))}
        </section>
      )}
      {view === "our" && <HoldSwitch slug={slug} />}
      <p className="flex gap-4 px-6 py-3 text-[12px] text-grey-5">
        {(["found", "ours", "confirmed"] as const).map((state) => (
          <span key={state} className="flex items-center gap-1.5">
            <i aria-hidden="true" className={`block size-2 ${STATE_MARK[state]}`} />
            {STATE_WORD[state]}
          </span>
        ))}
      </p>
    </>
  );
}

export function CompanyWindow({
  slug,
  name,
  view,
  open,
  onOpenChange,
}: {
  slug: string;
  name: string;
  view: MapView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const asked = useQuery({ ...cardQuery(slug, name), enabled: open });
  const card = asked.data?.card;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-night opacity-80" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100%-48px)] w-[min(760px,calc(100%-32px))] -translate-1/2 overflow-auto border border-grey-3 bg-grey-1 outline-none">
          {card ? (
            <Body slug={slug} name={name} card={card} view={view} />
          ) : (
            <div className="flex items-center justify-between gap-4 py-4 pr-3 pl-6">
              <Dialog.Title className="text-[20px] font-medium">{name}</Dialog.Title>
              <p role="status" className="text-grey-5">
                {asked.isPending ? "Yükleniyor" : "Şirket kartı henüz yok."}
              </p>
              <Dialog.Close
                aria-label="Kapat"
                className="grid size-[34px] flex-none cursor-pointer place-items-center text-grey-6 hover:bg-grey-2"
              >
                <Icon name="close" />
              </Dialog.Close>
            </div>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
