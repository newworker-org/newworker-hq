// The command bar at the top of every page. One line does three jobs:
//   text and Enter           a question: the side panel opens in conversation mode, holding the text
//   ">" and a verb's name    a command
//   a place or Brain name    a jump (names fold Turkish letters: "Isik" finds "Işık")
// Suggestions show the top 7 as you type. `/` puts the cursor here (keyboard.tsx).

import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { brainsQuery } from "../api/queries.js";
import { Kbd } from "../ui/bits.js";
import { foldName } from "../ui/fold.js";
import { useKeyboard } from "./keyboard.js";
import { usePanel } from "./panel.js";
import { commandText, type Suggestion, suggest } from "./suggest.js";

export function CommandBar() {
  const id = useId();
  const { bar } = useKeyboard();
  const panel = usePanel();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const [listOpen, setListOpen] = useState(true);
  const [picked, setPicked] = useState(-1);
  const [line, setLine] = useState<string | null>(null);
  // The Brains' names are asked only once the bar is used. The page asks for the same list.
  const brains = useQuery({ ...brainsQuery, enabled: focused }).data?.brains;
  const found = focused && listOpen ? suggest(text, brains) : [];
  const at = Math.min(picked, found.length - 1);

  function go(s: Suggestion) {
    setText("");
    setListOpen(false);
    setPicked(-1);
    setLine(null);
    if (s.type === "place") void navigate({ to: s.to });
    else if (s.type === "brain") {
      void (s.own
        ? navigate({ to: "/" })
        : navigate({ to: "/brains/$slug", params: { slug: s.slug } }));
    } else {
      // The verbs are drawn here by name. Each gets its job from the page that has it.
      setLine(`"${s.name}" şimdilik bir şey yapmıyor: bu eylem henüz yapılmadı.`);
    }
  }

  function enter() {
    const chosen = found[at];
    if (chosen) return go(chosen);
    const asked = text.trim();
    if (asked === "" || commandText(text) !== null) return;
    // A whole name of a place or a Brain jumps. Only text that matches no name is a question.
    const whole = foldName(asked);
    const exact = suggest(text, brains).filter((s) => foldName(s.name) === whole);
    if (exact.length === 1 && exact[0]) return go(exact[0]);
    // A question. The text goes to the panel, and it is never lost: Esc keeps it for reopen().
    panel.open("conversation", { text: asked });
    setText("");
    setListOpen(false);
    setPicked(-1);
    setLine(null);
    // Enter sends, then leaves the bar: the focus goes back to the page.
    bar.current?.blur();
    document.querySelector<HTMLElement>("main")?.focus();
  }

  return (
    <div className="relative min-w-0 flex-1 desk:max-w-[560px]">
      <div className="flex h-7 items-center gap-2 border-b border-grey-3 focus-within:border-paper">
        <input
          ref={bar}
          id={id}
          type="text"
          role="combobox"
          aria-label="Komut çubuğu"
          aria-expanded={found.length > 0}
          aria-controls={`${id}list`}
          aria-activedescendant={at >= 0 ? `${id}${at}` : undefined}
          autoComplete="off"
          spellCheck={false}
          value={text}
          placeholder="Beyne sorun, bir yere gidin ya da > yazın"
          className="h-full min-w-0 flex-1 placeholder:text-grey-5"
          onFocus={() => {
            setFocused(true);
            setListOpen(true);
          }}
          onBlur={() => {
            setFocused(false);
            setPicked(-1);
          }}
          onChange={(event) => {
            setText(event.target.value);
            setPicked(-1);
            setListOpen(true);
            setLine(null);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown" && found.length > 0) {
              event.preventDefault();
              setPicked((at + 1) % found.length);
            } else if (event.key === "ArrowUp" && found.length > 0) {
              event.preventDefault();
              setPicked(at <= 0 ? found.length - 1 : at - 1);
            } else if (event.key === "Enter") {
              event.preventDefault();
              enter();
            } else if (event.key === "Escape" && found.length > 0) {
              // The first Esc lets go of the list. The next one is the frame's.
              event.preventDefault();
              setListOpen(false);
              setPicked(-1);
            }
          }}
        />
        <Kbd>/</Kbd>
      </div>
      {found.length > 0 && (
        <div
          id={`${id}list`}
          role="listbox"
          aria-label="Öneriler"
          className="absolute top-full right-0 left-0 z-20 border border-grey-2 bg-night"
        >
          {found.map((s, i) => (
            <div
              key={`${s.type}${s.id}`}
              id={`${id}${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={i === at}
              // The mouse picks before the input loses the focus.
              onMouseDown={(event) => {
                event.preventDefault();
                go(s);
              }}
              className={`flex h-row cursor-pointer items-center gap-3 px-pad hover:bg-grey-2 ${i === at ? "bg-grey-3" : ""}`}
            >
              <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
              <span className="lbl flex-none text-grey-5">
                {s.type === "place" ? "YER" : s.type === "brain" ? "BEYİN" : "EYLEM"}
              </span>
              {s.type === "verb" && <Kbd>{s.verb.key}</Kbd>}
            </div>
          ))}
        </div>
      )}
      {line !== null && (
        <p
          role="status"
          className="absolute top-full right-0 left-0 z-20 border border-grey-2 bg-night px-pad py-2 leading-normal text-grey-6"
        >
          {line}
        </p>
      )}
    </div>
  );
}
