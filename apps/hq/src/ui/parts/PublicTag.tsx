// The public tag (F3): a Brain with a live Dış Beyin link carries it, in the HQ menu and on Beyinler.
// 20 high, a 1 px paper edge, paper text, a link icon, "Paylaşımda" in the ruled capitals label style,
// then " · 3 gün" (the time left of the link; "5 sa" on the last day, in yellow as the chip's last day).
// Drawn only for a share that is open: never for a draft, an ended one, or none (`publicOf`).

import type { BrainCard } from "@hq/contracts";
import { chipTime } from "../../frame/payWords.js";
import { Icon } from "../../shell/icons.js";

export type PublicState = { left?: string; last?: boolean };

const DAY = 86_400_000;

/** The tag's state from `brain.share`; null unless the share is open (and its time has not run out). */
export function publicOf(share: BrainCard["share"] | undefined, now: number): PublicState | null {
  if (share?.state !== "open") return null;
  if (!share.expires_at) return {};
  const ms = new Date(share.expires_at).getTime() - now;
  if (!(ms > 0)) return null;
  return { left: chipTime(ms), last: ms < DAY };
}

/** `short`: the HQ menu's row has no room for the time; the word and the icon stand, the time is the tip. */
export function PublicTag({ tag, short = false }: { tag: PublicState; short?: boolean }) {
  return (
    <span
      data-part="public-tag"
      title={tag.left ? `Paylaşımda · ${tag.left}` : "Paylaşımda"}
      className="inline-flex h-5 flex-none items-center gap-1.5 border border-paper px-1.5 text-paper whitespace-nowrap"
    >
      <Icon name="link" size={12} />
      <span className="lbl">Paylaşımda</span>
      {tag.left && !short && (
        <span className={`font-medium ${tag.last ? "text-yellow" : "text-paper"}`}>
          · {tag.left}
        </span>
      )}
    </span>
  );
}
