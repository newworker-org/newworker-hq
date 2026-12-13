// "Git" (find and go), key `/`: a button in the top line that opens a small list in the middle
// while it is in use. It never shows an answer.
//   a place or Brain name    a jump (names fold Turkish letters: "Isik" finds "Işık")
//   ">" and a verb's name    a command
//   any other text           the list's last row hands it to the Brain and opens the panel
// A whole name and Enter jumps. The top 7 names show as you type. Esc leaves the list.

import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import { brainsQuery, mapQuery } from "../api/queries.js";
import { Kbd, Tip } from "../ui/bits.js";
import { foldName } from "../ui/fold.js";
import { Icon } from "./icons.js";
import { useKeyboard } from "./keyboard.js";
import { usePanel } from "./panel.js";
import { commandText, type Suggestion, suggest } from "./suggest.js";

/** The last row: hands the typed text to the Brain. It is a row, not a suggestion of a name. */
type Row = Suggestion | { type: "ask"; id: "ask"; name: string; text: string };

export function GitList() {
  const id = useId();
  const { bar, gitOpen, openGit, closeGit, gitButton, handledNow } = useKeyboard();
  const panel = usePanel();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState(-1);
  const [line, setLine] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  // The Brains' names are asked only once the list is used. The page asks for the same list.
  const brains = useQuery({ ...brainsQuery, enabled: gitOpen }).data?.brains;
  // The things of the Brain the person is in, from its Map (the same read the Map page makes), found by name.
  const here = (useParams({ strict: false }) as { slug?: string }).slug;
  const map = useQuery({
    ...mapQuery(here ?? ""),
    enabled: gitOpen && here !== undefined && text.trim().length >= 2,
  }).data;
  const things = map?.things.map((t) => ({ id: t.id, name: t.name, slug: here as string })) ?? [];
  const asked = text.trim();
  const names: Row[] = gitOpen ? suggest(text, brains, handledNow(), things) : [];
  const rows: Row[] =
    asked !== "" && commandText(text) === null
      ? [...names, { type: "ask", id: "ask", name: `Beyne sor: "${asked}"`, text: asked }]
      : names;
  const at = Math.min(picked, rows.length - 1);

  function leave(toButton = true) {
    setText("");
    setPicked(-1);
    setLine(null);
    closeGit();
    if (toButton) gitButton.current?.focus();
  }

  function go(row: Row) {
    if (row.type === "ask") {
      // A question. It goes to the panel, and it is never lost: Esc keeps it for reopen().
      panel.open("conversation", { text: row.text });
      leave(false);
      // The focus goes to the panel, not back to the page.
      requestAnimationFrame(() => {
        // Only when nothing else took the focus meanwhile (a person who moved on keeps theirs).
        if (document.activeElement === document.body) {
          document.querySelector<HTMLElement>("aside")?.focus();
        }
      });
      return;
    }
    if (row.type === "thing") {
      leave(false);
      panel.open("thing", { slug: row.slug, id: row.id, name: row.name });
    } else if (row.type === "place") {
      leave(false);
      void navigate({ to: row.to });
    } else if (row.type === "brain") {
      leave(false);
      void navigate({ to: "/brains/$slug", params: { slug: row.slug } });
    } else {
      // The verbs are drawn here by name. Each gets its job from the page that has it.
      setText("");
      setPicked(-1);
      setLine(`"${row.name}" şimdilik bir şey yapmıyor: bu eylem henüz yapılmadı.`);
    }
  }

  function enter() {
    const chosen = rows[at];
    if (chosen) return go(chosen);
    if (asked === "" || commandText(text) !== null) return;
    // A whole name of a place or a Brain jumps. Only text that matches no name is a question.
    const whole = foldName(asked);
    const exact = names.filter((s) => foldName(s.name) === whole);
    if (exact.length === 1 && exact[0]) return go(exact[0]);
    const last = rows.at(-1);
    if (last) go(last);
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only watches focus leaving the list
    <div
      ref={wrap}
      onBlur={(event) => {
        // Focus left the list and its button: let go of it.
        if (gitOpen && !wrap.current?.contains(event.relatedTarget as Node | null)) leave(false);
      }}
    >
      <button
        ref={gitButton}
        type="button"
        aria-expanded={gitOpen}
        aria-haspopup="listbox"
        onClick={() => (gitOpen ? leave() : openGit())}
        className="group relative grid size-8 flex-none cursor-pointer place-items-center text-grey-6 transition-colors hover:bg-grey-2 hover:text-paper active:bg-grey-3 active:transition-none aria-expanded:bg-grey-3 aria-expanded:text-paper"
      >
        <Icon name="find" />
        <span className="sr-only">Git</span>
        <Tip name="Git" keys="/" />
      </button>
      {gitOpen && (
        <div className="fixed top-(--bar-h) left-1/2 z-20 w-[min(560px,calc(100vw-32px))] -translate-x-1/2 border border-grey-2 bg-night">
          <div className="flex h-row items-center gap-2 border-b border-grey-2 px-pad focus-within:border-paper">
            <input
              ref={bar}
              type="text"
              role="combobox"
              aria-label="Git"
              aria-expanded={rows.length > 0}
              aria-controls={`${id}list`}
              aria-activedescendant={at >= 0 ? `${id}${at}` : undefined}
              autoComplete="off"
              spellCheck={false}
              // The list was opened to be used: the cursor goes in at once.
              // biome-ignore lint/a11y/noAutofocus: the person just asked for this field
              autoFocus
              value={text}
              placeholder="Bir yere gidin, ya da Beyne sorun"
              className="h-full min-w-0 flex-1 placeholder:text-grey-5"
              onChange={(event) => {
                setText(event.target.value);
                setPicked(-1);
                setLine(null);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "ArrowDown" && rows.length > 0) {
                  event.preventDefault();
                  setPicked((at + 1) % rows.length);
                } else if (event.key === "ArrowUp" && rows.length > 0) {
                  event.preventDefault();
                  setPicked(at <= 0 ? rows.length - 1 : at - 1);
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  enter();
                } else if (event.key === "Escape") {
                  // Esc leaves the field and the list together (frame.md, Esc order).
                  event.preventDefault();
                  leave();
                }
              }}
            />
          </div>
          <div id={`${id}list`} role="listbox" aria-label="Öneriler">
            {rows.map((row, i) => (
              <div
                key={`${row.type}${row.id}`}
                id={`${id}${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={i === at}
                // The mouse picks before the input loses the focus.
                onMouseDown={(event) => {
                  event.preventDefault();
                  go(row);
                }}
                className={`flex h-row cursor-pointer items-center gap-3 px-pad hover:bg-grey-2 ${i === at ? "bg-grey-3" : ""}`}
              >
                <span
                  className={`min-w-0 flex-1 truncate ${row.type === "ask" ? "text-grey-6" : "font-medium"}`}
                >
                  {row.name}
                </span>
                <span className="lbl flex-none text-grey-5">
                  {row.type === "place"
                    ? "Yer"
                    : row.type === "brain"
                      ? "Beyin"
                      : row.type === "thing"
                        ? "Şey"
                        : row.type === "verb"
                          ? "Eylem"
                          : "Sor"}
                </span>
                {row.type === "verb" && <Kbd>{row.verb.key}</Kbd>}
              </div>
            ))}
          </div>
          {line !== null && (
            <p
              role="status"
              className="border-t border-grey-2 px-pad py-2 leading-normal text-grey-6"
            >
              {line}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
