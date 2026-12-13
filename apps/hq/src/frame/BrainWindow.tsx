// The Brain window (sitting 1, A3): one odak window on the window part, with tabs Şirket kartı and Yol
// and, for a public Brain (its `share` is not null), Paylaşım.
//
// `BrainWindowHost` stands in the bar next to the Brain button. It opens the window when the button is
// pressed (tab Şirket kartı) or when something asks for Yol through `askBrainWindow`, and publishes it
// again when what the tabs depend on changes (Yol is there only when GET phase answers; its small
// yellow square shows when a move is ready or a hand ask waits). Our own Brain answers 404 on GET
// phase, so it has no Yol and the tab row is not drawn.

import type { BrainCard } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { cardQuery } from "../api/queries.js";
import { useHandled, useKeyboard } from "../shell/keyboard.js";
import { Button } from "../ui/parts/Button.js";
import { colourOf, LINE_BG } from "../ui/parts/Swatch.js";
import { type Win, type WinTab, windows } from "../ui/parts/Window.js";
import { KartTab, SourceChip } from "./KartTab.js";
import { PayTab } from "./PayTab.js";
import { usePhaseSource } from "./phaseSource.js";
import { YolTab, yolNeedsYou } from "./YolTab.js";

export type BrainTab = "kart" | "yol" | "pay";
const EVENT = "hq:brain-window";

/** Asks the bar's Brain window to open on a tab (the phase track, the left strip, a link). */
export function askBrainWindow(slug: string, tab: BrainTab) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { slug, tab } }));
}

const idOf = (slug: string) => `brain:${slug}`;

/** The Brain's colour square, 14, as the window's icon: one component for each colour, made once. */
const SQUARES = new Map<string, LucideIcon>();
function squareIcon(own: boolean, id: string): LucideIcon {
  const bg = own ? "bg-paper" : LINE_BG[colourOf(id)];
  let icon = SQUARES.get(bg);
  if (!icon) {
    icon = (() => (
      <i aria-hidden="true" className={`block size-3.5 flex-none ${bg}`} />
    )) as unknown as LucideIcon;
    SQUARES.set(bg, icon);
  }
  return icon;
}

/** The foot's legend of the three source chips. */
export function LegendFoot() {
  const word = "text-grey-5";
  return (
    <>
      <SourceChip state="found" />
      <span className={word}>açık kaynaktan</span>
      <SourceChip state="ours" />
      <span className={word}>biz yazdık</span>
      <SourceChip state="confirmed" />
      <span className={word}>şirket onayladı</span>
    </>
  );
}

export function BrainWindowHost({ brain }: { brain: BrainCard }) {
  const navigate = useNavigate();
  const keyboard = useKeyboard();
  const canResearch = useHandled("research");
  const source = usePhaseSource(brain);
  const phase = brain.phase;
  const own = brain.kind === "own";
  const [want, setWant] = useState<BrainTab | null>(null);
  const id = idOf(brain.slug);
  const open = useSyncExternalStore(windows.subscribe, windows.get);
  const tabNow = open.find((w) => w.id === id)?.tab;
  const yol = phase !== null && source.tick !== undefined && source.move !== undefined;
  const pay = !own && brain.share != null;
  const dot = phase !== null && yol && yolNeedsYou(phase, source);
  const icon = useMemo(() => squareIcon(own, brain.id), [own, brain.id]);
  // The card is read once the window is asked for: the foot's legend needs nothing of it.
  useQuery({ ...cardQuery(brain.slug, brain.name), enabled: want !== null });

  useEffect(() => {
    const ask = (event: Event) => {
      const d = (event as CustomEvent<{ slug: string; tab: BrainTab }>).detail;
      if (d.slug === brain.slug) setWant(d.tab);
    };
    window.addEventListener(EVENT, ask);
    return () => window.removeEventListener(EVENT, ask);
  }, [brain.slug]);

  // Held in a ref: their identity may change at every render, and the window must not be published again for that.
  const latest = useRef({ keyboard, navigate });
  latest.current = { keyboard, navigate };
  const gone = useCallback(() => setWant(null), []);

  useEffect(() => {
    if (want === null) return;
    const tabs: WinTab[] = [{ key: "kart", label: "Şirket kartı" }];
    if (yol) tabs.push({ key: "yol", label: "Yol", dot });
    if (pay) tabs.push({ key: "pay", label: "Paylaşım" });
    const wanted = tabNow ?? want;
    const tab = tabs.some((t) => t.key === wanted) ? wanted : "kart";
    const close = () => windows.close(id);
    const win: Win = {
      id,
      mode: "odak",
      icon,
      title: brain.name,
      controls: [],
      size: { w: 1000, h: 680, wl: 1080, hl: 740 },
      ...(tabs.length > 1 ? { tabs } : {}),
      tab,
      body:
        tab === "yol" && phase ? (
          <YolTab brain={brain} phase={phase} />
        ) : tab === "pay" ? (
          <PayTab brain={brain} />
        ) : (
          <KartTab slug={brain.slug} name={brain.name} />
        ),
      ...(tab === "kart"
        ? {
            foot: {
              sum: <LegendFoot />,
              actions: (
                <>
                  {!own && canResearch && (
                    <Button
                      label="Yeni araştırma turu"
                      icon="find"
                      onPress={() => {
                        close();
                        latest.current.keyboard.run("research");
                      }}
                    />
                  )}
                  <Button
                    kind="main"
                    label="Haritada gör"
                    icon="go"
                    onPress={() => {
                      close();
                      void latest.current.navigate({
                        to: "/brains/$slug",
                        params: { slug: brain.slug },
                      });
                    }}
                  />
                </>
              ),
            },
          }
        : {}),
      onClose: gone,
    };
    windows.open(win);
  }, [want, yol, dot, pay, tabNow, brain, phase, icon, id, own, canResearch, gone]);

  // The Brain changed under an open window (the bar moved to another Brain): it goes.
  useEffect(() => () => windows.close(id), [id]);
  return null;
}
