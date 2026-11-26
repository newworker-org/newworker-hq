// "New Brain": a small dialog that asks for a name, a kind and a sector, then makes the Brain.

import { Dialog } from "@base-ui/react/dialog";
import { newBrain } from "@hq/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useId, useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { brainsQuery } from "../api/queries.js";
import { button } from "../ui/bits.js";

const KINDS = [
  { value: "company", label: "COMPANY" },
  { value: "sector", label: "SECTOR BRAIN" },
] as const;

const field = "grid gap-2 border-b border-line px-pad py-3";
const input = "w-full placeholder:text-faint";

export function NewBrain() {
  const [open, setOpen] = useState(false);
  const [unnamed, setUnnamed] = useState(false);
  const id = useId();
  const nameBox = useRef<HTMLInputElement>(null);
  const queries = useQueryClient();
  const navigate = useNavigate();
  const create = useMutation({
    mutationFn: api.newBrain,
    onSuccess: async ({ brain }) => {
      await queries.invalidateQueries({ queryKey: brainsQuery.queryKey });
      setOpen(false);
      await navigate({ to: "/brains/$slug", params: { slug: brain.slug } });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const asked = newBrain.safeParse({
      name: form.get("name"),
      kind: form.get("kind"),
      sector: String(form.get("sector") ?? "").trim() || undefined,
    });
    setUnnamed(!asked.success);
    if (asked.success) create.mutate(asked.data);
  }

  const code = create.isError ? failureCode(create.error) : null;
  const nameLine = unnamed
    ? "Give it a name."
    : code === "slug_taken"
      ? "That name is taken."
      : code === "bad_request"
        ? "The HQ did not take that name."
        : null;
  const formLine = code !== null && nameLine === null ? "The HQ did not answer." : null;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setUnnamed(false);
        create.reset();
      }}
    >
      <Dialog.Trigger className={button(true)}>NEW BRAIN</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-10 bg-scrim" />
        <Dialog.Popup
          className="fixed top-1/2 left-1/2 z-10 w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 border border-line bg-ground outline-none"
          initialFocus={nameBox}
        >
          <form onSubmit={submit} autoComplete="off" noValidate>
            <div className="flex h-row items-center justify-between border-b border-line pl-pad">
              <Dialog.Title className="lbl text-quiet">NEW BRAIN</Dialog.Title>
              <Dialog.Close
                aria-label="Close"
                className="grid h-[29px] w-row cursor-pointer place-items-center border-l border-line text-quiet -outline-offset-1 hover:bg-hover"
              >
                <svg viewBox="0 0 10 10" aria-hidden="true" className="size-2.5">
                  <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" fill="none" />
                </svg>
              </Dialog.Close>
            </div>
            <div className={field}>
              <label htmlFor={`${id}name`} className="lbl text-quiet">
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
                className={`${input} text-head leading-[1.3] font-semibold`}
              />
              {nameLine !== null && (
                <p id={`${id}line`} role="alert">
                  {nameLine}
                </p>
              )}
            </div>
            <fieldset className="grid grid-cols-2 border-b border-line">
              <legend className="sr-only">Kind</legend>
              {KINDS.map((kind, i) => (
                <label
                  key={kind.value}
                  className={`lbl flex h-9 cursor-pointer items-center border-y-2 border-transparent px-pad text-faint -outline-offset-1 has-checked:border-b-text has-checked:bg-press has-checked:text-text has-focus-visible:outline has-focus-visible:outline-violet ${i > 0 ? "border-l border-l-line" : ""}`}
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
              <label htmlFor={`${id}sector`} className="lbl text-quiet">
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
              <button
                type="submit"
                disabled={create.isPending}
                className="flex h-9 w-full cursor-pointer items-center bg-text px-pad font-bold text-ground"
              >
                Create
              </button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
