// The company window: the Brain button in the bar opens it (until the Brain window, the next task) (frame round 3, coModal).
// Tags, then Kim / Biçim / Ne yapar / Nasıl çalışır with each field's state word (Bulundu, Bizden,
// Onaylı), their own words, and "Bizim için", which the Onlar view never shows. At the foot "Yeni
// araştırma turu" and "Haritada gör". Esc closes it.

import { Dialog } from "@base-ui/react/dialog";
import type { CardField, CompanyCard, FieldState } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { cardQuery } from "../api/queries.js";
import type { MapView } from "../map/types.js";
import { Icon } from "../shell/icons.js";
import { useHandled, useKeyboard } from "../shell/keyboard.js";
import { Button } from "../ui/parts/Button.js";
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
/** Bulundu: grey, a guess still. Bizden: lighter, we wrote it. Onaylı: paper, a person confirmed it. */
const STATE_TONE: Record<FieldState, string> = {
  found: "text-grey-5",
  ours: "text-grey-6",
  confirmed: "text-paper",
};

/** The field's state as its word, at the right of the row (part 11: the word, not a square). */
function StateWord({ state }: { state: FieldState }) {
  return (
    <span data-state={state} className={`text-lbl ${STATE_TONE[state]}`}>
      {STATE_WORD[state]}
    </span>
  );
}

function Field({ field }: { field: CardField }) {
  return (
    <div className="grid grid-cols-[96px_1fr_56px] items-baseline gap-2.5 py-1 text-name desk:grid-cols-[110px_1fr_56px]">
      <span className="text-grey-5">{field.label}</span>
      <span className={field.value === null ? "text-grey-5" : "text-paper"}>
        {field.value ?? "Bilinmiyor"}
      </span>
      {field.value !== null && field.state !== null ? <StateWord state={field.state} /> : <i />}
    </div>
  );
}

const head = "mb-2 text-lbl font-medium text-grey-5";
/** The headings in capitals, typed so (no case is changed by code). */
const GROUP_HEAD: Record<CompanyCard["groups"][number]["key"], string> = {
  who: "Kim",
  shape: "Biçim",
  what: "Ne yapar",
  run: "Nasıl çalışır",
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
  onClose,
  onYol,
}: {
  slug: string;
  name: string;
  card: CompanyCard;
  view: MapView;
  onClose: () => void;
  onYol?: (() => void) | undefined;
}) {
  return (
    <>
      <div className="sticky top-0 flex items-start gap-4 border-b border-grey-2 bg-grey-1 py-4 pr-3 pl-6">
        <span
          aria-hidden="true"
          data-initials=""
          className="grid size-12 flex-none place-items-center bg-grey-2 text-name font-medium"
        >
          {initials(name)}
        </span>
        <div className="min-w-0 flex-1">
          <Dialog.Title className="text-title font-medium">{name}</Dialog.Title>
          {card.title && <p className="mt-0.5 text-name text-grey-5">{card.title}</p>}
          {card.tags.length > 0 && (
            <ul aria-label="Etiketler" className="mt-2.5 flex flex-wrap gap-1.5">
              {card.tags.map((tag) => (
                <li key={tag} className="border border-grey-3 px-2 py-0.5 text-num text-grey-7">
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
        <blockquote className="border-b border-grey-2 px-6 py-4 text-name leading-normal text-grey-7">
          “{card.voice.value}”
          <span className="mt-1.5 block text-num text-grey-5">Kendi sözleriyle</span>
        </blockquote>
      )}
      {view === "our" && card.for_us.length > 0 && (
        <section aria-label="Bizim için" className="border-b border-grey-2 px-6 py-4">
          <h3 className={head}>Bizim için</h3>
          {card.for_us.map((item) => (
            <Field key={item.label} field={{ label: item.label, value: item.value, state: null }} />
          ))}
        </section>
      )}
      {view === "our" && <HoldSwitch slug={slug} />}
      <Foot slug={slug} view={view} onClose={onClose} onYol={onYol} />
    </>
  );
}

/**
 * The foot: a new research round (only where the Brain's page can start one: a company Brain, in Biz)
 * and the way back to the Map. Each closes the card first.
 */
function Foot({
  slug,
  view,
  onClose,
  onYol,
}: {
  slug: string;
  view: MapView;
  onClose: () => void;
  /** Yol, the phase panel: until the Brain window holds both as tabs (the next task). */
  onYol?: (() => void) | undefined;
}) {
  const keyboard = useKeyboard();
  const canResearch = useHandled("research");
  const navigate = useNavigate();
  return (
    <div className="flex justify-end gap-2 px-6 py-3">
      {onYol && view === "our" && <Button label="Yol" onPress={onYol} />}
      {view === "our" && canResearch && (
        <Button
          label="Yeni araştırma turu"
          icon="find"
          onPress={() => {
            onClose();
            keyboard.run("research");
          }}
        />
      )}
      <Button
        kind="main"
        label="Haritada gör"
        icon="go"
        onPress={() => {
          onClose();
          void navigate({ to: "/brains/$slug", params: { slug } });
        }}
      />
    </div>
  );
}

export function CompanyWindow({
  slug,
  name,
  view,
  open,
  onOpenChange,
  onYol,
}: {
  slug: string;
  name: string;
  view: MapView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opens Yol in place of the card (frame/BrainOpen.tsx). */
  onYol?: () => void;
}) {
  const asked = useQuery({ ...cardQuery(slug, name), enabled: open });
  const card = asked.data?.card;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-night opacity-80" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100%-48px)] w-[min(760px,calc(100%-32px))] -translate-1/2 overflow-auto border border-grey-3 bg-grey-1 outline-none">
          {card ? (
            <Body
              slug={slug}
              name={name}
              card={card}
              view={view}
              onClose={() => onOpenChange(false)}
              onYol={onYol}
            />
          ) : (
            <div className="flex items-center justify-between gap-4 py-4 pr-3 pl-6">
              <Dialog.Title className="text-title font-medium">{name}</Dialog.Title>
              <p role="status" className="text-grey-5">
                {asked.isPending ? "Yükleniyor" : "Şirket kartı henüz yok."}
              </p>
              {onYol && view === "our" && <Button label="Yol" onPress={onYol} />}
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
