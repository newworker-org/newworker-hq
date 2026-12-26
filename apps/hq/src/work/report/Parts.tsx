// The end of the report: every source behind its numbers, and how the report was made, with what could not be read.

import type { WorkClaim, WorkReport } from "@hq/contracts";
import { SOURCE_GRADE } from "../case/Evidence.js";
import { count, date, lasted, usd } from "../say.js";
import { W } from "../words.js";

export function SourceList({ claims }: { claims: WorkClaim[] }) {
  if (claims.length === 0) return <p className="text-grey-5">Bu raporda bir bulgu yok.</p>;
  return (
    <ol className="grid gap-2.5">
      {claims.map((claim) => {
        const { source } = claim;
        const word = claim.mark === "sourced" ? W.check[claim.check] : W.mark[claim.mark];
        return (
          <li key={claim.no} className="grid break-inside-avoid grid-cols-[32px_minmax(0,1fr)]">
            <span className="num text-grey-5">{claim.no}</span>
            <span className="min-w-0">
              {source ? (
                <>
                  <span className="text-paper">{source.name}</span>
                  <span className="text-grey-5">
                    {" "}
                    · {source.kind}
                    {source.publishedOn && ` · yayın ${date(source.publishedOn)}`}
                    {source.readOn && ` · okundu ${date(source.readOn)}`}
                    {source.grade && ` · ${source.grade}, ${SOURCE_GRADE[source.grade]}`}
                  </span>
                  {` · ${word}`}
                  <a
                    href={source.address}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="lbl-plain block break-all text-grey-5 underline underline-offset-3 hov:text-paper"
                  >
                    {source.address}
                  </a>
                </>
              ) : (
                <span className="text-grey-6">
                  {word}: {claim.text}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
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
