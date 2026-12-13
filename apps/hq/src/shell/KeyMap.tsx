// "?" opens the key map: every verb and its key, on one screen. Esc closes it.

import { useLocation } from "@tanstack/react-router";
import { useEffect, useMemo, useRef } from "react";
import { scopeSlug } from "../frame/scope.js";
import { Kbd } from "../ui/bits.js";
import { useKeyboard } from "./keyboard.js";
import { BRAIN_PLACE_KEYS, FRAME_KEYS, PLACES, VERBS, type Verb } from "./keys.js";

function Rows({ verbs }: { verbs: readonly Verb[] }) {
  return (
    <ul>
      {verbs.map((verb) => (
        <li
          key={verb.id}
          className="flex h-row items-center justify-between gap-3 border-t border-grey-2 first:border-t-0"
        >
          <span>{verb.name}</span>
          <Kbd>{verb.key}</Kbd>
        </li>
      ))}
    </ul>
  );
}

const head = "lbl flex h-row items-center border-b border-grey-2 text-grey-5";

export function KeyMap() {
  const { keyMapOpen, closeKeyMap, handledNow } = useKeyboard();
  // A Brain's own places (g r) are listed only inside a Brain, where they go somewhere.
  const inBrain = useLocation({ select: (l) => scopeSlug(l.pathname) !== null });
  const box = useRef<HTMLDivElement>(null);
  const before = useRef<HTMLElement | null>(null);

  // The focus goes into the map, and back to where it was when the map closes.
  useEffect(() => {
    if (!keyMapOpen) return;
    before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    box.current?.focus();
    return () => before.current?.focus();
  }, [keyMapOpen]);

  // Only the verbs a screen can do now are listed: a key that does nothing is not drawn.
  const handled = useMemo(
    () => (keyMapOpen ? handledNow() : new Set<string>()),
    [keyMapOpen, handledNow],
  );
  const shared = VERBS.filter((v) => v.group === "shared" && handled.has(v.id));
  const more = VERBS.filter((v) => v.group === "more" && handled.has(v.id));

  if (!keyMapOpen) return null;
  return (
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-label="Tuşlar"
      tabIndex={-1}
      className="fixed top-(--bar-h) right-0 bottom-row left-0 z-30 overflow-auto bg-night outline-none transition-opacity duration-(--nw-panel) ease-(--nw-ease) starting:opacity-0"
      onKeyDown={(event) => {
        // Tab stays inside the map: it has one button.
        if (event.key === "Tab") {
          event.preventDefault();
          event.currentTarget.querySelector("button")?.focus();
        }
      }}
    >
      <div className="mx-auto grid max-w-page gap-gutter p-gutter desk:grid-cols-3">
        {shared.length > 0 && (
          <section aria-labelledby="km-shared">
            <h2 id="km-shared" className={head}>
              Sık kullanılan
            </h2>
            <Rows verbs={shared} />
          </section>
        )}
        {more.length > 0 && (
          <section aria-labelledby="km-more">
            <h2 id="km-more" className={head}>
              Daha
            </h2>
            <Rows verbs={more} />
          </section>
        )}
        <section aria-labelledby="km-frame">
          <h2 id="km-frame" className={head}>
            Çerçeve
          </h2>
          <ul>
            {FRAME_KEYS.map((k) => (
              <li
                key={k.id}
                className="flex h-row items-center justify-between gap-3 border-t border-grey-2 first:border-t-0"
              >
                <span>{k.name}</span>
                <Kbd>{k.key}</Kbd>
              </li>
            ))}
            {[...PLACES, ...(inBrain ? BRAIN_PLACE_KEYS : [])].map((p) => (
              <li
                key={p.id}
                className="flex h-row items-center justify-between gap-3 border-t border-grey-2"
              >
                <span>{p.name}</span>
                <span className="flex gap-1">
                  <Kbd>g</Kbd>
                  <Kbd>{p.key}</Kbd>
                </span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={closeKeyMap}
            className="lbl-plain mt-gutter inline-flex h-7 cursor-pointer items-center gap-2 border border-grey-2 px-2.5 hover:bg-grey-2"
          >
            KAPAT <Kbd>Esc</Kbd>
          </button>
        </section>
      </div>
    </div>
  );
}
