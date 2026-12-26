// The end of the report: every source behind its numbers, and how the report was made, with what could not be read.

import type { WorkClaim, WorkReport } from "@hq/contracts";
import { SOURCE_GRADE } from "../case/Evidence.js";
import { count, date, lasted, usd } from "../say.js";
import { W } from "../words.js";

/** The word of a claim's check, said only where the check did not confirm it. */
const unsure = (claim: WorkClaim) =>
  claim.mark !== "sourced"
    ? W.mark[claim.mark]
    : claim.check === "holds"
      ? null
      : W.check[claim.check];

/** One entry a page: a page that carries several findings stands once, with their numbers. */
export function SourceList({ claims }: { claims: WorkClaim[] }) {
  if (claims.length === 0) return <p className="text-grey-5">Bu raporda bir bulgu yok.</p>;
  const pages = new Map<string, WorkClaim[]>();
  for (const claim of claims)
    if (claim.source)
      pages.set(claim.source.address, [...(pages.get(claim.source.address) ?? []), claim]);
  const bare = claims.filter((claim) => !claim.source);
  const sourced = claims.filter((claim) => claim.mark === "sourced");
  const held = sourced.filter((claim) => claim.check === "holds").length;
  return (
    <div className="grid gap-4">
      <p className="text-grey-5">
        Kaynaklı bulgu: {count(sourced.length)}, denetimde doğrulanan: {count(held)}, sayfa:{" "}
        {count(pages.size)}.
      </p>
      <ol className="grid gap-2.5">
        {[...pages.values()].map((found) => {
          const source = found[0]?.source as NonNullable<WorkClaim["source"]>;
          const doubts = found.flatMap((claim) => {
            const word = unsure(claim);
            return word ? [`${claim.no}: ${word}`] : [];
          });
          return (
            <li key={source.address} className="grid break-inside-avoid gap-0.5">
              <span>
                <span className="text-paper">{source.name}</span>
                <span className="text-grey-5">
                  {" "}
                  · {source.kind}
                  {source.publishedOn && ` · yayın ${date(source.publishedOn)}`}
                  {source.readOn && ` · okundu ${date(source.readOn)}`}
                  {source.grade && ` · ${source.grade}, ${SOURCE_GRADE[source.grade]}`}
                </span>
              </span>
              <span className="lbl-plain text-grey-5">
                Bulgu {found.map((claim) => claim.no).join(", ")}
                {doubts.length > 0 && ` · ${doubts.join(" · ")}`}
              </span>
              <a
                href={source.address}
                target="_blank"
                rel="noreferrer noopener"
                className="lbl-plain block break-all text-grey-5 underline underline-offset-3 hov:text-paper"
              >
                {source.address}
              </a>
            </li>
          );
        })}
      </ol>
      {bare.length > 0 && (
        <ul className="grid gap-1.5 border-t border-grey-2 pt-3">
          {bare.map((claim) => (
            <li key={claim.no} className="grid grid-cols-[32px_minmax(0,1fr)] text-grey-6">
              <span className="num text-grey-5">{claim.no}</span>
              <span>
                {unsure(claim) ?? W.check.holds}: {claim.text}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Method({ method }: { method: WorkReport["method"] }) {
  const rows: [string, string][] = [
    ["Sorulan soru", count(method.questions)],
    ["Yanıtlanan", count(method.answered)],
    ["Okunan sayfa", count(method.pagesRead)],
    ["Açılamayan ya da izin vermeyen sayfa", count(method.pagesShut)],
    ["Yazılan bulgu", count(method.claims)],
    ["Denetimde doğrulanan", count(method.held)],
    ["Maliyet", usd(method.costUsd)],
    ["Süre", lasted(method.ms)],
  ];
  return (
    <>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6">
        {rows.map(([name, value]) => (
          <div
            key={name}
            className="col-span-2 grid grid-cols-subgrid border-b border-grey-2 py-1.5"
          >
            <dt className="text-grey-6">{name}</dt>
            <dd className="text-right text-paper tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-grey-5">
        Bu rapor yalnız açık sayfalara dayanır. Açılamayan sayfalarda ne yazdığı bilinmiyor. “Yorum”
        diye işaretlenen cümleler ekibin kendi okumasıdır, bir kaynağa dayanmaz.
      </p>
    </>
  );
}
