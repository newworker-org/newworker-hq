// Parts of the report: what the team proposes, and the end: every source behind its numbers, and how the report was
// made, with what could not be read.

import type { WorkClaim, WorkReport } from "@hq/contracts";
import { Cites, SOURCE_GRADE } from "../case/Evidence.js";
import { count, date, lasted, usd } from "../say.js";
import { W } from "../words.js";

type Proposed = NonNullable<WorkReport["advice"]>;

/** Whether the advice holds anything to read. A file nobody advised on has no such part. */
export const says = (advice: WorkReport["advice"]): advice is Proposed =>
  !!advice &&
  !!(
    advice.service ||
    advice.contact ||
    advice.opening ||
    advice.ideas?.length ||
    advice.refused?.length
  );

/** What to propose, to whom and with which first sentence. The ideas that fell stand below, each with its reason. */
export function Advice({ advice }: { advice: Proposed }) {
  const { service, contact, opening, ideas = [], refused = [] } = advice;
  return (
    <>
      <div className="grid gap-2.5 text-lead">
        {service && <p className="text-paper">{service}</p>}
        {contact && (
          <p>
            <span className="text-grey-5">Kiminle: </span>
            {contact.name}, {contact.title}
            <Cites claims={contact.claims} />
          </p>
        )}
        {opening && (
          <p>
            <span className="text-grey-5">İlk cümle: </span>
            {opening}
          </p>
        )}
      </div>
      {ideas.length > 0 && (
        <ol className="grid gap-4">
          {ideas.map((idea) => (
            <li key={idea.text} className="grid break-inside-avoid gap-1">
              <p className="text-paper">
                {idea.text}
                {idea.service && <span className="text-grey-5"> · {idea.service}</span>}
              </p>
              <p>
                {idea.because}
                <Cites claims={idea.claims} />
              </p>
              {idea.couldBreak && (
                <p>
                  <span className="text-grey-5">Neden tutmayabilir: </span>
                  {idea.couldBreak}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
      {refused.length > 0 && (
        <div className="grid gap-2.5">
          <h3 className="text-grey-5">Elenen fikirler</h3>
          <ul className="grid gap-2.5">
            {refused.map((idea) => (
              <li key={idea.text} className="break-inside-avoid">
                {idea.text}
                <span className="text-grey-5"> {idea.why}</span>
                <Cites claims={idea.claims} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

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
