// The Brain's own bar, under the top bar (frame round 3, renderBar):
//   the name, which opens the Brain menu (switch Brains); the company card drawing, which opens the
//   company window; the phase as six squares (the word only, no code, in the Onlar view), or on our
//   own Brain the live square; on a public Brain the "Dış Beyin" chip with copy and the link's time
//   left; the tabs of its kind; the health line; and Biz / Onlar on a customer's Brain.
// No money and no Durdur here.

import { Menu } from "@base-ui/react/menu";
import type { BrainCard, Phase } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { brainsQuery } from "../api/queries.js";
import type { MapView } from "../map/types.js";
import { Icon } from "../shell/icons.js";
import { H1, useTitle } from "../ui/bits.js";
import { CompanyWindow } from "./CompanyWindow.js";
import {
  type FrameKind,
  frameKind,
  menuOrder,
  PHASE_FILL,
  PHASE_LIST,
  PHASE_TEXT,
  PHASE_WORD,
  TABS,
} from "./kind.js";
import { SAMPLE_LINK_LEFT } from "./sampleCard.js";

/** Six squares, filled up to the phase, in the phase's colour. */
export function PhaseSquares({ phase, their }: { phase: Phase; their: boolean }) {
  const at = PHASE_LIST.indexOf(phase);
  return (
    <span
      data-phase={phase}
      title={PHASE_WORD[phase]}
      className="flex flex-none items-center gap-2 text-[13px] whitespace-nowrap"
    >
      <span aria-hidden="true" className="flex gap-[3px]">
        {PHASE_LIST.map((p, i) => (
          <i
            key={p}
            className={`block size-2 border ${i <= at ? PHASE_FILL[phase] : "border-grey-3"}`}
          />
        ))}
      </span>
      <b className={`font-medium ${PHASE_TEXT[phase]}`}>
        {their ? PHASE_WORD[phase] : `${phase} ${PHASE_WORD[phase]}`}
      </b>
    </span>
  );
}

/** Our own Brain has no phase: it is always alive. The live blink is one of the two named loops. */
function LiveSquare() {
  return (
    <i
      role="img"
      aria-label="Çalışıyor"
      title="Çalışıyor"
      className="live-blink block size-2 flex-none bg-yellow"
    />
  );
}

/** The card drawing: a small grey card with a yellow corner. */
function CardDrawing() {
  return (
    <svg viewBox="0 0 34 24" aria-hidden="true" className="absolute inset-0 size-full">
      <rect x="4" y="5" width="9" height="9" className="fill-grey-4" />
      <path d="M16.5 7h12M16.5 10.5h8M4.5 18.5h24" className="stroke-grey-5" strokeWidth="1.3" />
      <rect x="25" y="16" width="5" height="5" className="fill-yellow" />
    </svg>
  );
}

/** "Dış Beyin", the copy of the view link, and how long the link still lives. */
function PublicChip() {
  const [copied, setCopied] = useState(false);
  // No read gives the view link or its time yet: the address of this page is copied, and the time
  // left is shown only in development, from the sample. (call)
  const left = import.meta.env.DEV ? SAMPLE_LINK_LEFT : null;
  return (
    <span className="flex h-6 flex-none items-center gap-2 border border-grey-3 pr-1 pl-2 text-[12px] whitespace-nowrap text-grey-6">
      Dış Beyin
      <button
        type="button"
        aria-label={copied ? "Kopyalandı" : "Görüntüleme bağlantısını kopyala"}
        title={copied ? "Kopyalandı" : "Görüntüleme bağlantısını kopyala"}
        onClick={() => {
          void navigator.clipboard?.writeText(window.location.href);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        }}
        className="grid size-[22px] cursor-pointer place-items-center text-grey-6 hover:bg-grey-2 hover:text-paper"
      >
        <Icon name={copied ? "check" : "copy"} size={13} />
      </button>
      {left && (
        <b className="font-medium text-paper" title="Bağlantının kalan süresi">
          {left}
        </b>
      )}
    </span>
  );
}

/** The name, and the menu of Brains to switch to (GET /api/brains). */
function NameMenu({ brain }: { brain: BrainCard }) {
  const brains = useQuery(brainsQuery).data?.brains ?? [];
  const navigate = useNavigate();
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={`${brain.name}: Beyin değiştir`}
        className="-ml-1.5 flex min-w-0 cursor-pointer items-center gap-1.5 px-1.5 py-1 hover:bg-grey-2 data-[popup-open]:bg-grey-2"
      >
        <span className="truncate text-[17px] font-medium">{brain.name}</span>
        <Icon name="down" size={12} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="bottom" align="start" sideOffset={4} className="z-30">
          <Menu.Popup className="max-h-[70vh] min-w-[260px] overflow-auto border border-grey-3 bg-grey-1 py-1.5 outline-none">
            {menuOrder(brains).map((b) => (
              <Menu.Item
                key={b.slug}
                onClick={() =>
                  b.kind === "own"
                    ? void navigate({ to: "/" })
                    : void navigate({ to: "/brains/$slug", params: { slug: b.slug } })
                }
                className="flex cursor-pointer items-center gap-2.5 px-3.5 py-[7px] text-[13px] outline-none data-[highlighted]:bg-grey-2"
              >
                {b.kind === "own" ? (
                  <i aria-hidden="true" className="live-blink block size-2 bg-yellow" />
                ) : b.phase ? (
                  <i aria-hidden="true" className={`block size-2 border ${PHASE_FILL[b.phase]}`} />
                ) : (
                  <i aria-hidden="true" className="block size-2 border border-grey-3" />
                )}
                <span className="flex-1">{b.name}</span>
                <span className="text-[12px] text-grey-5">{b.phase ?? ""}</span>
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

function Tabs({ kind }: { kind: FrameKind }) {
  const [soon, setSoon] = useState<string | null>(null);
  return (
    <>
      <nav
        aria-label="Beynin sekmeleri"
        className="flex h-12 min-w-0 overflow-x-auto [scrollbar-width:none]"
      >
        {TABS[kind].map((tab, i) => (
          <button
            key={tab}
            type="button"
            aria-current={i === 0 ? "page" : undefined}
            onClick={() => setSoon(i === 0 ? null : tab)}
            className="cursor-pointer border-y-2 border-transparent px-3 font-medium whitespace-nowrap text-grey-5 hover:text-paper aria-[current=page]:border-b-paper aria-[current=page]:text-paper"
          >
            {tab}
          </button>
        ))}
      </nav>
      {soon && (
        <p role="status" className="text-[13px] whitespace-nowrap text-grey-5">
          {soon} sonraki sette.
        </p>
      )}
    </>
  );
}

export function BrainBar({
  brain,
  health,
  view,
  onView,
}: {
  brain: BrainCard;
  /** "N bilgi · N bağ · N boşluk" (map/place.ts healthLine), once the Map is read. */
  health: string | null;
  view: MapView;
  onView: (view: MapView) => void;
}) {
  const kind = frameKind(brain);
  const their = kind === "customer" && view === "their";
  const [cardOpen, setCardOpen] = useState(false);
  useTitle(kind === "own" ? "Bugün" : brain.name);
  return (
    <div
      data-brain-bar={kind}
      className="flex min-h-12 flex-none flex-wrap items-center gap-x-[18px] border-b border-grey-2 px-gutter"
    >
      <div className="flex min-h-12 min-w-0 flex-wrap items-center gap-3 max-[700px]:py-2">
        {/* The heading holds the name. In the Onlar view there is no menu: they see their own Brain. */}
        <H1 className="flex min-w-0 items-center">
          {their ? (
            <span className="text-[17px] font-medium">{brain.name}</span>
          ) : (
            <NameMenu brain={brain} />
          )}
        </H1>
        <button
          type="button"
          aria-label="Şirket kartı"
          title="Şirket kartı"
          onClick={() => setCardOpen(true)}
          className="relative block h-6 w-[34px] flex-none cursor-pointer border border-grey-4 transition-colors duration-(--nw-fast) ease-(--nw-ease) hover:border-paper hover:bg-grey-2"
        >
          <CardDrawing />
        </button>
        {kind === "own" ? (
          <LiveSquare />
        ) : (
          brain.phase && <PhaseSquares phase={brain.phase} their={their} />
        )}
        {kind === "public" && <PublicChip />}
      </div>
      <Tabs kind={kind} />
      {health && (
        <p
          data-health=""
          className="ml-auto text-[13px] whitespace-nowrap text-grey-5 max-[700px]:hidden"
        >
          {health}
        </p>
      )}
      {kind === "customer" && (
        <fieldset
          aria-label="Kimin gözünden"
          className="flex flex-none border border-grey-3 max-[700px]:ml-auto"
        >
          {(
            [
              ["our", "Biz"],
              ["their", "Onlar"],
            ] as const
          ).map(([v, word]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => onView(v)}
              className="cursor-pointer px-2.5 py-1 text-[12px] font-medium text-grey-5 hover:text-paper aria-pressed:bg-paper aria-pressed:text-night"
            >
              {word}
            </button>
          ))}
        </fieldset>
      )}
      <CompanyWindow
        slug={brain.slug}
        name={brain.name}
        view={their ? "their" : "our"}
        open={cardOpen}
        onOpenChange={setCardOpen}
      />
    </div>
  );
}
