// The state of a stage in one word, on the ground of its colour.

import type { HubStageShort } from "@hq/contracts";
import { isLate } from "./stages.js";
import { useFrame } from "./windows/bits.js";
import { W } from "./words.js";

const TONE = {
  asked: "bg-(--nw-wait-soft) text-(--nw-wait-word)",
  done: "bg-(--nw-good-soft) text-(--nw-good-word)",
  late: "bg-(--nw-late-soft) text-(--nw-late-word)",
  working: "bg-grey-2",
  planned: "text-grey-5",
  dropped: "text-grey-5",
};

/**
 * "Sürüyor", "Gecikti", "Onayınızı bekliyor". Only who may approve reads that it is theirs: `mine` says so where it is
 * known, else the approver's name does. An open question about its day is said beside the day, not here.
 */
export function stageState(
  stage: HubStageShort,
  today: string,
  me: string,
  mine?: boolean,
): { tone: keyof typeof TONE; word: string } {
  const tone = stage.state !== "asked" && isLate(stage, today) ? "late" : stage.state;
  const word =
    tone === "late"
      ? W.late
      : tone === "asked" && !(mine ?? stage.approver?.id === me)
        ? W.waitsApproval
        : W.stageState[tone];
  return { tone, word };
}

export function StageTag({ stage, mine }: { stage: HubStageShort; mine?: boolean }) {
  const { today, me } = useFrame();
  const { tone, word } = stageState(stage, today, me.id, mine);
  const bare = tone === "planned" || tone === "dropped";
  return (
    <span className={`whitespace-nowrap ${bare ? "" : "px-2 py-0.5"} ${TONE[tone]}`}>{word}</span>
  );
}
