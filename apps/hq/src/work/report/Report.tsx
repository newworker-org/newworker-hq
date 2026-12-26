// The report: a document for somebody who was not there (screens.md, 7). Contents at the left, the answer first, a
// number after every sentence that states a fact, the limits said openly. It prints on white A4.

import type { WorkReport } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { BareButton } from "../../ui/parts/Bare.js";
import { Button } from "../../ui/parts/Button.js";
import { useSaved } from "../../ui/parts/state.js";
import { reportQuery } from "../api.js";
import { Cites, EvidenceRoom } from "../case/Evidence.js";
import { useWay } from "../crumbs.js";
import { at, useGo } from "../go.js";
import { Ask } from "../kit/Ask.js";
import { Logo } from "../kit/Face.js";
import { useFrame } from "../Shell.js";
import { date } from "../say.js";
import { W } from "../words.js";
import { csvOf, saveCsv } from "./csv.js";
import { Advice, Method, SourceList, says } from "./Parts.js";
import { usePaper } from "./paper.js";

export function Report() {
  const { team, no } = useParams({ strict: false }) as { team: string; no: string };
  const number = Number(no);
  usePaper();
  const asked = useQuery(reportQuery(team, number));
  const known = useFrame().teams.find((one) => one.key === team);
  useWay([
    { label: known?.name ?? "", to: at.team(team) },
    { label: asked.data?.about.name ?? "", to: at.case(team, number) },
    { label: "Rapor", to: at.case(team, number, "rapor") },
  ]);
  return (
    <div data-product={known?.product} className="px-8 py-6 max-rail:px-4">
      <Ask of={asked} rows={10}>
        {(report) => (
          <EvidenceRoom team={team} no={number}>
            <Document report={report} team={team} no={number} />
          </EvidenceRoom>
        )}
      </Ask>
    </div>
  );
}

const SUMMARY = "ozet";
const ADVICE = "oneri";
const SCORE = "puan";
const SOURCES = "kaynaklar";
const METHOD = "nasil";

/** An id of the page, not an address: a press brings the part up without a step in the history. */
const toPart = (id: string) => document.getElementById(`rapor-${id}`)?.scrollIntoView();

function Document({ report, team, no }: { report: WorkReport; team: string; no: number }) {
  const go = useGo();
  const [copied, mark] = useSaved();
  // The headline is not said a second time as the first line of the summary.
  const same = (a: string, b: string) =>
    a.trim().replace(/\.$/, "") === b.trim().replace(/\.$/, "");
  const repeats = report.summary.find((line) => report.verdict && same(line.text, report.verdict));
  const summary = report.summary.filter((line) => line !== repeats);
  const toc = [
    ...(summary.length > 0 ? [{ id: SUMMARY, name: "Özet" }] : []),
    ...(says(report.advice) ? [{ id: ADVICE, name: "Öneri" }] : []),
    ...(report.score ? [{ id: SCORE, name: W.score }] : []),
    ...report.parts.map((part) => ({ id: part.key, name: part.name })),
    { id: SOURCES, name: W.sources },
    { id: METHOD, name: "Nasıl yapıldı" },
  ];
  const download = () => saveCsv(`bulgular-${no}.csv`, csvOf(report.claims));
  return (
    <div className="grid max-w-[980px] grid-cols-[200px_minmax(0,720px)] gap-x-12 max-bar:grid-cols-1 print:block">
      <div
        data-noprint=""
        className="col-span-full mb-6 flex flex-wrap gap-2 border-b border-grey-2 pb-4"
      >
        <Button label="Dosyaya dön" onPress={() => go.to(at.case(team, no))} />
        <span className="flex-1" />
        <Button label="Bulguları indir (CSV)" onPress={download} />
        <Button
          label="Bağlantıyı kopyala"
          done={copied ? "Kopyalandı" : undefined}
          onPress={() => void navigator.clipboard?.writeText(window.location.href).then(mark)}
        />
        <Button kind="main" label="Yazdır" onPress={() => window.print()} />
      </div>
      <nav data-noprint="" aria-label="İçindekiler" className="max-bar:hidden">
        <ul className="sticky top-4 grid">
          {toc.map((one) => (
            <li key={one.id}>
              <BareButton
                onPress={() => toPart(one.id)}
                className="block w-full truncate py-1 text-left text-grey-6 hov:text-paper"
              >
                {one.name}
              </BareButton>
            </li>
          ))}
        </ul>
      </nav>
      <article className="grid min-w-0 gap-10 text-grey-7 print:block print:[&>*]:mb-8">
        <header className="grid gap-4">
          <div className="flex items-center gap-4">
            <Logo face={report.about} size="report" />
            <div className="min-w-0">
              <h1 className="text-title font-medium text-paper">{report.title}</h1>
              <p className="text-grey-5">
                {date(report.at)} · Sürüm {report.version}
                {report.runNo !== null && ` · Çalışma ${report.runNo}`}
                {report.about.sector && ` · ${report.about.sector}`}
              </p>
            </div>
          </div>
          {report.outcome && <p className="text-grey-5">{W.outcome[report.outcome]}</p>}
          <p className="text-head font-medium text-paper">
            {report.verdict ?? "Bu rapor için henüz bir sonuç yazılmadı."}
            {repeats && <Cites claims={repeats.claims} />}
          </p>
        </header>
        {summary.length > 0 && (
          <Section id={SUMMARY} name="Özet">
            <ol className="grid gap-3 text-lead">
              {summary.map((line) => (
                <li key={line.text}>
                  {line.text}
                  <Cites claims={line.claims} />
                </li>
              ))}
            </ol>
          </Section>
        )}
        {says(report.advice) && (
          <Section id={ADVICE} name="Öneri">
            <Advice advice={report.advice} />
          </Section>
        )}
        {report.score && <ScoreTable score={report.score} />}
        {report.parts.map((part) => (
          <Section key={part.key} id={part.key} name={part.name}>
            {part.lead && <p className="text-lead text-paper">{part.lead}</p>}
            <div className="grid gap-2.5">
              {part.lines.map((line) => (
                <p key={line.text}>
                  {line.mark !== "sourced" && (
                    <span className="text-grey-5">{W.mark[line.mark]}: </span>
                  )}
                  {line.text}
                  <Cites claims={line.claims} />
                </p>
              ))}
              {part.lines.length === 0 && !part.table && (
                <p className="text-grey-5">Bu konuda yazılacak bir bulgu yok.</p>
              )}
            </div>
            {part.table && <Compared table={part.table} />}
            {part.means && (
              <p>
                <span className="text-grey-5">Bizim için anlamı: </span>
                {part.means}
              </p>
            )}
          </Section>
        ))}
        <Section id={SOURCES} name={W.sources}>
          <SourceList claims={report.claims} />
        </Section>
        <Section id={METHOD} name="Nasıl yapıldı">
          <Method method={report.method} />
        </Section>
      </article>
    </div>
  );
}

function Section({ id, name, children }: { id: string; name: string; children: React.ReactNode }) {
  return (
    <section
      id={`rapor-${id}`}
      aria-label={name}
      className="grid gap-4 border-t border-grey-2 pt-4"
    >
      <h2 className="break-after-avoid text-head font-medium text-paper">{name}</h2>
      {children}
    </section>
  );
}

function ScoreTable({ score }: { score: NonNullable<WorkReport["score"]> }) {
  return (
    <Section id={SCORE} name={W.score}>
      <p>
        {score.value} puan, {W.line} {score.line}
        {score.possible > score.value && `. Bilinmeyenler yanıtlanırsa en çok ${score.possible}`}.
      </p>
      <Compared
        table={{
          head: ["Bölüm", "Aldığı", "Tam puan"],
          rows: score.parts.map((part) => [part.name, String(part.points), String(part.of)]),
        }}
      />
    </Section>
  );
}

/** A table of the file. A column "Kaynak" holds claim numbers: they open like every other. */
function Compared({ table }: { table: { head: string[]; rows: string[][] } }) {
  return (
    <div className="overflow-x-auto">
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
