// The report sheet (reports-proposal, "The sheet"): head, bottom line, figures, connected readings, blocks,
// sources, and sometimes "Ne değişti" and "Bizim görüşümüz". The same frame for every report.
// It takes a body as a prop and reads nothing: a press on a source chip calls `onClaims`.

import { type ReactNode, useMemo } from "react";
import { ProcessLine } from "../../ui/parts/ProcessLine.js";
import { BlockView, blockFits } from "./blocks/index.js";
import { Chips, Cite, CitedContext } from "./Chips.js";
import type { Line, ReportSheet, SheetMeta } from "./types.js";
import { STYLE_NAMES, TOPIC_NAMES, WORDS } from "./words.js";

/** Every fact the sheet names, in the order a reader meets it: its number is its place in this list. */
export function claimOrder(body: ReportSheet): string[] {
  const seen = new Set<string>();
  const take = (claims: readonly string[]) => {
    for (const id of claims) seen.add(id);
  };
  const lines = (list: readonly Line[] = []) => {
    for (const line of list) take(line.claims);
  };
  lines([body.headline]);
  lines(body.under);
  for (const figure of body.figures) take(figure.claims);
  for (const reading of body.readings) take(reading.claims);
  lines(body.changed);
  for (const block of body.blocks.filter(blockFits)) {
    take(block.title.claims);
    if (block.kind === "quote") take(block.data.claims);
  }
  lines(body.view?.lines);
  lines(body.view?.next);
  return [...seen];
}

const label = "num text-grey-5";
const COLUMNS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
  5: "grid-cols-5",
};

function Figures({ body }: { body: ReportSheet }) {
  const list = body.figures.slice(0, 5);
  if (list.length === 0) return null;
  return (
    <ul
      aria-label="Sayılar"
      className={`grid border-t border-grey-2 ${COLUMNS[list.length] ?? "grid-cols-5"}`}
    >
      {list.map((figure) => (
        <li key={figure.key} className="border-r border-grey-2 px-6 pt-4 pb-4.5 last:border-r-0">
          <p
            className={`text-title font-medium leading-tight ${figure.value === null ? "text-grey-5" : ""}`}
          >
            {figure.value ?? WORDS.dash}
            {figure.value !== null && figure.unit && (
              <span className="ms-1 text-lead text-grey-5">{figure.unit}</span>
            )}
          </p>
          <p className="mt-1 text-grey-5">
            {figure.label}
            <Chips claims={figure.claims} />
          </p>
          {figure.value !== null && figure.date && <p className={label}>{figure.date}</p>}
        </li>
      ))}
    </ul>
  );
}

function Readings({ body }: { body: ReportSheet }) {
  if (body.readings.length === 0) return null;
  return (
    <section aria-labelledby="sheet-readings" className="border-t border-grey-2 px-6 py-5">
      <h3 id="sheet-readings" className="lbl mb-4 text-grey-5">
        {WORDS.readings}
      </h3>
      <ul className="grid gap-x-8 gap-y-6 @min-[1000px]:grid-cols-3">
        {body.readings.slice(0, 3).map((reading) => (
          <li key={reading.text} className="min-w-0">
            <p className="text-lead font-medium leading-snug">
              <Cite text={reading.text} claims={reading.claims} />
            </p>
            <p className="num mt-1 mb-3 text-grey-5">{WORDS.reading}</p>
            <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 text-grey-6">
              {reading.chain.map((step, i) => (
                <li key={`${step.kind}:${step.label}`} className="flex items-center gap-2">
                  {i > 0 && (
                    <span aria-hidden="true" className="text-grey-5">
                      +
                    </span>
                  )}
                  <span className="inline-flex flex-col border border-grey-3 px-2 py-1 leading-snug">
                    <span className="num text-grey-5">{step.kind}</span>
                    {step.label}
                  </span>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LinesSection({
  name,
  lines,
  children,
}: {
  name: string;
  lines: Line[];
  children?: ReactNode;
}) {
  return (
    <section aria-label={name} className="border-t border-grey-2 px-6 py-5">
      <h3 className="lbl mb-3 text-grey-5">{name}</h3>
      <ul className="grid max-w-[70ch] gap-2">
        {lines.map((line) => (
          <li key={line.text} className="leading-normal">
            <Cite text={line.text} claims={line.claims} />
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
}

/** The key of the report style. */
const styleOf = ({ style: key }: ReportSheet) => key;

export function Sheet({
  body,
  meta,
  onClaims,
  guest = false,
}: {
  body: ReportSheet;
  meta: SheetMeta;
  /** A press on a source chip: the ids of the facts it stands for. */
  onClaims: (ids: string[]) => void;
  /** A guest edition never shows "Bizim görüşümüz", whatever the body holds. */
  guest?: boolean;
}) {
  const cited = useMemo(() => {
    const order = new Map(claimOrder(body).map((id, i) => [id, i + 1] as const));
    return { number: (id: string) => order.get(id) ?? 0, open: onClaims };
  }, [body, onClaims]);
  const blocks = body.blocks.filter(blockFits).slice(0, 6);
  const sourceTotal = body.sources.reduce((all, one) => all + one.count, 0);
  const view = guest ? undefined : body.view;
  return (
    <CitedContext.Provider value={cited}>
      <div className="@container w-full">
        <article
          aria-label={meta.number === "" ? "Rapor" : `Rapor ${meta.number}`}
          className="mx-auto w-full max-w-[1080px] border border-grey-3 bg-grey-1 @min-[2000px]:max-w-[1560px]"
        >
          <header className="grid gap-1 px-6 py-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {meta.number !== "" && <span className="num font-medium">{meta.number}</span>}
              {meta.kindName !== "" && <span className="font-medium">{meta.kindName}</span>}
              <span className="lbl-plain inline-flex h-5 items-center border border-grey-3 px-1.5 text-grey-5">
                {STYLE_NAMES[styleOf(body)]}
              </span>
              <span className="text-grey-5">
                {meta.brain !== "" && (
                  <>
                    {meta.brain} <span aria-hidden="true">›</span>
                    <span className="sr-only">,</span>{" "}
                  </>
                )}
                {TOPIC_NAMES[body.topic] ?? body.topic}
              </span>
            </div>
            <p className="num text-grey-5">
              {[
                WORDS.edition(meta.edition),
                meta.date,
                meta.facts !== undefined ? WORDS.facts(meta.facts) : null,
                WORDS.sourceCount(sourceTotal),
                meta.newest ? WORDS.newest(meta.newest) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </header>

          {body.steps && body.steps.length > 0 && (
            <div className="border-t border-grey-2 px-6 py-3">
              <ProcessLine
                label={WORDS.steps}
                steps={body.steps.map((step) => ({
                  name: step.label,
                  state: "done" as const,
                  note: step.count.toLocaleString("tr"),
                }))}
              />
            </div>
          )}

          <section className="border-t border-grey-2 px-6 pt-7 pb-6">
            <h2 className="max-w-[34ch] text-title font-medium leading-tight tracking-[-0.01em] @min-[2000px]:max-w-[44ch]">
              <Cite text={body.headline.text} claims={body.headline.claims} />
            </h2>
            {body.under.length > 0 && (
              <p className="mt-3 max-w-[70ch] text-lead leading-normal text-grey-6">
                {body.under.slice(0, 2).map((line, i) => (
                  <span key={line.text}>
                    {i > 0 && " "}
                    <Cite text={line.text} claims={line.claims} />
                  </span>
                ))}
              </p>
            )}
          </section>

          {body.changed && body.changed.length > 0 && (
            <LinesSection name={WORDS.changed} lines={body.changed} />
          )}

          <Figures body={body} />
          <Readings body={body} />

          {blocks.length > 0 && (
            <div className="overflow-hidden">
              <div
                className={`-me-px grid grid-cols-1 @min-[900px]:grid-cols-2 ${blocks.length > 2 ? "@min-[2000px]:grid-cols-3" : ""}`}
              >
                {blocks.map((block) => (
                  <BlockView key={`${block.kind}:${block.title.text}`} block={block} />
                ))}
              </div>
            </div>
          )}

          <footer className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-grey-2 px-6 py-4 text-grey-5">
            <span>
              <b className="font-medium text-paper">{WORDS.sources}</b>{" "}
              <span className="num">{body.sources.length === 0 ? WORDS.dash : sourceTotal}</span>
            </span>
            <ul className="flex flex-wrap gap-x-4 num">
              {body.sources.map((one) => (
                <li key={one.kind}>
                  {one.kind} {one.count}
                </li>
              ))}
            </ul>
          </footer>

          {view && (
            <LinesSection name={WORDS.view} lines={view.lines}>
              {view.next.length > 0 && (
                <>
                  <h4 className="lbl mt-5 mb-3 text-grey-5">{WORDS.next}</h4>
                  <ol className="grid max-w-[70ch] list-decimal gap-2 ps-5">
                    {view.next.map((line) => (
                      <li key={line.text} className="leading-normal">
                        <Cite text={line.text} claims={line.claims} />
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </LinesSection>
          )}
        </article>
      </div>
    </CitedContext.Provider>
  );
}
