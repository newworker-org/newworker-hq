// Dosyalar (sheet 13, F1): the Brain's files in VS Code's layout. Left the Gezgin, which the person can widen from 240
// to 480 px (kept in the browser); in the middle only files, and the start page while none is open; on the right a
// section that is closed until it is asked for; at the foot the Sorunlar panel, folded to one line. Folders never fill
// the middle. It reads the tree through files/source.ts.

import { useParams } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useAsked } from "../api/queries.js";
import { useTitle } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Gezgin } from "./Gezgin.js";
import {
  clampSide,
  keepRight,
  keepSide,
  readRight,
  readSide,
  SIDE_MAX,
  SIDE_MIN,
} from "./layout.js";
import { Sorunlar } from "./Sorunlar.js";
import { Start } from "./Start.js";
import { treeQuery } from "./source.js";

const STEP = 16;

export function Files() {
  const { slug } = useParams({ from: "/brains/$slug/files" });
  useTitle("Dosyalar");
  const tree = useAsked(treeQuery(slug)).data;
  const root = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState(readSide);
  const [right, setRight] = useState(readRight);

  // The one inline write of this page: the Gezgin's width, which the person sets and the browser remembers.
  useEffect(() => {
    root.current?.style.setProperty("--files-side", `${side}px`);
  }, [side]);

  const set = (px: number, keep: boolean) => {
    const next = clampSide(px);
    setSide(next);
    if (keep) keepSide(next);
  };

  const drag = (down: React.PointerEvent) => {
    down.preventDefault();
    const start = down.clientX;
    const from = side;
    let last = from;
    const move = (e: PointerEvent) => {
      last = clampSide(from + e.clientX - start);
      setSide(last);
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      keepSide(last);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  };

  const key = (e: React.KeyboardEvent) => {
    const to =
      e.key === "ArrowLeft"
        ? side - STEP
        : e.key === "ArrowRight"
          ? side + STEP
          : e.key === "Home"
            ? SIDE_MIN
            : e.key === "End"
              ? SIDE_MAX
              : null;
    if (to === null) return;
    e.preventDefault();
    set(to, true);
  };

  const total = tree === undefined ? undefined : tree.folder;

  return (
    <div ref={root} data-part="files" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1">
        <aside
          aria-label="Gezgin bölmesi"
          className="flex min-h-0 w-(--files-side) flex-none flex-col border-r border-grey-2 bg-grey-1"
        >
          <Gezgin tree={tree} />
        </aside>
        {/* biome-ignore lint/a11y/useSemanticElements: a draggable separator is not an <hr> */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Gezgin genişliği"
          aria-valuemin={SIDE_MIN}
          aria-valuemax={SIDE_MAX}
          aria-valuenow={side}
          tabIndex={0}
          onPointerDown={drag}
          onKeyDown={key}
          className="-ml-px w-1 flex-none cursor-col-resize outline-none hover:bg-grey-3 focus-visible:bg-grey-3 focus-visible:outline-2 focus-visible:outline-paper"
        />
        <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Dosya">
          <div className="flex h-8 flex-none items-center justify-end gap-2 border-b border-grey-2 px-3">
            <Button
              kind="quiet"
              size="S"
              label="Yan bölme"
              pressed={right}
              onPress={() => {
                setRight(!right);
                keepRight(!right);
              }}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            <Start total={total} />
          </div>
        </section>
        {right && (
          <aside
            aria-label="Yan bölme"
            className="w-80 flex-none overflow-auto border-l border-grey-2 bg-grey-1 p-3"
          >
            <p className="text-grey-5">Bir dosya açın; bilgileri burada görünür.</p>
          </aside>
        )}
      </div>
      <Sorunlar tree={tree} count={total?.faults ?? 0} />
    </div>
  );
}
