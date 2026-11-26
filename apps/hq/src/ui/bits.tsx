// The small parts every page is made of. Sizes and colours come from src/index.css.

import type { ReactNode } from "react";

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
  const tone = main ? "border-text bg-text text-ground" : "border-line text-text hover:bg-hover";
  return `lbl inline-flex h-7 flex-none cursor-pointer items-center border px-2.5 ${tone}`;
}

/** A place link in a bar: faint, and lit with a line under it where you are. */
export const placeLink =
  "lbl flex h-7 flex-none items-center border-y-2 border-transparent text-faint -outline-offset-1 hover:text-text aria-[current=page]:border-b-text aria-[current=page]:text-text";

/** One quiet line: what an empty page says. */
export function Note({ children }: { children: ReactNode }) {
  return <p className="num leading-normal text-quiet">{children}</p>;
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
  return (
    <div className="mx-auto grid max-w-[calc(1180px+2*var(--spacing-gutter))] gap-gutter px-gutter pt-4 pb-12 desk:pt-gutter">
      <div className="flex min-h-7 items-end justify-between gap-4">
        <h1 className="text-title leading-[1.1] font-bold tracking-[-0.01em]">{title}</h1>
        {action}
      </div>
      {children}
    </div>
  );
}

/** The access service gave no usable answer. Said the same way everywhere. */
export function NoAnswer({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="grid justify-items-start gap-3">
      <Note>The HQ did not answer.</Note>
      <button type="button" className={button()} onClick={onRetry}>
        TRY AGAIN
      </button>
    </div>
  );
}

/** "3 claims", "1 gap". */
export function Count({ n, one }: { n: number; one: string }) {
  return (
    <span>
      <b className="font-medium text-text">{n}</b> {n === 1 ? one : `${one}s`}
    </span>
  );
}
