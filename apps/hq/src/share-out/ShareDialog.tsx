// "Paylaş": make a share link for the Brain's approved prospect's edition, show the address and the
// code once, and "5 gün uzat" (S4D, api.md C11). Built like places/NewBrain.tsx. Opened from the
// "Dış Beyin" chip in the Brain bar.

import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { reportsQuery } from "../api/queries.js";
import { button } from "../ui/bits.js";
import { trDay } from "../ui/dates.js";
import { extended, remember, useNewest } from "./made.js";
import { grouped, WORDS } from "./words.js";

type Edition = { id: string; edition: number; room: boolean; frozen: boolean; written_at: string };

/** The newest edition that is a room edition and frozen. `editions` comes newest first. */
export function shareable<E extends Edition>(editions: readonly E[]): E | null {
  for (const e of editions) if (e.room && e.frozen) return e;
  return null;
}

const two = (n: number) => String(n).padStart(2, "0");
/** "12 Ara 14:05", in the browser's own time. */
export function endsAt(moment: string): string {
  const at = new Date(moment);
  return `${trDay(moment)} ${two(at.getHours())}:${two(at.getMinutes())}`;
}

const row = "grid gap-2 border-b border-grey-2 px-pad py-3";
const main =
  "flex h-9 w-full cursor-pointer items-center bg-paper px-pad font-medium text-night aria-disabled:cursor-default aria-disabled:bg-grey-5";

type Busy = { current: boolean };

function Body({ slug, making, extending }: { slug: string; making: Busy; extending: Busy }) {
  // Read once while the dialog is open; the query keeps it for the screen.
  const reports = useQuery(reportsQuery(slug, "brain", ""));
  const edition = reports.data ? shareable(reports.data.editions) : null;
  const newest = useNewest(slug);
  // The code lives only here, in this open dialog. Closing the dialog unmounts it: gone for good.
  const [code, setCode] = useState<{ id: string; code: string } | null>(null);
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  // True from a press until the answer. Refs, because two presses can land before a draw. Both belong
  // to the dialog, not to this body: the dialog stays open until either call has answered (a make's
  // code would be lost; a second extend would add five more days), and a new body never forgets one.

  const make = useMutation({
    mutationFn: (reportId: string) => api.makeLink(slug, { report_id: reportId }),
    // A link must never be made twice by the screen on its own.
    retry: 0,
    onSuccess: (reply) => {
      remember(slug, {
        id: reply.link.id,
        path: reply.path,
        expires_at: reply.link.expires_at,
        made_at: Date.now(),
      });
      setCode({ id: reply.link.id, code: reply.code });
    },
    onSettled: () => {
      making.current = false;
    },
  });
  const extend = useMutation({
    mutationFn: (id: string) => api.extendLink(id),
    retry: 0,
    onSuccess: (reply, id) => extended(slug, id, reply.expires_at),
    onSettled: () => {
      extending.current = false;
    },
  });

  function pressMake(reportId: string) {
    if (making.current) return;
    making.current = true;
    extend.reset();
    make.mutate(reportId);
  }
  function pressExtend(id: string) {
    if (extending.current) return;
    extending.current = true;
    extend.mutate(id);
  }
  function copy(what: "link" | "code", text: string) {
    void navigator.clipboard?.writeText(text).then(
      () => setCopied(what),
      () => {},
    );
  }

  const makeLine = make.isError ? (WORDS.made[failureCode(make.error)] ?? WORDS.noAnswer) : null;
  const extendLine = extend.isError
    ? (WORDS.extendFailed[failureCode(extend.error)] ?? WORDS.noAnswer)
    : null;

  let link: ReactNode = null;
  if (newest) {
    const address = `${location.origin}${newest.path}`;
    const shownCode = code?.id === newest.id ? code.code : null;
    link = (
      <div data-made="" className="border-b border-grey-2">
        <div className={row}>
          <span className="lbl text-grey-6">{WORDS.address}</span>
          <p className="break-all select-all">{address}</p>
          <div className="flex gap-2">
            <button type="button" className={button()} onClick={() => copy("link", address)}>
              {copied === "link" ? WORDS.copied : WORDS.copyLink}
            </button>
            <a href={address} target="_blank" rel="noopener noreferrer" className={button()}>
              {WORDS.openLink}
            </a>
          </div>
        </div>
        {shownCode !== null && (
          <div className={row}>
            <span className="lbl text-grey-6">{WORDS.code}</span>
            <p data-code="" className="font-mono text-title leading-none">
              {grouped(shownCode)}
            </p>
            <button
              type="button"
              className={`${button()} justify-self-start`}
              onClick={() => copy("code", shownCode)}
            >
              {copied === "code" ? WORDS.copied : WORDS.copyCode}
            </button>
            <p className="text-grey-6">{WORDS.once}</p>
          </div>
        )}
        <div className={`${row} grid-cols-[1fr_auto] items-center`}>
          <p data-ends="">{WORDS.ends(endsAt(newest.expires_at))}</p>
          <button
            type="button"
            aria-disabled={extend.isPending}
            className={`${button()} aria-disabled:cursor-default aria-disabled:text-grey-5`}
            onClick={() => pressExtend(newest.id)}
          >
            {extend.isPending ? WORDS.extending : WORDS.extend}
          </button>
          {extendLine !== null && (
            <p role="alert" className="col-span-2">
              {extendLine}
            </p>
          )}
        </div>
      </div>
    );
  }

  if (reports.isPending) return <p className="p-pad text-grey-6">{WORDS.reading}</p>;
  if (reports.isError) return <p className="p-pad">{WORDS.noAnswer}</p>;
  return (
    <>
      {link}
      {edition === null ? (
        newest === null && <p className="p-pad">{WORDS.none}</p>
      ) : newest !== null ? (
        // A link of this visit is on screen. While its code shows nothing else is offered; once the
        // code is gone (the dialog was closed), a quiet way to make a new link with a new code.
        code?.id !== newest.id && (
          <div className="grid gap-3 p-pad">
            {makeLine !== null && <p role="alert">{makeLine}</p>}
            <button
              type="button"
              aria-disabled={make.isPending}
              className={`${button()} justify-self-start aria-disabled:cursor-default aria-disabled:text-grey-5`}
              onClick={() => pressMake(edition.id)}
            >
              {make.isPending ? WORDS.making : WORDS.makeNew}
            </button>
          </div>
        )
      ) : (
        <div className="grid gap-3 p-pad">
          <p className="font-medium">{WORDS.edition(edition.edition, trDay(edition.written_at))}</p>
          <p className="text-grey-6">{WORDS.what}</p>
          {makeLine !== null && <p role="alert">{makeLine}</p>}
          {/* Not "disabled": that would drop the focus out of the dialog. The ref stops a second press. */}
          <button
            type="button"
            aria-disabled={make.isPending}
            className={main}
            onClick={() => pressMake(edition.id)}
          >
            {make.isPending ? WORDS.making : WORDS.make}
          </button>
        </div>
      )}
    </>
  );
}

/** The dialog and its opener. `trigger` is what the bar shows: "Dış Beyin" and the time left. */
export function ShareDialog({
  slug,
  name,
  trigger,
  triggerClass,
}: {
  slug: string;
  name: string;
  trigger: ReactNode;
  triggerClass: string;
}) {
  const [open, setOpen] = useState(false);
  const making = useRef(false);
  const extending = useRef(false);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        // No way out while a link is being made (its code comes back only once) or extended (a
        // second press after a reopen would add five more days).
        if (next || !(making.current || extending.current)) setOpen(next);
      }}
    >
      <Dialog.Trigger className={triggerClass}>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-10 bg-night/60" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-10 max-h-[calc(100dvh-16px)] w-[min(480px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto border border-grey-2 bg-night outline-none">
          <div className="flex h-row items-center justify-between border-b border-grey-2 pl-pad">
            <Dialog.Title className="lbl text-grey-6">{WORDS.head(name)}</Dialog.Title>
            <Dialog.Close
              aria-label={WORDS.close}
              className="grid h-[29px] w-row cursor-pointer place-items-center border-l border-grey-2 text-grey-6 -outline-offset-2 hover:bg-grey-2"
            >
              <svg viewBox="0 0 10 10" aria-hidden="true" className="size-2.5">
                <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" fill="none" />
              </svg>
            </Dialog.Close>
          </div>
          {open && <Body slug={slug} making={making} extending={extending} />}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
