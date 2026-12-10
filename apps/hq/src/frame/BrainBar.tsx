// What the bar shows of the Brain on screen, beside its name: on a public Brain the "Dış Beyin" chip,
// and Sabitle. The company card and the phase left the bar for the band (frame/Band.tsx); the card's
// tile is drawn here, with the Brain's other parts.
// The bar itself, the tabs and the picker are frame/Bar.tsx. No money and no Durdur here.

import type { BrainCard, FieldState } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { cardQuery } from "../api/queries.js";
import { timeLeft, useNewest } from "../share-out/made.js";
import { ShareDialog } from "../share-out/ShareDialog.js";
import { WORDS } from "../share-out/words.js";
import { CompanyWindow } from "./CompanyWindow.js";
import { frameKind } from "./kind.js";

/** The band's tiles (frame/Band.tsx) share one frame: dashed edge, 40 high, the drawing on the left, two lines beside it. */
export const TILE =
  "flex h-sub min-w-0 flex-none items-center gap-3 border border-dashed border-grey-3 px-3 text-left -outline-offset-2 transition-colors duration-(--nw-fast) ease-(--nw-ease)";

/** The card drawing: a small grey card with a yellow corner. */
function CardDrawing() {
  return (
    <svg viewBox="0 0 34 24" aria-hidden="true" className="block h-6 w-[34px] flex-none">
      <rect x="0.5" y="0.5" width="33" height="23" className="fill-none stroke-grey-4" />
      <rect x="4" y="5" width="9" height="9" className="fill-grey-4" />
      <path d="M16.5 7h12M16.5 10.5h8M4.5 18.5h24" className="stroke-grey-5" strokeWidth="1.3" />
      <rect x="25" y="16" width="5" height="5" className="fill-yellow" />
    </svg>
  );
}

export function CardTile({ brain }: { brain: BrainCard }) {
  const [open, setOpen] = useState(false);
  const card = useQuery(cardQuery(brain.slug, brain.name)).data?.card ?? null;
  const fields = card
    ? [...card.groups.flatMap((g) => g.fields), ...(card.voice ? [card.voice] : [])]
    : [];
  const filled = fields.filter((f) => f.value !== null);
  const count = (state: FieldState) => filled.filter((f) => f.state === state).length;
  return (
    <>
      <button
        type="button"
        data-tile="kart"
        aria-label="Şirket kartı"
        aria-describedby={card ? `${brain.slug}-kart` : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={`${TILE} cursor-pointer hover:border-grey-5 hover:bg-grey-1`}
      >
        <CardDrawing />
        <span className="flex min-w-0 flex-col">
          <span className="text-name font-medium text-paper">Şirket kartı</span>
          {card && (
            <span id={`${brain.slug}-kart`} className="text-num whitespace-nowrap text-grey-5">
              <span className="num">{filled.length}</span> alan ·{" "}
              <span className="num">{count("confirmed")}</span> onaylı
            </span>
          )}
        </span>
      </button>
      <CompanyWindow
        slug={brain.slug}
        name={brain.name}
        view="our"
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}

/**
 * "Dış Beyin": a button that opens "Paylaş" (share-out/ShareDialog.tsx), with the time left of the
 * newest link made in this visit (share-out/made.ts; no call reads a Brain's links yet). With none,
 * "Dış Beyin" alone. A still label, no yellow.
 */
function PublicChip({ brain }: { brain: BrainCard }) {
  const newest = useNewest(brain.slug);
  const left = newest ? timeLeft(newest.expires_at, Date.now()) : null;
  return (
    <ShareDialog
      slug={brain.slug}
      name={brain.name}
      triggerClass="flex h-6 flex-none cursor-pointer items-center gap-2 text-num whitespace-nowrap text-grey-6 hover:text-paper"
      trigger={
        <>
          Dış Beyin
          {left && (
            <b className="font-medium text-paper" title={WORDS.left}>
              {left}
            </b>
          )}
        </>
      }
    />
  );
}

/**
 * The Brain's own parts in the bar: on a public Brain the "Dış Beyin" chip, and Sabitle, from 1100 px
 * (under that they are in the menu, which asks for them with `menu`). The company card and the phase
 * are tiles of the band under the bar (frame/Band.tsx) since the work area (part 12).
 */
export function BrainBits({
  brain,
  menu = false,
  pin,
}: {
  brain: BrainCard;
  menu?: boolean;
  /** Sabitle: beside the chip, from 1100 px. */
  pin?: ReactNode;
}) {
  const kind = frameKind(brain);
  const chip = kind === "public" ? <PublicChip brain={brain} /> : null;
  if (menu) return chip;
  if (!chip && !pin) return null;
  return (
    <div data-brain-bar={kind} className="flex min-w-0 flex-none items-center gap-3 max-bar:hidden">
      {chip}
      {pin}
    </div>
  );
}
