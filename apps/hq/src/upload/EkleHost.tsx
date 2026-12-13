// The frame's one Ekle host: the drop layer over any page, and Ekle at the HQ (no Brain open), where the
// window starts with a picker. On a Brain's page the page itself holds the window (places/Brain.tsx); the
// host only opens it and hands it the dropped files.

import { isClosedLife } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { brainsQuery } from "../api/queries.js";
import { useVerb } from "../shell/keyboard.js";
import { colourOf } from "../ui/parts/Swatch.js";
import type { WinPickBrain } from "../ui/parts/Window.js";
import { fromDrop, type Picked } from "./collect.js";
import { DropLayer } from "./EkleParts.js";
import { type EkleHq, EkleWindow } from "./EkleWindow.js";
import { openEkle } from "./ekleWindow.js";
import { useUpload, useUploadStore } from "./useUpload.js";

/** Files are in the drag, and it is not over a field that takes a drop of its own. */
const carries = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
const ownDrop = (e: Event) =>
  e.target instanceof Element &&
  e.target.closest("input, textarea, [contenteditable='true']") !== null;

type PickBrain = WinPickBrain & { slug: string };

function AtHq({
  open,
  brains,
  stash,
  setStash,
  picked,
  setPicked,
  onClose,
}: {
  open: boolean;
  brains: PickBrain[];
  stash: { picked: Picked[]; hidden: number };
  setStash: (s: { picked: Picked[]; hidden: number }) => void;
  picked: string | null;
  setPicked: (id: string | null) => void;
  onClose: () => void;
}) {
  const store = useUploadStore();
  const slug = brains.find((b) => b.id === picked)?.slug ?? "";
  const upload = useUpload(slug);
  const pick = useCallback(
    (id: string) => {
      const next = brains.find((b) => b.id === id);
      if (!next) return;
      if (slug !== "" && slug !== next.slug) store.cancel(slug);
      setPicked(id);
      if (stash.picked.length > 0) {
        void store.plan(next.slug, stash.picked, stash.hidden);
        setStash({ picked: [], hidden: 0 });
      }
    },
    [brains, slug, store, stash, setPicked, setStash],
  );
  const hq: EkleHq = {
    brains,
    picked,
    onPick: pick,
    stash: stash.picked,
    hidden: stash.hidden,
    onStash: (p, h) => setStash({ picked: p, hidden: h }),
  };
  return (
    <EkleWindow
      upload={upload}
      name={brains.find((b) => b.id === picked)?.name ?? ""}
      slug={slug}
      open={open}
      hq={hq}
      onClose={() => {
        onClose();
        setPicked(null);
        setStash({ picked: [], hidden: 0 });
      }}
      onFold={onClose}
    />
  );
}

export function EkleHost() {
  const here = useRouterState({
    select: (s) => /^\/brains\/([^/]+)/.exec(s.location.pathname)?.[1] ?? null,
  });
  const slugHere = here === null ? null : decodeURIComponent(here);
  const all = useQuery(brainsQuery).data?.brains ?? [];
  const store = useUploadStore();
  const [dragging, setDragging] = useState(false);
  const [hqOpen, setHqOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [stash, setStash] = useState<{ picked: Picked[]; hidden: number }>({
    picked: [],
    hidden: 0,
  });
  const open = useMemo(() => all.filter((b) => !isClosedLife(b.life)), [all]);
  const brains: PickBrain[] = open.map((b) => ({
    id: b.id,
    slug: b.slug,
    name: b.name,
    colour: colourOf(b.slug),
  }));
  useVerb("add", () => setHqOpen(true), slugHere === null);
  // Leaving the HQ for a Brain (or back) puts the HQ's window away.
  useEffect(() => {
    if (slugHere !== null) setHqOpen(false);
  }, [slugHere]);

  const latest = useRef({ slugHere, open, hqOpen, picked, brains, store });
  latest.current = { slugHere, open, hqOpen, picked, brains, store };
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!carries(e)) return;
      depth += 1;
      setDragging(!ownDrop(e));
    };
    const over = (e: DragEvent) => {
      if (!carries(e) || ownDrop(e)) return;
      e.preventDefault();
    };
    const leave = (e: DragEvent) => {
      if (!carries(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!carries(e) || ownDrop(e) || !e.dataTransfer) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const now = latest.current;
      void fromDrop(e.dataTransfer).then((found) => {
        const target = now.slugHere ?? now.brains.find((b) => b.id === now.picked)?.slug ?? null;
        if (now.slugHere !== null) {
          const there = now.open.find((b) => b.slug === now.slugHere);
          if (!there) return;
          openEkle(now.slugHere);
          void now.store.plan(now.slugHere, found.picked, found.hidden);
        } else if (target !== null) {
          void now.store.plan(target, found.picked, found.hidden);
          setHqOpen(true);
        } else {
          setStash({ picked: found.picked, hidden: found.hidden });
          setHqOpen(true);
        }
      });
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  const target = brains.find((b) => (slugHere !== null ? b.slug === slugHere : b.id === picked));
  const canDrop = slugHere === null || target !== undefined;
  return (
    <>
      {dragging && canDrop && (
        <DropLayer brain={target ? { name: target.name, colour: target.colour } : null} />
      )}
      {slugHere === null && (
        <AtHq
          open={hqOpen}
          brains={brains}
          stash={stash}
          setStash={setStash}
          picked={picked}
          setPicked={setPicked}
          onClose={() => setHqOpen(false)}
        />
      )}
    </>
  );
}
