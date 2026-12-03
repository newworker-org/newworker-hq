// The field: the filled box, the Brain it asks, and the send square (preview ask-look-2, "the field").
// Enter sends, Shift+Enter is a new line. No key hints, no depth and no file drop: the API has none.
//
// The Brain: Ask asks the person's own Brain (GET me, own_brain), and nothing else today. The picker
// names it and lists it, checked. There is no other Brain to switch to, so it offers none (call).

import { Popover } from "@base-ui/react/popover";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, type KeyboardEvent, useRef, useState } from "react";
import { meQuery } from "../api/queries.js";
import { Icon } from "../shell/icons.js";
import { Mark } from "../ui/bits.js";
import { useAsk } from "./store.js";

function BrainPicker() {
  const [open, setOpen] = useState(false);
  const name = useQuery(meQuery).data?.own_brain?.name ?? "Beyin";
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={`Beyin: ${name}`}
        className="flex cursor-pointer items-center gap-1.5 px-2 py-1.5 text-[13px] text-grey-6 hover:bg-grey-2 hover:text-paper aria-expanded:bg-grey-2 aria-expanded:text-paper"
      >
        <Mark className="size-[13px]" />
        <span className="max-w-[18ch] truncate">{name}</span>
        <Icon name="chevron" size={12} className="rotate-90" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="start" sideOffset={6} className="z-30">
          <Popover.Popup className="min-w-[260px] border border-grey-3 bg-grey-2 py-1.5 outline-none">
            <p className="px-3.5 pt-2 pb-1 text-[12px] font-medium text-grey-5">Beyin</p>
            <button
              type="button"
              aria-pressed="true"
              onClick={() => setOpen(false)}
              className="grid w-full cursor-pointer grid-cols-[1fr_18px] items-center gap-3 px-3.5 py-2.5 text-left hover:bg-grey-3"
            >
              <span className="grid">
                <b className="text-[14px] font-medium text-paper">{name}</b>
                <small className="text-[13px] text-grey-6">Kendi şirketimiz</small>
              </span>
              <Icon name="check" size={14} />
            </button>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function Field({ size }: { size: "panel" | "page" }) {
  const ask = useAsk();
  const field = useRef<HTMLTextAreaElement>(null);
  const can = ask.draft.trim() !== "" && !ask.busy && ask.asking === "ok" && !ask.loading;
  const paused =
    ask.asking === "model_down"
      ? "Soru sorma şimdilik bekliyor. Yazdığınız burada duruyor."
      : ask.asking === "budget_reached"
        ? "Bu ayın bütçesi doldu. Soru sorma duruyor, yazdığınız burada duruyor. Bir yönetici açabilir."
        : null;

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
    <div className="mx-auto w-full max-w-[760px] flex-none px-4 pt-1.5 pb-4">
      {paused !== null && (
        <p role="status" className="num mb-2 leading-normal text-grey-6">
          {paused}
        </p>
      )}
      <form
        onSubmit={submit}
        data-field=""
        className={`border border-grey-3 transition-colors focus-within:border-grey-5 ${size === "panel" ? "bg-night" : "bg-grey-1"}`}
      >
        <label className="sr-only" htmlFor="ask-field">
          Beyin'e sor
        </label>
        <textarea
          id="ask-field"
          ref={field}
          data-ask-field=""
          rows={1}
          value={ask.draft}
          onChange={(event) => ask.setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Beyin'e sor"
          className="block max-h-[160px] min-h-[52px] w-full resize-none [field-sizing:content] border-0 bg-transparent px-4 pt-3.5 pb-1.5 text-[16px] leading-[1.5] text-paper outline-none placeholder:text-grey-5"
        />
        <div className="flex items-center gap-1 px-2 pt-1.5 pb-2">
          <BrainPicker />
          <span className="flex-1" />
          <button
            type="submit"
            aria-label="Gönder"
            aria-disabled={!can}
            className={`grid size-[34px] flex-none place-items-center transition-colors ${can ? "cursor-pointer bg-paper text-night" : "bg-grey-2 text-grey-5"}`}
          >
            <Icon name="up" />
          </button>
        </div>
      </form>
    </div>
  );
}
