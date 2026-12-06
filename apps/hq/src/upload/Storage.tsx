// One still line under the Ekle panel's header: how full the Brain's storage is (api.md, Phase 6, "Storage").
// Nothing at "ok". No blink and no yellow: yellow is "alive now" or "needs you".

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { storageQuery } from "../api/queries.js";
import { useUpload } from "./useUpload.js";

const GB = 1_000_000_000;

/** The ending the Turkish suffix takes after a whole number below 100 said aloud ("seksen üç" ends in ü). */
export function percentEnding(n: number): "i" | "ı" | "u" | "ü" {
  if (n % 10 === 0) return Math.floor(n / 10) % 10 === 9 ? "ı" : "i"; // doksan, seksen (and the rest)
  return ({ 1: "i", 2: "i", 3: "ü", 4: "ü", 5: "i", 6: "ı", 7: "i", 8: "i", 9: "u" } as const)[
    (n % 10) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
  ];
}

/** "Depolama alanının %83'ü dolu (41,6 / 50 GB)." The percent is the whole part, rounded down. */
export function warnLine(usedBytes: number, allowanceBytes: number): string {
  const p = Math.floor((usedBytes / allowanceBytes) * 100);
  const used = (usedBytes / GB).toLocaleString("tr-TR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const all = (allowanceBytes / GB).toLocaleString("tr-TR");
  return `Depolama alanının %${p.toLocaleString("tr-TR")}'${percentEnding(p)} dolu (${used} / ${all} GB).`;
}

export function Storage({ slug }: { slug: string }) {
  const queries = useQueryClient();
  const asked = useQuery(storageQuery(slug));
  const { items } = useUpload(slug);
  // The first file of a drop the Brain refuses for storage: ask again once, so the line is true.
  const told = useRef(new Set<string>());
  const refusedKey = [
    ...new Set(items.filter((i) => i.phase === "refused" && i.why === "full").map((i) => i.batch)),
  ].join(",");
  useEffect(() => {
    for (const batch of refusedKey === "" ? [] : refusedKey.split(",")) {
      if (told.current.has(batch)) continue;
      told.current.add(batch);
      void queries.invalidateQueries({ queryKey: storageQuery(slug).queryKey });
    }
  }, [refusedKey, queries, slug]);
  const read = asked.data;
  if (!read || read.level === "ok") return null;
  return (
    <div role="status" className="border-b border-grey-2 px-3 py-2 text-[12px] text-grey-6">
      {read.level === "warn" ? (
        <p>{warnLine(read.used_bytes, read.allowance_bytes)}</p>
      ) : (
        <>
          <p>
            Depolama alanı doldu ({(read.allowance_bytes / GB).toLocaleString("tr-TR")} GB). Yeni
            dosya eklenemez.
          </p>
          <p className="pt-1 text-grey-5">Kaldırılan dosyalar da yer tutmaya devam eder.</p>
        </>
      )}
    </div>
  );
}
