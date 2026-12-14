// The small parts every page is made of. Sizes and colours come from src/index.css.

import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
} from "react";
import { WORDMARK } from "./wordmark.js";

/** The pixel size a "size-[Npx]" class gives, or null when the class names none. */
function sizeOf(className: string): number | null {
  const found = /(?:^|\s)size-\[(\d+(?:\.\d+)?)px\]/.exec(className);
  return found ? Number(found[1]) : null;
}

/** The two drawings of the brand's mark in its 24 by 24 box: normal, and small for under 20 px. */
const FRAME = {
  normal: { d: "M14 1.25H1.25V22.75H22.75V10", stroke: "2.5", x: 16, side: 8 },
  small: { d: "M12 1.75H1.75V22.25H22.25V12", stroke: "3.5", x: 14, side: 10 },
} as const;

/** The frame and its yellow square, drawn into a 24 by 24 box. */
function FrameLines({ small = false }: { small?: boolean }) {
  const { d, stroke, x, side } = small ? FRAME.small : FRAME.normal;
  return (
    <>
      <path d={d} fill="none" stroke="currentColor" strokeWidth={stroke} />
      <rect x={x} y="0" width={side} height={side} className="fill-yellow" />
    </>
  );
}

/**
 * The logo: the Frame mark of brand book 1.0, an open frame with the yellow square in its top-right
 * corner (design/README.md, his word 3 Dec 3:48 PM). The yellow square is always there. Under 20 px the
 * brand's small mark is drawn: a thicker line and a bigger square, so it still reads.
 */
export function Mark({ className = "size-[17px]" }: { className?: string }) {
  const size = sizeOf(className);
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={`flex-none ${className}`}>
      <FrameLines small={size !== null && size < 20} />
    </svg>
  );
}

/** The lockup: the Frame mark and the word "newworker", as the brand file draws them. 19 px tall in the frame's bar. */
export function Lockup({ className = "h-[19px]" }: { className?: string }) {
  return (
    <svg viewBox="0 -723 5812.9 735" aria-hidden="true" className={`w-auto flex-none ${className}`}>
      <g transform="translate(0 -723) scale(30.125)">
        <FrameLines />
      </g>
      <g transform="translate(974.2 0)" fill="currentColor">
        {WORDMARK.map(([transform, d]) => (
          <path key={transform} transform={transform} d={d} />
        ))}
      </g>
    </svg>
  );
}

/** The word "newworker" alone, as the lockup draws it: the name of our own scope in the bar. */
export function Wordmark({ className = "h-[15px]" }: { className?: string }) {
  return (
    <svg viewBox="0 -723 4838.7 735" aria-hidden="true" className={`w-auto flex-none ${className}`}>
      <g fill="currentColor">
        {WORDMARK.map(([transform, d]) => (
          <path key={transform} transform={transform} d={d} />
        ))}
      </g>
    </svg>
  );
}

/** The look of a button, for a button or a link. "main" is the one action a page asks for. */
export function button(main = false): string {
  const tone = main
    ? "border-paper bg-paper text-night"
    : "border-grey-2 text-paper hover:bg-grey-2";
  return `lbl-plain inline-flex h-7 flex-none cursor-pointer items-center border px-2.5 ${tone}`;
}

/** The name in the browser's tab: "Brains · HQ". Without a name it is "HQ". */
export function useTitle(name?: string, on = true) {
  useEffect(() => {
    // A window over a page leaves the page's title alone.
    if (!on) return;
    document.title = name ? `${name} · HQ` : "HQ";
  }, [name, on]);
}

/** True right after the person moved to another address, until they put the focus somewhere. */
export const Moved = createContext<RefObject<boolean>>({ current: false });

/** The one heading of a page. After a move to another address the focus lands on it. */
export function H1({ className, children }: { className: string; children: ReactNode }) {
  const moved = useContext(Moved);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [moved]);
  return (
    <h1 ref={heading} tabIndex={-1} className={className}>
      {children}
    </h1>
  );
}

/** One quiet line: what an empty page says. */
export function Note({ children, live = false }: { children: ReactNode; live?: boolean }) {
  return (
    <p role={live ? "status" : undefined} className="num leading-normal text-grey-6">
      {children}
    </p>
  );
}

/**
 * The name of an action and its key, shown on hover or keyboard focus of the button it sits in
 * (the button needs the class "group relative"). At rest no key is drawn. `?` lists them all.
 */
export function Tip({
  name,
  keys,
  align = "right",
  above = false,
}: {
  name: string;
  keys?: string;
  align?: "left" | "right";
  /** Over the button, not under it (the icons under an answer). */
  above?: boolean;
}) {
  return (
    <span
      role="tooltip"
      className={`lbl-plain pointer-events-none absolute ${above ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]"} z-30 hidden bg-paper px-[7px] py-[3px] text-night group-hover:block group-focus-visible:block ${align === "right" ? "right-0" : "left-0"}`}
    >
      {keys ? `${name}  ${keys}` : name}
    </span>
  );
}

/** A key, in small mono type, beside the action it does. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="num inline-flex h-[18px] min-w-[18px] items-center justify-center border border-grey-3 px-1 text-grey-5">
      {children}
    </kbd>
  );
}

/**
 * The page middle: at most 1168 px, and from 1600 px its left edge is fixed, so it does not move
 * when the side panel opens (index.css, page-left). Every page puts its content in one.
 */
export const middle = "mx-auto max-w-page wide:mr-auto wide:page-left";

/** A plain page: its name, at most one action, and what it holds. */
export function Page({
  title,
  action,
  wide = false,
  full = false,
  children,
}: {
  title: string;
  action?: ReactNode;
  /** A page of a table: up to 1680 wide, 24 px at the sides, not the 1168 middle. */
  wide?: boolean;
  /** A list page (design/README 11.2): all of the width, 24 px at the sides. */
  full?: boolean;
  children: ReactNode;
}) {
  useTitle(title);
  return (
    <div
      data-middle=""
      className={`${full ? "w-full" : wide ? "mx-auto max-w-[1680px]" : middle} grid gap-gutter px-gutter pt-4 pb-12 desk:pt-gutter`}
    >
      <div className="flex min-h-7 items-end justify-between gap-4">
        <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">{title}</H1>
        {action}
      </div>
      {children}
    </div>
  );
}

/** "4327 bilgi": a number and its word. Turkish keeps the word singular after a number. */
export function Count({ n, word }: { n: number; word: string }) {
  return (
    <span>
      <b className="font-medium text-paper">{n}</b> {word}
    </span>
  );
}
