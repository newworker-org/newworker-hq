// The two marks of a loading part (design/README.md 11.3): the 1 px line drawn once along its
// bottom edge, and after 10 s one line that says what it waits for. Neither moves the layout:
// both stand over the part's own edge, not beside it.

export function LoadLine({ dark = false }: { dark?: boolean }) {
  return (
    <i
      aria-hidden="true"
      className={`draw-line pointer-events-none absolute right-0 bottom-0 left-0 h-px ${dark ? "bg-night" : "bg-paper"}`}
    />
  );
}

/** "Sunucu bekleniyor": under the part, over whatever is below it (it grows over its neighbours). */
export function WaitLine({ children }: { children: string }) {
  return (
    <span
      role="status"
      className="num pointer-events-none absolute top-[calc(100%+4px)] left-0 whitespace-nowrap text-grey-5"
    >
      {children}
    </span>
  );
}

/** One grey-6 sentence under a part in error: what went wrong, what to do. */
export function ErrorLine({ children }: { children: string }) {
  return (
    <span
      role="alert"
      className="num pointer-events-none absolute top-[calc(100%+4px)] left-0 whitespace-nowrap text-grey-6"
    >
      {children}
    </span>
  );
}
