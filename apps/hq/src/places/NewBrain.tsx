// "Yeni Beyin": the flow window asks for a name, a kind and a sector, makes the Brain, and ends on it.

import { Dialog } from "@base-ui/react/dialog";
import { newBrain } from "@hq/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { BrainCircuit } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { brainsQuery } from "../api/queries.js";
import { Button } from "../ui/parts/Button.js";
import { Flow, type PlanNode } from "../ui/parts/Flow.js";
import { NotSaved } from "../ui/states.js";

const KINDS = [
  { value: "company", label: "Şirket" },
  { value: "sector", label: "Sektör Beyni" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

const field = "grid gap-2 border-b border-grey-2 px-pad py-3";
const input = "w-full placeholder:text-grey-5";
const TITLE = "Yeni Beyin";

/** The window, drawn only while it is open, so it opens empty each time. */
function Window({ onClose, fromAddress }: { onClose: () => void; fromAddress: boolean }) {
  const [unfit, setUnfit] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("company");
  const [sector, setSector] = useState("");
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  // True from the press on Oluştur until the answer. A ref, because two presses can land
  // before the page has drawn the first one.
  const sending = useRef(false);
  const queries = useQueryClient();
  const navigate = useNavigate();
  const create = useMutation({
    mutationFn: api.newBrain,
    // Made or not, the list may have changed. It is asked again without holding the window.
    onSettled: () => {
      sending.current = false;
      void queries.invalidateQueries({ queryKey: brainsQuery.queryKey });
    },
  });

  // The name field takes the focus when the window opens.
  useEffect(() => {
    form.current?.querySelector<HTMLInputElement>(`[name="name"]`)?.focus();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || create.isSuccess) return;
    const asked = newBrain.safeParse({ name, kind, sector: sector.trim() || undefined });
    if (!asked.success) {
      setUnfit(name.trim() ? "Adı ya da sektörü kısaltın." : "Bir ad verin.");
      return;
    }
    setUnfit(null);
    sending.current = true;
    create.mutate(asked.data);
  }

  // Enter in a field sends, as the form's own button did.
  function enter(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    form.current?.requestSubmit();
  }

  const code = create.isError ? failureCode(create.error) : null;
  // A success that cannot be read is still a success: the Brain exists.
  const made = code === "bad_reply";
  const nameLine = unfit ?? (code === "slug_taken" ? "Bu ad kullanılıyor." : null);
  const formLine =
    nameLine !== null || code === null || code === "not_signed_in"
      ? null
      : made
        ? "Beyin oluşturuldu, ama HQ'nun yanıtı okunamadı."
        : code === "bad_request"
          ? "HQ bunu kabul etmedi. Adı ve sektörü kontrol edin."
          : code === "offline"
            ? "Çevrimdışısınız."
            : "HQ yanıt vermedi.";
  const brain = create.data?.brain;
  const kindLabel = KINDS.find((k) => k.value === kind)?.label ?? "";

  const close = () => {
    // No way out while the create is on its way: it cannot be taken back.
    if (!sending.current) onClose();
  };
  const done = brain !== undefined || made;
  const plan: PlanNode[] = [
    {
      name: "Beyin",
      line: sector.trim() ? `${kindLabel} · ${sector.trim()}` : kindLabel,
      past: done,
    },
    { name: brain?.name ?? (name.trim() || TITLE), line: "boş açılır", end: true },
  ];
  const steps = [
    { name: "Beyin", chose: done ? (brain?.name ?? name.trim()) : undefined },
    { name: "Sonuç" },
  ];
  const label = <Dialog.Title aria-label={TITLE} className="sr-only" />;
  const common = { open: true, title: TITLE, glyph: BrainCircuit, steps, plan, onClose: close };

  if (brain)
    return (
      <Flow
        {...common}
        at={1}
        state="result"
        question={`${brain.name} Beyni hazır`}
        sub="Boş açıldı. Henüz bilgi yok."
        sum={[]}
        actions={
          <Button
            kind="main"
            label="Beyni aç"
            // Opened by the address: Back does not open the window again.
            onPress={() =>
              void navigate({
                to: "/brains/$slug",
                params: { slug: brain.slug },
                replace: fromAddress,
              })
            }
          />
        }
      >
        {label}
      </Flow>
    );

  return (
    <Flow
      {...common}
      at={0}
      initialFocus={nameBox}
      state="step"
      question="Beyne bir ad verin"
      sum={[]}
      actions={
        made ? (
          <Button kind="main" label="Beyinler" onPress={close} />
        ) : (
          <Button
            kind="main"
            label={create.isPending ? "Oluşturuluyor" : "Oluştur"}
            loading={create.isPending}
            onPress={() => form.current?.requestSubmit()}
          />
        )
      }
    >
      {label}
      <form
        ref={form}
        onSubmit={submit}
        onKeyDown={enter}
        autoComplete="off"
        noValidate
        className="w-full border-t border-grey-2"
      >
        <div className={field}>
          <label htmlFor={`${id}name`} className="lbl text-grey-6">
            Ad
          </label>
          <input
            ref={nameBox}
            id={`${id}name`}
            name="name"
            value={name}
            maxLength={120}
            spellCheck={false}
            aria-invalid={nameLine !== null}
            aria-describedby={nameLine === null ? undefined : `${id}line`}
            className={`${input} text-head leading-[1.3] font-medium`}
            onChange={(e) => {
              setName(e.target.value);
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
          <legend className="sr-only">Tür</legend>
          {KINDS.map((k, i) => (
            <label
              key={k.value}
              className={`lbl flex h-9 cursor-pointer items-center border-y-2 border-transparent px-pad text-grey-5 -outline-offset-2 outline-paper has-checked:border-b-paper has-checked:bg-grey-3 has-checked:text-paper has-focus-visible:outline-2 ${i > 0 ? "border-l border-l-grey-2" : ""}`}
            >
              <input
                type="radio"
                name="kind"
                value={k.value}
                checked={kind === k.value}
                onChange={() => setKind(k.value)}
                className="sr-only"
              />
              {k.label}
            </label>
          ))}
        </fieldset>
        <div className={field}>
          <label htmlFor={`${id}sector`} className="lbl text-grey-6">
            Sektör
          </label>
          <input
            id={`${id}sector`}
            name="sector"
            value={sector}
            maxLength={80}
            spellCheck={false}
            placeholder="İsteğe bağlı"
            className={input}
            onChange={(e) => setSector(e.target.value)}
          />
        </div>
        <div className="grid gap-3 p-pad">
          {formLine !== null && <p role="alert">{formLine}</p>}
          {/* A Brain that could not be made stays marked until it is. */}
          {code !== null && code !== "not_signed_in" && !made && <NotSaved />}
        </div>
      </form>
    </Flow>
  );
}

/**
 * `startOpen` is the address asking for the window ("/brains?yeni=1"). It opens the window each time it
 * turns on, not only at the first draw, and closing the window takes it out of the address, so the next
 * press of "Yeni Beyin" is a change again.
 */
export function NewBrain({ startOpen = false }: { startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const navigate = useNavigate();
  useEffect(() => {
    if (startOpen) setOpen(true);
  }, [startOpen]);
  function close() {
    setOpen(false);
    if (startOpen) void navigate({ to: "/brains", search: {}, replace: true });
  }
  return (
    <>
      <Button kind="main" label={TITLE} onPress={() => setOpen(true)} />
      {open && <Window onClose={close} fromAddress={startOpen} />}
    </>
  );
}
