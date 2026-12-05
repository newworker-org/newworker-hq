// "New Brain": a small dialog that asks for a name, a kind and a sector, then makes the Brain.

import { Dialog } from "@base-ui/react/dialog";
import { newBrain } from "@hq/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { brainsQuery } from "../api/queries.js";
import { button } from "../ui/bits.js";
import { NotSaved } from "../ui/states.js";

const KINDS = [
  { value: "company", label: "COMPANY" },
  { value: "sector", label: "SECTOR BRAIN" },
] as const;

const field = "grid gap-2 border-b border-grey-2 px-pad py-3";
const input = "w-full placeholder:text-grey-5";

/**
 * `startOpen` is the address asking for the dialog ("/brains?yeni=1"). It opens the dialog each time it
 * turns on, not only at the first draw, and closing the dialog takes it out of the address, so the next
 * press of "Yeni Beyin" is a change again.
 */
export function NewBrain({ startOpen = false }: { startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  useEffect(() => {
    if (startOpen) setOpen(true);
  }, [startOpen]);
  const [unfit, setUnfit] = useState<string | null>(null);
  const id = useId();
  const nameBox = useRef<HTMLInputElement>(null);
  // True from the press on Create until the answer. A ref, because two presses can land
  // before the page has drawn the first one.
  const sending = useRef(false);
  const queries = useQueryClient();
  const navigate = useNavigate();
  const create = useMutation({
    mutationFn: api.newBrain,
    // Made or not, the list may have changed. It is asked again without holding the dialog.
    onSettled: () => {
      sending.current = false;
      void queries.invalidateQueries({ queryKey: brainsQuery.queryKey });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "");
    const asked = newBrain.safeParse({
      name,
      kind: form.get("kind"),
      sector: String(form.get("sector") ?? "").trim() || undefined,
    });
    if (!asked.success) {
      setUnfit(name.trim() ? "Make the name or the sector shorter." : "Give it a name.");
      return;
    }
    setUnfit(null);
    sending.current = true;
    // This runs only while the dialog is on screen. A person who has walked away is not pulled back.
    create.mutate(asked.data, {
      onSuccess: ({ brain }) => {
        setOpen(false);
        void navigate({ to: "/brains/$slug", params: { slug: brain.slug } });
      },
    });
  }

  const code = create.isError ? failureCode(create.error) : null;
  // A success that cannot be read is still a success: the Brain exists.
  const made = code === "bad_reply";
  const nameLine = unfit ?? (code === "slug_taken" ? "That name is taken." : null);
  const formLine =
    nameLine !== null || code === null || code === "not_signed_in"
      ? null
      : made
        ? "It was made, but the HQ's answer could not be read."
        : code === "bad_request"
          ? "The HQ did not take that. Check the name and the sector."
          : code === "offline"
            ? "You are offline."
            : "The HQ did not answer.";

  function close() {
    setOpen(false);
    setUnfit(null);
    create.reset();
    if (startOpen) void navigate({ to: "/brains", search: {}, replace: true });
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        // No way out while the create is on its way: it cannot be taken back.
        if (next) setOpen(true);
        else if (!sending.current) close();
      }}
    >
      <Dialog.Trigger className={button(true)}>NEW BRAIN</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-10 bg-night/60" />
        <Dialog.Popup
          className="fixed top-1/2 left-1/2 z-10 max-h-[calc(100dvh-16px)] w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto border border-grey-2 bg-night outline-none"
          initialFocus={nameBox}
        >
          <form onSubmit={submit} autoComplete="off" noValidate>
            <div className="flex h-row items-center justify-between border-b border-grey-2 pl-pad">
              <Dialog.Title className="lbl text-grey-6">NEW BRAIN</Dialog.Title>
              <Dialog.Close
                aria-label="Close"
                className="grid h-[29px] w-row cursor-pointer place-items-center border-l border-grey-2 text-grey-6 -outline-offset-2 hover:bg-grey-2"
              >
                <svg viewBox="0 0 10 10" aria-hidden="true" className="size-2.5">
                  <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" fill="none" />
                </svg>
              </Dialog.Close>
            </div>
            <div className={field}>
              <label htmlFor={`${id}name`} className="lbl text-grey-6">
                NAME
              </label>
              <input
                ref={nameBox}
                id={`${id}name`}
                name="name"
                maxLength={120}
                spellCheck={false}
                aria-invalid={nameLine !== null}
                aria-describedby={nameLine === null ? undefined : `${id}line`}
                className={`${input} text-head leading-[1.3] font-medium`}
                onChange={() => {
                  // The line was about the old name.
                  setUnfit(null);
                  if (code === "slug_taken") create.reset();
                }}
              />
              {nameLine !== null && (
                <p id={`${id}line`} role="alert">
                  {nameLine}
                </p>
              )}
            </div>
            <fieldset className="grid grid-cols-2 border-b border-grey-2">
              <legend className="sr-only">Kind</legend>
              {KINDS.map((kind, i) => (
                <label
                  key={kind.value}
                  className={`lbl flex h-9 cursor-pointer items-center border-y-2 border-transparent px-pad text-grey-5 -outline-offset-2 outline-paper has-checked:border-b-paper has-checked:bg-grey-3 has-checked:text-paper has-focus-visible:outline-2 ${i > 0 ? "border-l border-l-grey-2" : ""}`}
                >
                  <input
                    type="radio"
                    name="kind"
                    value={kind.value}
                    defaultChecked={i === 0}
                    className="sr-only"
                  />
                  {kind.label}
                </label>
              ))}
            </fieldset>
            <div className={field}>
              <label htmlFor={`${id}sector`} className="lbl text-grey-6">
                SECTOR
              </label>
              <input
                id={`${id}sector`}
                name="sector"
                maxLength={80}
                spellCheck={false}
                placeholder="Optional"
                className={input}
              />
            </div>
            <div className="grid gap-3 p-pad">
              {formLine !== null && <p role="alert">{formLine}</p>}
              {/* A Brain that could not be made stays marked until it is. */}
              {code !== null && code !== "not_signed_in" && !made && <NotSaved />}
              {made ? (
                <Link to="/brains" className={`${button()} justify-self-start`} onClick={close}>
                  BRAINS
                </Link>
              ) : (
                // Not "disabled": that would drop the focus out of the dialog.
                <button
                  type="submit"
                  aria-disabled={create.isPending}
                  className="flex h-9 w-full cursor-pointer items-center bg-paper px-pad font-medium text-night"
                >
                  {create.isPending ? "Creating" : "Create"}
                </button>
              )}
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
