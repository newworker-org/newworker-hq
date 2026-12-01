// The small parts every page is made of. Sizes and colours come from src/index.css.

import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Asked } from "../api/queries.js";

/** The logo: the square mark with a yellow square in its top-right corner (design/README.md). */
export function Mark({ className = "size-[17px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 15 15" aria-hidden="true" className={`flex-none ${className}`}>
      <path d="M0 0H9V6H15V15H0Z" fill="currentColor" />
      <rect x="10" width="5" height="5" className="fill-yellow" />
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

/** Says "Loading." once the wait is long enough to notice. Before that, nothing. */
export function Waiting() {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), 400);
    return () => clearTimeout(timer);
  }, []);
  return <Note live>{long && "Loading."}</Note>;
}

/** What a failed ask says, in the same words everywhere. */
export function failureLine(asked: Pick<Asked<unknown>, "code" | "asking">): string {
  if (asked.asking) return "Asking again.";
  return asked.code === "offline" ? "You are offline." : "The HQ did not answer.";
}

/** "Try again" stays where it is, with the focus, while the page asks again. */
export function TryAgain({ asked }: { asked: Pick<Asked<unknown>, "asking" | "again"> }) {
  return (
    <button
      type="button"
      className={button()}
      aria-disabled={asked.asking}
      onClick={() => asked.asking || asked.again()}
    >
      TRY AGAIN
    </button>
  );
}

/**
 * What a page shows while it has no answer: a wait, or the failure with "Try again".
 * "Not signed in" shows nothing: the gate is switching to the sign-in screen.
 */
export function Unready({ asked }: { asked: Asked<unknown> }) {
  if (asked.code === "not_signed_in") return null;
  if (asked.code === null) return <Waiting />;
  return (
    <div className="grid justify-items-start gap-3">
      <Note live>{failureLine(asked)}</Note>
      <TryAgain asked={asked} />
    </div>
  );
}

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
    <div className="mx-auto grid max-w-[calc(1180px+2*var(--spacing-gutter))] gap-gutter px-gutter pt-4 pb-12 desk:pt-gutter">
      <div className="flex min-h-7 items-end justify-between gap-4">
        <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">{title}</H1>
        {action}
      </div>
      {children}
    </div>
  );
}

/** "3 claims", "1 gap". */
export function Count({ n, one }: { n: number; one: string }) {
  return (
    <span>
      <b className="font-medium text-paper">{n}</b> {n === 1 ? one : `${one}s`}
    </span>
  );
}
