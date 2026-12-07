// True once the element has been on the screen. Where the browser has no way to tell (an old one), it counts as seen.

import { useEffect, useRef, useState } from "react";

export function useInView<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const node = ref.current;
    if (seen || node === null) return;
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setSeen(true);
        watch.disconnect();
      }
    });
    watch.observe(node);
    return () => watch.disconnect();
  }, [seen]);
  return [ref, seen];
}
