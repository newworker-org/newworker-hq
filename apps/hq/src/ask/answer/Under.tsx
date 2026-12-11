// Under the answer (preview "Cevap"): a dot per document and "N kaynak, M belge", which opens the
// list of all sources; then the actions. The API has no depth and no Düzelt write call, so only
// what works today is drawn: Kopyala, and "…" with İşaretle, Sakla and Ayrıntılar (SW5, M14).

import { Menu } from "@base-ui/react/menu";
import { useState } from "react";
import { Icon } from "../../shell/icons.js";
import { usePanel } from "../../shell/panel.js";
import { Tip } from "../../ui/bits.js";
import { FLAG_WORDS, KIND_WORDS, theirSourceCount } from "../format.js";
import { useAsk } from "../store.js";
import type { Answer, FlagReason, Turn } from "../types.js";
import { Dot } from "./Answer.js";
import { documents, inkOf, inkOfDocument } from "./colours.js";

/** "N kaynak, M belge" and the list it opens. */
export function Sources({ answer, open }: { answer: Answer; open: (n: number) => void }) {
  const ask = useAsk();
  const [shown, setShown] = useState(false);
  const docs = documents(answer);
  if (answer.sources.length === 0) return null;
  const inAnswer = new Set(answer.known.flatMap((k) => k.sources));
  return (
    <>
      <button
        type="button"
        aria-expanded={shown}
        onClick={(event) => {
          event.stopPropagation();
          setShown(!shown);
        }}
        className="flex min-h-7 cursor-pointer items-center gap-3 py-1 text-name text-grey-6 hover:text-paper max-[640px]:min-h-11"
      >
        <span className="flex gap-1">
          {docs.map((d) => (
            <Dot key={d} fill={inkOfDocument(answer, d).fill} />
          ))}
        </span>
        <span className="tabular-nums">
          {/* A customer reads one count (C2.4): "2 dosya", or "2 kaynak" when one is not a file. */}
          {ask.theirs
            ? theirSourceCount(answer)
            : `${answer.sources.length} kaynak, ${docs.length} belge`}
        </span>
        <Icon
          name="chevron"
          size={12}
          className={`transition-transform duration-(--nw-fast) ${shown ? "-rotate-90" : "rotate-90"}`}
        />
      </button>
      {shown && (
        <div className="order-last mt-1 w-full bg-grey-1 py-1.5">
          {answer.sources.map((s) => (
            <button
              key={s.n}
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                open(s.n);
              }}
              className="grid w-full cursor-pointer grid-cols-[14px_1fr_auto] items-baseline gap-3 px-4 py-2 text-left text-name hover:bg-grey-2"
            >
              <Dot fill={inkOf(answer, s.n).fill} className="self-center" />
              <span className="min-w-0">
                <b className="font-medium">{s.title}</b>
                <span className="text-grey-6"> · {KIND_WORDS[s.kind]}</span>
                {s.quote !== null && (
                  <small className="block truncate text-num text-grey-5">{s.quote}</small>
                )}
              </span>
              <small className="text-num text-grey-5">
                {inAnswer.has(s.n) ? "cevapta" : "okundu"}
              </small>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

const act =
  "group relative flex min-h-7 cursor-pointer items-center gap-[7px] px-2.5 py-1.5 text-name text-grey-6 hover:bg-grey-2 hover:text-paper max-[640px]:min-h-11 max-[640px]:min-w-11 max-[640px]:justify-center";

/** Kopyala and "…" (İşaretle, Sakla, Ayrıntılar). The "…" menu is the flag menu `w` opens. */
export function Actions({
  turn,
  moreOpen,
  setMoreOpen,
}: {
  turn: Turn;
  moreOpen: boolean;
  setMoreOpen: (open: boolean) => void;
}) {
  const ask = useAsk();
  const panel = usePanel();
  const { answer } = turn;
  const kept = answer.kept !== null;
  const copied = ask.local[answer.id]?.last === "copy";
  const flagged = answer.flags.length > 0;
  // A question back has nothing to reuse, so it cannot be kept (C2, section 3).
  const canKeep = answer.ask_back === null && turn.refusal !== "no_access";
  return (
    <div className="ml-auto flex gap-0.5 max-[640px]:ml-0 max-[640px]:w-full">
      <button
        type="button"
        aria-label="Kopyala"
        onClick={(event) => {
          event.stopPropagation();
          ask.copy(answer.id);
        }}
        className={`${act} ${copied ? "text-paper" : ""}`}
      >
        <Icon name={copied ? "check" : "copy"} size={14} />
        <span>{copied ? "Kopyalandı" : "Kopyala"}</span>
        <Tip name="Kopyala" keys="c" align="left" above />
      </button>
      {ask.theirs && (
        // A customer has one thing behind "…" (C2.4): it stands beside Kopyala instead.
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            panel.open("details", { about: answer.id });
          }}
          className={act}
        >
          <Icon name="info" size={14} />
          <span>Ayrıntılar</span>
        </button>
      )}
      {!ask.theirs && (
        <Menu.Root
          open={moreOpen}
          onOpenChange={(next) => {
            setMoreOpen(next);
          }}
        >
          <Menu.Trigger aria-label="Daha fazla" className={act}>
            <span aria-hidden="true">…</span>
            <Tip name="Daha fazla" align="left" above />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner side="bottom" align="end" sideOffset={4} className="z-30">
              <Menu.Popup className="min-w-[200px] border border-grey-3 bg-grey-2 py-1.5 outline-none">
                {flagged ? (
                  // A flag that stands is taken back from the same place.
                  <Menu.Item
                    onClick={() => ask.undo(answer.id, "flag")}
                    className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-name -outline-offset-2 data-[highlighted]:bg-grey-3"
                  >
                    <Icon name="flag" size={14} filled />
                    İşareti kaldır
                  </Menu.Item>
                ) : (
                  <>
                    <p className="px-3.5 pt-1.5 pb-1 text-num font-medium text-grey-5">İşaretle</p>
                    {(Object.keys(FLAG_WORDS) as FlagReason[]).map((reason) => (
                      <Menu.Item
                        key={reason}
                        onClick={() => ask.flag(answer.id, reason)}
                        className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-name -outline-offset-2 data-[highlighted]:bg-grey-3"
                      >
                        <Icon name="flag" size={14} />
                        {FLAG_WORDS[reason]}
                      </Menu.Item>
                    ))}
                  </>
                )}
                <div className="my-1.5 border-t border-grey-3" />
                {canKeep && (
                  // Sakla is not one of the three actions under an answer (design/README.md, section 5):
                  // it lives here, with its key `k` (SW5, M14).
                  <Menu.Item
                    onClick={() => ask.keep(answer.id)}
                    className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-name -outline-offset-2 data-[highlighted]:bg-grey-3"
                  >
                    <Icon name="keep" size={14} filled={kept} />
                    {kept ? "Saklamayı bırak" : "Sakla"}
                  </Menu.Item>
                )}
                <Menu.Item
                  onClick={() => panel.open("details", { about: answer.id })}
                  className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-name -outline-offset-2 data-[highlighted]:bg-grey-3"
                >
                  <Icon name="info" size={14} />
                  Ayrıntılar
                </Menu.Item>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      )}
    </div>
  );
}

/** The paper on a phone (≤ 640 px): a bottom sheet with the source's title and quote. Esc closes. */
export function Sheet({ answer, n, close }: { answer: Answer; n: number; close: () => void }) {
  const source = answer.sources.find((s) => s.n === n);
  if (source === undefined) return null;
  const ink = inkOf(answer, n);
  return (
    <div
      role="dialog"
      aria-label={source.title}
      className="fixed right-0 bottom-0 left-0 z-40 max-h-[70%] overflow-auto border-t border-grey-3 bg-grey-1 px-5 pt-4 pb-6"
    >
      <header className="mb-3 flex items-center gap-2.5">
        <Dot fill={ink.fill} className="size-2" />
        <b className="font-medium">{source.title}</b>
        <span className="text-name text-grey-5">{KIND_WORDS[source.kind]}</span>
        <span className="flex-1" />
        <button
          type="button"
          aria-label="Kapat"
          onClick={close}
          className="grid size-11 cursor-pointer place-items-center text-grey-6 hover:bg-grey-2"
        >
          <Icon name="close" />
        </button>
      </header>
      {source.quote !== null && (
        <p className={`border-l-2 pl-3.5 text-head leading-[1.6] ${ink.border}`}>{source.quote}</p>
      )}
    </div>
  );
}
