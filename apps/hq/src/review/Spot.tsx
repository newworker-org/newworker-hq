// "Kontrol örneği" (R9): one folded line. Opened, it reads the spot checks of this drop (at most ten) and each is
// decided with B8B's own line and form (Doğru, Yanlış). Only this drop's numbers: the Brain's own accuracy has no read.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { queueQuery } from "../api/queries.js";
import { Failed, Loading } from "../ui/states.js";
import { Item, LEAVE_MS } from "../waiting/Item.js";
import { type Counts, n as count } from "./counts.js";
import { W } from "./words.js";

export const SPOT_MAX = 10;

export function Spot({
  slug,
  madeAt,
  counts,
  batchKey,
}: {
  slug: string;
  madeAt: string;
  counts: Counts;
  batchKey: readonly unknown[];
}) {
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const read = useQuery({
    ...queueQuery({ brain: slug, kind: "score", limit: 50 }),
    enabled: open,
  });
  const spot = count(counts, "spot");
  if (spot === 0) return null;
  const right = count(counts, "spot:right");
  const wrong = count(counts, "spot:wrong");
  const since = new Date(madeAt).getTime();
  const lines = (read.data?.items ?? [])
    .filter((l) => new Date(l.created_at).getTime() >= since && !gone.has(l.id))
    .slice(0, SPOT_MAX);
  const opened = pinned ?? hot;
  return (
    <section aria-label={W.spot(spot, right + wrong)} className="grid gap-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="w-fit max-w-full cursor-pointer text-left text-grey-6 hover:text-paper"
      >
        {W.spot(spot, right + wrong)}
        {right + wrong > 0 && `, ${W.spotResult(right, wrong)}`}
      </button>
      {open &&
        (read.isError ? (
          <Failed what="Kontrol örnekleri okunamadı." onRetry={() => void read.refetch()} />
        ) : read.isPending ? (
          <Loading />
        ) : lines.length === 0 ? (
          <p className="text-grey-6">{W.spotNone}</p>
        ) : (
          <ul aria-label="Kontrol örnekleri" className="border-b border-grey-2">
            {lines.map((line) => (
              <Item
                key={line.id}
                line={line}
                open={opened === line.id}
                dim={opened !== null && opened !== line.id}
                leaving={leaving.has(line.id)}
                onPoint={setHot}
                onPin={setPinned}
                onGone={(id) => {
                  setLeaving((s) => new Set([...s, id]));
                  setPinned(null);
                  setHot(null);
                  timers.current.push(
                    setTimeout(() => {
                      setGone((g) => new Set([...g, id]));
                      setLeaving((s) => new Set([...s].filter((x) => x !== id)));
                      void queries.invalidateQueries({ queryKey: ["queue"] });
                      void queries.invalidateQueries({ queryKey: ["brains", slug] });
                      void queries.invalidateQueries({ queryKey: batchKey });
                    }, LEAVE_MS),
                  );
                }}
              />
            ))}
          </ul>
        ))}
    </section>
  );
}
