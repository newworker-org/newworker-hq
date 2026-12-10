// The line of a fact that stands in a "Sırayla bak" queue: its place, the arrows, and the way out.
// While it is on screen, Esc leaves the queue for the topic's sheet (the frame lets go of the newest pin
// first), instead of closing the side panel.

import { useEffect, useRef } from "react";
import { useKeyboard } from "../shell/keyboard.js";
import { Button } from "../ui/parts/Button.js";
import type { Step } from "./run.js";
import { WORDS } from "./words.js";

export function RunBar({
  step,
  onGo,
  onLeave,
}: {
  step: Step;
  onGo: (id: string) => void;
  onLeave: () => void;
}) {
  const { pin } = useKeyboard();
  const leave = useRef(onLeave);
  leave.current = onLeave;
  useEffect(() => pin(() => leave.current()), [pin]);
  return (
    <nav
      aria-label={WORDS.runLabel(step.at, step.of)}
      className="flex min-h-8 items-center gap-1 border-b border-grey-2 pb-2"
    >
      <span className="lbl text-grey-5">{WORDS.runName}</span>
      <span className="ml-auto flex items-center gap-1">
        {step.prev !== null && (
          <Button
            kind="icon"
            size="S"
            icon="back"
            label={WORDS.prev}
            onPress={() => step.prev !== null && onGo(step.prev)}
          />
        )}
        <span className="num px-1 text-num text-paper">{WORDS.runWords(step.at, step.of)}</span>
        {step.next !== null && (
          <Button
            kind="icon"
            size="S"
            icon="go"
            label={WORDS.next}
            onPress={() => step.next !== null && onGo(step.next)}
          />
        )}
        <Button
          kind="quiet"
          size="S"
          label={step.next === null ? WORDS.runDone : WORDS.runLeave}
          onPress={onLeave}
        />
      </span>
    </nav>
  );
}
