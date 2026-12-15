// The field: the filled box, the Brain it asks, and the send square (preview ask-look-2, "the field").
// Enter sends, Shift+Enter is a new line. No key hints, no depth and no file drop: the API has none.
//
// The Brain: the Brains this person may ask come from GET brains (archived ones are left out).
// With two or more, the Frame mark, the name and ⌄ open a menu, and the pick goes to the store:
// the next question goes to that Brain's slug. With one, its name stands as plain text, no menu.

import { Menu } from "@base-ui/react/menu";
import { isClosedLife } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import type { FormEvent, KeyboardEvent } from "react";
import { brainQuery, brainsQuery, meQuery } from "../api/queries.js";
import { Icon } from "../shell/icons.js";
import { Mark } from "../ui/bits.js";
import { nextMonthAt } from "./format.js";
import { useAsk } from "./store.js";

/** The one centred column: the turns and the field share it, so their edges are the same. */
export const COLUMN = "mx-auto w-full max-w-[760px] px-4";
/** The chat page's column: 720 px of text between 16 px sides. */
export const PAGE_COLUMN = "mx-auto w-full max-w-[752px] px-4";

/** What stands under the chat page's field. */
export const FIELD_NOTE = "Yanıtlar bu Beynin kayıtlarından gelir.";

const KIND: Record<string, string> = {
  ours: "Kendi şirketimiz",
  customer: "Müşteri",
  prospect: "Aday",
  target: "Hedef",
  sector: "Sektör",
};

/** The Brains the field can ask: every Brain listed that is not archived. */
export function useAskable() {
  const brains = useQuery(brainsQuery).data?.brains ?? [];
  return brains.filter((b) => !isClosedLife(b.life));
}

/**
 * The name of the Brain asked: from the list, else GET me's own Brain. A customer's face gives neither (C2.4): their
 * one Brain's name comes from GET brains/:slug, which their frame reads anyway.
 */
export function useBrainName(): string {
  const ask = useAsk();
  const own = useQuery({ ...meQuery, enabled: !ask.theirs }).data?.own_brain;
  const listed = useQuery({ ...brainsQuery, enabled: !ask.theirs }).data?.brains.find(
    (b) => b.slug === ask.brain,
  );
  const theirs = useQuery({ ...brainQuery(ask.brain ?? ""), enabled: ask.theirs }).data?.brain;
  if (ask.theirs) return theirs?.name ?? "Beyin";
  return listed?.name ?? (own?.slug === ask.brain ? own?.name : undefined) ?? "Beyin";
}

/** The Brain the field asks, as a menu when there are two or more. `onPicked` hears a person's pick. */
export function BrainPick({
  onPicked,
  shown,
  current,
}: {
  onPicked?: (slug: string) => void;
  /** The name to stand in the menu's button, when the caller knows the Brain asked better than the store. */
  shown?: string;
  /** The slug of that Brain, ticked in the menu. */
  current?: string;
} = {}) {
  const ask = useAsk();
  const stored = useBrainName();
  const name = shown ?? stored;
  const brains = useAskable();
  const label = (
    <>
      <Mark className="size-[13px]" />
      <span className="max-w-[18ch] truncate max-desk:max-w-[10ch]">{name}</span>
    </>
  );
  if (brains.length < 2) {
    return (
      <span data-brain="" className="flex items-center gap-1.5 px-2 py-1.5 text-name text-grey-6">
        {label}
      </span>
    );
  }
  return (
    <Menu.Root>
      <Menu.Trigger
        data-brain=""
        aria-label={`Beyin: ${name}`}
        disabled={ask.busy}
        className="flex cursor-pointer items-center gap-1.5 px-2 py-1.5 text-name text-grey-6 hover:bg-grey-2 hover:text-paper data-[popup-open]:bg-grey-2 data-[popup-open]:text-paper"
      >
        {label}
        <Icon name="down" size={12} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="start" sideOffset={6} className="z-30">
          <Menu.Popup className="max-h-[50vh] min-w-[300px] overflow-auto border border-grey-3 bg-grey-2 py-1.5 outline-none max-desk:max-w-[calc(100vw-24px)] max-desk:min-w-0">
            <Menu.Group>
              <Menu.GroupLabel className="px-3.5 pt-2 pb-1 text-num font-medium text-grey-5">
                Beyin
              </Menu.GroupLabel>
              <Menu.RadioGroup
                value={current ?? ask.brain}
                onValueChange={(slug) => {
                  ask.chooseBrain(slug);
                  onPicked?.(slug);
                }}
              >
                {brains.map((b) => (
                  <Menu.RadioItem
                    key={b.slug}
                    value={b.slug}
                    closeOnClick
                    className="grid w-full cursor-pointer grid-cols-[1fr_auto_18px] items-baseline gap-x-3 gap-y-1 px-3.5 py-2.5 text-left outline-none data-[highlighted]:bg-grey-3"
                  >
                    <b className="truncate text-name font-medium text-paper">{b.name}</b>
                    <em className="col-start-2 tabular-nums row-start-1 text-num not-italic text-grey-6">
                      {b.claims.toLocaleString("tr-TR")} bilgi
                    </em>
                    <Menu.RadioItemIndicator className="col-start-3 row-span-2 row-start-1 self-center text-paper">
                      <Icon name="check" size={14} />
                    </Menu.RadioItemIndicator>
                    <small className="col-start-1 text-name text-grey-6">
                      {b.sector ?? KIND[b.state] ?? ""}
                    </small>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Group>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function Field({ size }: { size: "panel" | "page" }) {
  const ask = useAsk();
  const can = ask.draft.trim() !== "" && !ask.busy && ask.asking === "ok" && !ask.loading;
  const paused =
    ask.asking === "model_down"
      ? "Soru sorma şimdilik bekliyor. Yazdığınız burada duruyor."
      : ask.asking === "budget_reached" && ask.theirs
        ? // C2.4: a customer is never told about money: this month's questions are used up, and when they open.
          `Bu ayın soru hakkı doldu. ${nextMonthAt(ask.today)} yeniden açılır. Yazdığınız burada duruyor.`
        : ask.asking === "budget_reached"
          ? "Bu ayın bütçesi doldu. Soru sorma duruyor, yazdığınız burada duruyor. Bir yönetici açabilir."
          : null;

  // A customer asks their Brain by its name, as the HQ speaks (C2.4): "Örnek İnşaat Beynine sorun".
  const name = useBrainName();
  // On the chat page of a Brain (/brains/<slug>/sor) the Brain is the page's: named in the field, no picker.
  const { slug } = useParams({ strict: false }) as { slug?: string };
  const inBrain = size === "page" && !ask.theirs && slug !== undefined;
  const placeholder = ask.theirs || inBrain ? `${name} Beynine sorun` : "Beyin'e sor";

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (can) ask.send(ask.draft);
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    // Enter sends. While an answer runs it does nothing, and the text stays.
    event.preventDefault();
    submit();
  }
  return (
    // One row, exactly the conversation's column: the turns use the same COLUMN.
    <div className="w-full flex-none">
      <div className={`${size === "page" ? PAGE_COLUMN : COLUMN} pt-1.5 pb-4`}>
        {paused !== null && (
          <p role="status" className="num mb-2 leading-normal text-grey-6">
            {paused}
          </p>
        )}
        <form
          onSubmit={submit}
          data-field=""
          className={`flex items-end gap-1 border border-grey-3 pr-[5px] pl-1.5 transition-colors focus-within:border-grey-5 ${size === "panel" ? "bg-night py-[5px]" : "min-h-12 bg-grey-1 py-[6px]"}`}
        >
          {/* A customer asks their one Brain: no picker (C2.4). */}
          {!ask.theirs && !inBrain && (
            <div className="flex h-[34px] flex-none items-center">
              <BrainPick />
            </div>
          )}
          <label className="sr-only" htmlFor="ask-field">
            {placeholder}
          </label>
          <textarea
            id="ask-field"
            data-ask-field=""
            rows={1}
            value={ask.draft}
            onChange={(event) => ask.setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            className="block max-h-[160px] min-h-[34px] min-w-0 flex-1 resize-none [field-sizing:content] border-0 bg-transparent px-2 py-[5px] text-head leading-[1.5] text-paper outline-none placeholder:text-grey-5"
          />
          <button
            type="submit"
            aria-label="Gönder"
            aria-disabled={!can}
            className={`grid size-[34px] flex-none place-items-center transition-colors ${can ? "cursor-pointer bg-paper text-night" : "bg-grey-2 text-grey-5"}`}
          >
            <Icon name="up" />
          </button>
        </form>
        {size === "page" && <p className="mt-2 text-num text-grey-5">{FIELD_NOTE}</p>}
      </div>
    </div>
  );
}
