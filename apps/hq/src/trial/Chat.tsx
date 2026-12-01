// K1 trial. One conversation on assistant-ui's headless parts, fed by our own state (external store).
// The kit draws only unstyled elements. Every class below is ours and uses the --nw-* tokens.

import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  MessagePrimitive,
  type ThreadMessageLike,
  ThreadPrimitive,
  useAuiState,
  useExternalStoreRuntime,
} from "@assistant-ui/react";
import { useEffect, useState } from "react";
import { type Answer, ask, starters } from "./fakeApi.js";

// Our own message. The server's answer_id is the id. The kit never sees this shape.
export type Msg = {
  id: string;
  role: "user" | "assistant";
  text?: string;
  steps?: string[];
  answer?: Answer;
};

const plain = (m: Msg) => m.text ?? m.answer?.known.map((k) => k.text).join(" ") ?? "";

const convert = (m: Msg): ThreadMessageLike => ({
  id: m.id,
  role: m.role,
  content: [{ type: "text", text: plain(m) }],
  status: m.role === "assistant" && !m.answer ? { type: "running" } : undefined,
  // The Bilinen / Yorum structure has no place in the kit's message shape. It rides as "custom".
  metadata: { custom: { msg: m } },
});

export type Size = "bar" | "panel" | "page";

export function Chat({
  size,
  onSaved,
  initial = [],
}: {
  size: Size;
  onSaved?: (id: string) => void;
  initial?: Msg[];
}) {
  const [messages, setMessages] = useState<Msg[]>(initial);
  const [running, setRunning] = useState(false);

  const runtime = useExternalStoreRuntime<Msg>({
    messages,
    isRunning: running,
    convertMessage: convert,
    onNew: async (appended) => {
      const part = appended.content[0];
      const question = part?.type === "text" ? part.text : "";
      const pending = `pending_${messages.length}`;
      setMessages((all) => [
        ...all,
        { id: `u_${all.length}`, role: "user", text: question },
        { id: pending, role: "assistant", steps: [] },
      ]);
      setRunning(true);
      const answer = await ask(question, (step) =>
        setMessages((all) =>
          all.map((m) => (m.id === pending ? { ...m, steps: [...(m.steps ?? []), step] } : m)),
        ),
      );
      // The server's answer_id replaces the pending id: the id we keep is the server's.
      setMessages((all) =>
        all.map((m) => (m.id === pending ? { ...m, id: answer.answer_id, answer } : m)),
      );
      setRunning(false);
    },
  });

  // Single letters are keys of the page, and are dead while a person types.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, [contenteditable]")) return;
      if (e.key === "s") {
        const last = [...messages].reverse().find((m) => m.answer);
        if (last) onSaved?.(last.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [messages, onSaved]);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root
        className={`flex h-full min-h-0 flex-col bg-night text-paper ${size === "page" ? "mx-auto max-w-[720px]" : ""}`}
        data-size={size}
      >
        <ThreadPrimitive.Viewport className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-pad py-pad">
          <ThreadPrimitive.Empty>
            <div className="flex flex-col gap-2">
              <p className="lbl text-grey-5">BAŞLA</p>
              {starters.map((q) => (
                <ThreadPrimitive.Suggestion
                  key={q}
                  prompt={q}
                  send
                  className="cursor-pointer border border-grey-3 px-pad py-2 text-left text-name text-grey-7 hover:bg-grey-2"
                >
                  {q}
                </ThreadPrimitive.Suggestion>
              ))}
            </div>
          </ThreadPrimitive.Empty>
          <ThreadPrimitive.Messages>{() => <Row onSaved={onSaved} />}</ThreadPrimitive.Messages>
        </ThreadPrimitive.Viewport>
        <ComposerPrimitive.Root className="flex flex-none gap-2 border-t border-grey-3 p-pad">
          <ComposerPrimitive.Input
            cancelOnEscape={false}
            placeholder="Bir şey sor"
            rows={1}
            className="min-h-row flex-1 resize-none border border-grey-3 bg-grey-1 px-2 py-1.5 text-name text-paper"
          />
          <ComposerPrimitive.Send className="lbl cursor-pointer border border-paper bg-paper px-3 text-night disabled:border-grey-3 disabled:bg-transparent disabled:text-grey-4">
            GÖNDER
          </ComposerPrimitive.Send>
        </ComposerPrimitive.Root>
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}

function Row({ onSaved }: { onSaved?: ((id: string) => void) | undefined }) {
  const msg = useAuiState((s) => (s.message.metadata.custom as { msg?: Msg }).msg);
  if (!msg) return null;
  return (
    <MessagePrimitive.Root className="flex flex-col gap-2" data-role={msg.role}>
      {msg.role === "user" ? (
        <p className="self-end border border-grey-3 px-pad py-1.5 text-name">{msg.text}</p>
      ) : (
        <AnswerBlock msg={msg} onSaved={onSaved} />
      )}
    </MessagePrimitive.Root>
  );
}

function AnswerBlock({ msg, onSaved }: { msg: Msg; onSaved?: ((id: string) => void) | undefined }) {
  const [open, setOpen] = useState(false);
  const steps = msg.steps ?? [];
  const a = msg.answer;
  return (
    <div className="flex flex-col gap-2" data-answer-id={a?.answer_id}>
      {!a ? (
        // Live: every step in place.
        <ol className="num flex flex-col gap-1 text-grey-5" aria-live="polite">
          {steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      ) : (
        <>
          {steps.length > 0 && (
            <div>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="num cursor-pointer text-grey-5 hover:text-paper"
              >
                {steps.length} adım
              </button>
              {open && (
                <ol className="num mt-1 flex flex-col gap-1 text-grey-5">
                  {steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              )}
            </div>
          )}
          <section className="flex flex-col gap-1">
            <h3 className="lbl text-grey-5">BİLİNEN</h3>
            {a.known.map((k) => (
              <p key={k.text} className="text-name">
                {k.text}{" "}
                {k.marks.map((n) => (
                  <sup key={n} className="num text-grey-5">
                    [{n}]
                  </sup>
                ))}
              </p>
            ))}
          </section>
          <section className="flex flex-col gap-1">
            <h3 className="lbl text-grey-5">YORUM</h3>
            <p className="text-name text-grey-7">{a.reading}</p>
          </section>
          <ul className="num flex flex-wrap gap-x-3 gap-y-1 text-grey-5">
            {a.sources.map((s) => (
              <li key={s.n}>
                [{s.n}] {s.title}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {[
              ["Kaydet", "S"],
              ["Kopyala", "C"],
              ["Yanlış işaretle", "Y"],
              ["Ayrıntılar", "D"],
            ].map(([name, key]) => (
              <button
                key={name}
                type="button"
                onClick={() => name === "Kaydet" && onSaved?.(a.answer_id)}
                className="lbl inline-flex h-7 cursor-pointer items-center gap-2 border border-grey-2 px-2.5 text-paper hover:bg-grey-2"
              >
                {name}
                <span className="text-grey-5">{key}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** The panel: always mounted, it slides on the token timing, so its scroll place is kept. */
export function Panel({ initial }: { initial?: Msg[] | undefined }) {
  const [open, setOpen] = useState(true);
  const [saved, setSaved] = useState<string[]>([]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="fixed inset-0 flex justify-end">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="lbl absolute top-pad left-pad cursor-pointer border border-grey-3 px-3 py-2 text-paper"
      >
        ASK
      </button>
      <aside
        aria-hidden={!open}
        inert={!open}
        data-open={open}
        className="h-full w-[432px] max-w-full border-l border-grey-3 bg-night transition-transform duration-(--nw-panel) ease-(--nw-ease) data-[open=false]:translate-x-full"
      >
        <Chat size="panel" initial={initial ?? []} onSaved={(id) => setSaved((s) => [...s, id])} />
      </aside>
      <output className="sr-only">{saved.join(",")}</output>
    </div>
  );
}
