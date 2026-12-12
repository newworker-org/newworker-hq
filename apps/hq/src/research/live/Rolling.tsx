// A figure that grows rolls from the old number to the new in 180 ms (design 1, parts 10.3 and 10.6). With less
// motion asked for, or a figure that goes down, it changes in place. Nothing moves while the figure stays.

import { useEffect, useRef, useState } from "react";

export const ROLL_MS = 180;

const still = () =>
  typeof window === "undefined" ||
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

export function useRolling(value: number, ms = ROLL_MS): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    from.current = value;
    if (value <= start || still()) {
      setShown(value);
      return;
    }
    let frame = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      setShown(Math.round(start + (value - start) * k));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, ms]);
  return shown;
}

export function Rolling({ value }: { value: number }) {
  return <>{useRolling(value).toLocaleString("tr-TR")}</>;
}
