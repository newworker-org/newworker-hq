// Parts of the report: what the team proposes, and the end: every source behind its numbers, and how the report was
// made, with what could not be read.

import type { WorkClaim, WorkReport } from "@hq/contracts";
import type { ReactNode } from "react";
import { Cites, GRADES, SOURCE_GRADE } from "../case/Evidence.js";
import { count, date, lasted, usd } from "../say.js";
import { W } from "../words.js";
import type { Clash } from "./clash.js";

type Proposed = NonNullable<WorkReport["advice"]>;
type Clear<T> = { [K in keyof T]-?: NonNullable<T[K]> };

/** Whether the advice holds anything to read. A file nobody advised on has no such part. */
export const says = (advice: WorkReport["advice"]): advice is Proposed =>
  !!advice &&
  !!(
    advice.service ||
    advice.contact ||
    advice.opening ||
    advice.steps?.length ||
    advice.budget ||
    advice.today ||
    advice.ideas?.length ||
    advice.refused?.length
  );

/** A name at the left, its words at the right. On a phone one under the other. */
function Said({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div data-cols="" className="grid grid-cols-[152px_minmax(0,1fr)] gap-x-4 max-rail:grid-cols-1">
      <dt className="text-grey-5">{name}</dt>
      <dd className="text-paper">{children}</dd>
    </div>
  );
}

/** Under a part of the report: a smaller head and what belongs to it. */
function Under({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid gap-2.5">
      <h3 className="break-after-avoid font-medium text-paper">{name}</h3>
      {children}
    </div>
  );
}

/** What to propose, to whom, with which first sentence and what to do now. The ideas that fell stand last. */
export function Advice({ advice }: { advice: Proposed }) {
  const { service, contact, opening, budget, today, steps = [] } = advice;
  const { ideas = [], refused = [] } = advice as Clear<Proposed>;
  return (
    <>
      {service && <p className="text-lead text-paper">{service}</p>}
      {(contact || opening) && (
        <dl className="grid gap-2.5">
          {contact && (
            <Said name="Kiminle">
              {contact.name}, {contact.title}
              <Cites claims={contact.claims} />
            </Said>
          )}
          {opening && <Said name="İlk cümle">{opening}</Said>}
        </dl>
      )}
      {steps.length > 0 && (
        <Under name="Sıradaki adımlar">
          <Compared
            table={{
              head: ["Ne yapılacak", "Kim", "Ne zaman"],
              rows: steps.map((step) => [
                step.what,
                step.who ?? "Belli değil",
                step.when ?? "Belli değil",
              ]),
            }}
          />
        </Under>
      )}
      {(budget || today) && (
        <dl className="grid gap-2.5">
          {budget && (
            <Said name="Bütçe izi">
              {budget.text}
              <Cites claims={budget.claims} />
            </Said>
          )}
          {today && (
            <Said name="Bugün kiminle çalışıyor">
              {today.text}
              <Cites claims={today.claims} />
            </Said>
          )}
        </dl>
      )}
      {ideas.length > 0 && (
        <Under name="Önerilen fikirler">
          <ol className="grid gap-4">
            {ideas.map((idea) => (
              <li key={idea.text} className="grid break-inside-avoid gap-1">
                <p className="text-paper">
                  {idea.text}
                  {idea.service && <span className="text-grey-5"> · {idea.service}</span>}
                </p>
                <p>
                  <span className="text-grey-5">Neden: </span>
                  {idea.because}
                  <Cites claims={idea.claims} />
                </p>
                {idea.couldBreak && (
                  <p>
                    <span className="text-grey-5">Ne bozabilir: </span>
                    {idea.couldBreak}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </Under>
      )}
      {refused.length > 0 && (
        <Under name="Elenen fikirler">
          <ul className="grid gap-2.5">
            {refused.map((idea) => (
              <li key={idea.text} className="break-inside-avoid">
                {idea.text}
                <span className="text-grey-5"> · {idea.why}</span>
                <Cites claims={idea.claims} />
              </li>
            ))}
          </ul>
        </Under>
      )}
    </>
  );
}

/** Words that stand apart from the findings around them: an objection, what it means for the reader. */
export function Apart({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid break-before-avoid break-inside-avoid gap-1 border-l-2 border-grey-4 pl-4">
      <h3 className="font-normal text-grey-5">{name}</h3>
      <div className="text-paper">{children}</div>
    </div>
  );
}

/** Under a line that another finding contradicts: which one, and what it says. */
export function Clashes({ of }: { of: Clash[] }) {
  return of.map(({ no, other }) => (
    <span key={`${no}.${other.no}`} className="block pl-4 text-grey-6">
      Bulgu {no} ile bulgu {other.no} çelişiyor. Bulgu {other.no}: “{other.text}”
      <Cites claims={[other.no]} />
    </span>
  ));
}

/** A table of the file. A column "Kaynak" holds claim numbers: they open like every other. */
export function Compared({ table }: { table: { head: string[]; rows: string[][] } }) {
  return (
    <div data-table="" className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-grey-3">
            {table.head.map((head) => (
              <th key={head} scope="col" className="lbl-plain py-2 pr-4 font-normal text-grey-5">
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.join()} className="break-inside-avoid border-b border-grey-2 align-top">
              {row.map((cell, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a cell is known by its column.
                <td key={i} className="py-2 pr-4">
                  {table.head[i] === W.source && /^[\d\s,]+$/.test(cell) ? (
                    <Cites claims={cell.split(/[\s,]+/).map(Number)} />
                  ) : (
                    cell
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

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
        {count(pages.size)}. Harf, kaynağın gücünü söyler: {GRADES}.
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
                  {source.grade &&
                    ` · ${source.grade}, ${SOURCE_GRADE[source.grade].toLocaleLowerCase("tr")}`}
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
            <li
              key={claim.no}
              data-cols=""
              className="grid break-inside-avoid grid-cols-[32px_minmax(0,1fr)] text-grey-6"
            >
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
      <dl data-cols="" className="grid break-inside-avoid grid-cols-[minmax(0,1fr)_auto] gap-x-6">
        {rows.map(([name, value]) => (
          <div
            key={name}
            data-cols=""
            className="col-span-2 grid grid-cols-subgrid border-b border-grey-2 py-1.5"
          >
            <dt className="text-grey-6">{name}</dt>
            <dd className="text-right text-paper tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="break-before-avoid text-grey-5">
        Bu rapor yalnız açık sayfalara dayanır. Açılamayan sayfalarda ne yazdığı bilinmiyor. “Yorum”
        diye işaretlenen cümleler ekibin kendi okumasıdır, bir kaynağa dayanmaz.
      </p>
    </>
  );
}
