// One still line under the Ekle panel's header: how full the Brain's storage is (api.md, Phase 6, "Storage").
// Nothing at "ok". No blink and no yellow: yellow is "alive now" or "needs you".

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { storageQuery } from "../api/queries.js";
import { useUpload } from "./useUpload.js";

const GB = 1_000_000_000;

// The last spoken syllable of each digit's word, and of each tens word: sıfır, bir, iki, üç, dört, beş, altı,
// yedi, sekiz, dokuz; on, yirmi, otuz, kırk, elli, altmış, yetmiş, seksen, doksan; yüz.
const LAST_UNIT = ["fır", "bir", "ki", "üç", "dört", "beş", "tı", "di", "kiz", "kuz"] as const;
const LAST_TENS = ["", "on", "mi", "tuz", "kırk", "li", "mış", "miş", "sen", "san"] as const;

/** The last spoken syllable of a whole number from 0 to 100 ("seksen üç" ends in "üç"; 80 in "sen"). */
function lastSyllable(n: number): string {
  if (n === 100) return "yüz";
  return n % 10 === 0 && n > 0 ? (LAST_TENS[n / 10] ?? "") : (LAST_UNIT[n % 10] ?? "");
}

/**
 * The ending after an apostrophe that the possessive takes after a whole percent from 0 to 100: its vowel
 * follows the last vowel of the last spoken syllable (a, ı: ı; e, i: i; o, u: u; ö, ü: ü), and a buffer s
 * comes first when that syllable ends in a vowel (%82'si, %86'sı, %100'ü, %90'ı).
 */
export function percentEnding(n: number): string {
  const syllable = lastSyllable(n);
  const last = syllable.charAt(syllable.length - 1);
  const vowel = [...syllable].reverse().find((ch) => "aıeioöuü".includes(ch)) ?? "ı";
  const ending = ({ a: "ı", ı: "ı", e: "i", i: "i", o: "u", u: "u", ö: "ü", ü: "ü" } as const)[
    vowel as "a"
  ];
  return ("aıeioöuü".includes(last) ? "s" : "") + ending;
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
  const { items, storageRoom } = useUpload(slug);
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
  const left = read ? Math.max(0, read.allowance_bytes - read.used_bytes) : null;
  useEffect(() => {
    storageRoom(left);
  }, [left, storageRoom]);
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
