// The small parts every page is made of. Sizes and colours come from src/index.css.

import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
} from "react";

/** The logo: the square mark with a yellow square in its top-right corner (design/README.md). */
export function Mark({
  className = "size-[17px]",
  plain = false,
}: {
  className?: string;
  /** Paper only, no yellow square: the mark inside the frame's controls (frame.md C16). */
  plain?: boolean;
}) {
  return (
    <svg viewBox="0 0 15 15" aria-hidden="true" className={`flex-none ${className}`}>
      <path d="M0 0H9V6H15V15H0Z" fill="currentColor" />
      {!plain && <rect x="10" width="5" height="5" className="fill-yellow" />}
    </svg>
  );
}

/** The look of a button, for a button or a link. "main" is the one action a page asks for. */
export function button(main = false): string {
  const tone = main
    ? "border-paper bg-paper text-night"
    : "border-grey-2 text-paper hover:bg-grey-2";
  return `lbl inline-flex h-7 flex-none cursor-pointer items-center border px-2.5 ${tone}`;
}

/** A place link in a bar: a label, and lit with a line under it where you are. */
export const placeLink =
  "lbl flex h-7 flex-none items-center border-y-2 border-transparent text-grey-5 -outline-offset-2 hover:text-paper aria-[current=page]:border-b-paper aria-[current=page]:text-paper";

/** The name in the browser's tab: "Brains · HQ". Without a name it is "HQ". */
export function useTitle(name?: string) {
  useEffect(() => {
    document.title = name ? `${name} · HQ` : "HQ";
  }, [name]);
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
      className={`lbl pointer-events-none absolute ${above ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]"} z-30 hidden bg-paper px-[7px] py-[3px] text-night group-hover:block group-focus-visible:block ${align === "right" ? "right-0" : "left-0"}`}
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
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  useTitle(title);
  return (
    <div data-middle="" className={`${middle} grid gap-gutter px-gutter pt-4 pb-12 desk:pt-gutter`}>
      <div className="flex min-h-7 items-end justify-between gap-4">
        <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">{title}</H1>
        {action}
      </div>
      {children}
    </div>
  );
}

/** "3 claims", "1 gap". */
/** "4327 bilgi": a number and its word. Turkish keeps the word singular after a number. */
export function Count({ n, word }: { n: number; word: string }) {
  return (
    <span>
      <b className="font-medium text-paper">{n}</b> {word}
    </span>
  );
}
