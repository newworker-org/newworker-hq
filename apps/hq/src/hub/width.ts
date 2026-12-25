import { useLayoutEffect, useRef, useState } from "react";

/** The width of the element the ref is on, for what is drawn as SVG over it. 900 until it is known. */
export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const read = () => setWidth((was) => (el.clientWidth > 0 ? el.clientWidth : was));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width] as const;
}
