// Puan: how the total is made (screens.md, 6c). What would change the result stands first, the sum beside it; under them
// each part with its questions, and on a press why a question got its points.

import type { WorkCase, WorkCaseScore, WorkSignal } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { scoreQuery } from "../api.js";
import { Ask } from "../kit/Ask.js";
import { Fold } from "../kit/Fold.js";
import { Nothing, Panel } from "../kit/Panel.js";
import { Bar, type Tone, Word } from "../kit/Say.js";
import { W } from "../words.js";
import { Cites } from "./Evidence.js";

export function Score({ data, team }: { data: WorkCase; team: string }) {
  const score = useQuery(scoreQuery(team, data.no));
  return (
    <Ask of={score} rows={10}>
      {(found) =>
        found.parts.length === 0 ? (
          <div className="border border-grey-2 bg-grey-1">
            <Nothing line="Bu dosyaya henüz puan verilmedi." />
          </div>
        ) : (
          <Sheet score={found} />
        )
      }
    </Ask>
  );
}

function Sheet({ score }: { score: WorkCaseScore }) {
  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_360px] items-start gap-6 max-bar:grid-cols-1">
        <div className="max-bar:order-2">
          <Moves score={score} />
        </div>
        <Total score={score} />
      </div>
      {score.parts.map((part) => (
        <Panel
          key={part.key}
          title={part.name}
          side={
            <span className="tabular-nums">
              <span className="font-medium text-paper">{part.points}</span>
              <span className="text-grey-5"> / {part.of} puan</span>
              {part.possible > part.points && (
                <span className="text-grey-5">, en çok {part.possible}</span>
              )}
            </span>
          }
        >
          {part.signals.map((signal) => (
            <Signal key={signal.key} signal={signal} />
          ))}
        </Panel>
      ))}
      {score.rules.length > 0 && <Rules rules={score.rules} />}
    </>
  );
}

/** The smallest moves, the ones that cross the line first. */
function Moves({ score }: { score: WorkCaseScore }) {
  const moves = [...score.moves].sort(
    (a, b) => Number(b.crosses) - Number(a.crosses) || Math.abs(a.points) - Math.abs(b.points),
  );
  return (
    <Panel title="Sonucu ne değiştirir">
      {moves.length === 0 ? (
        <Nothing line="Tek bir değişiklik sonucu değiştirmiyor." />
      ) : (
        <ul>
          {moves.map((move) => {
            const after = score.value + move.points;
            return (
              <li
                key={move.text}
                className="grid grid-cols-[minmax(0,1fr)_64px_150px] items-baseline gap-x-3 border-b border-grey-2 px-4 py-2.5 last:border-b-0 max-rail:grid-cols-[minmax(0,1fr)_64px]"
              >
                <span className="text-grey-7">{move.text}</span>
                <span className="text-right text-paper tabular-nums">
                  {move.points > 0 ? `+${move.points}` : `−${Math.abs(move.points)}`}
                </span>
                <span className="max-rail:col-span-2">
                  {move.crosses ? (
                    <Word tone={after >= score.line ? "good" : "bad"}>
                      {after} puan, sınırın {after >= score.line ? "üstü" : "altı"}
                    </Word>
                  ) : (
                    <Word>Sonuç değişmez</Word>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

/** The sum in one look: each part's points of its points, then the total against the line. */
function Total({ score }: { score: WorkCaseScore }) {
  return (
    <Panel title="Toplam" flush={false}>
      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">Bölümlerin puanları ve toplam</caption>
        <colgroup>
          <col />
          <col className="w-24" />
          <col className="w-18" />
        </colgroup>
        <tbody>
          {score.parts.map((part) => (
            <tr key={part.key}>
              <th scope="row" className="truncate py-1 pr-3 text-left font-normal text-grey-6">
                {part.name}
              </th>
              <td>
                <Bar value={part.points} could={part.possible} of={part.of} />
              </td>
              <td className="text-right whitespace-nowrap text-paper tabular-nums">
                {part.points}
                <span className="text-grey-5"> / {part.of}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 grid gap-2 border-t border-grey-2 pt-3">
        <p className="flex items-baseline gap-2">
          <span className="text-title font-medium text-paper tabular-nums">{score.value}</span>
          <span className="text-grey-5">
            / {score.parts.reduce((sum, part) => sum + part.of, 0)}, {W.line} {score.line}
          </span>
        </p>
        <Bar
          value={score.value}
          could={score.possible}
          of={score.parts.reduce((sum, part) => sum + part.of, 0)}
          line={score.line}
        />
        {score.possible > score.value && (
          <p className="text-grey-5">
            Bilinmeyenler yanıtlanırsa puan en çok {score.possible} olur.
          </p>
        )}
      </div>
    </Panel>
  );
}

const ANSWER: Record<WorkSignal["answer"], [string, Tone]> = {
  full: ["Evet", "good"],
  half: ["Kısmen", "plain"],
  none: ["Hayır", "bad"],
  unknown: ["Bilinmiyor", "quiet"],
};

const SIGNAL =
  "grid grid-cols-[minmax(0,1fr)_96px_64px] items-baseline gap-x-3 max-rail:grid-cols-[minmax(0,1fr)_56px]";

function Signal({ signal }: { signal: WorkSignal }) {
  const [word, tone] = ANSWER[signal.answer];
  return (
    <Fold
      className={SIGNAL}
      head={
        <>
          <span className="text-paper">
            {signal.ask}
            {signal.heldBack && <span className="lbl-plain block text-grey-5">Puan sayılmadı</span>}
          </span>
          <span className="max-rail:col-start-1 max-rail:row-start-2">
            <Word tone={tone}>{word}</Word>
          </span>
          <span className="text-right text-paper tabular-nums max-rail:col-start-2 max-rail:row-start-1">
            {signal.points}
            <span className="text-grey-5"> / {signal.of}</span>
          </span>
        </>
      }
    >
      {() => (
        <dl className="grid grid-cols-[132px_minmax(0,1fr)] gap-x-4 gap-y-3 max-rail:grid-cols-1 max-rail:gap-y-1">
          <dt className="text-grey-5">Neden</dt>
          <dd className="text-grey-7">
            {signal.because ?? "Bu soruya yanıt veren bir bulgu yok."}
            <Cites claims={signal.claims} />
          </dd>
          {signal.heldBack && (
            <>
              <dt className="text-grey-5">Sayılmadı</dt>
              <dd className="text-grey-7">
                {signal.heldBack}
                {signal.possible > signal.points && ` (${signal.possible - signal.points} puan)`}
              </dd>
            </>
          )}
          <dt className="text-grey-5">Kaç puan, ne zaman</dt>
          <dd>
            <ul className="grid gap-1">
              {signal.levels.map((level) => {
                const on = level.key === signal.answer;
                return (
                  <li
                    key={level.key}
                    className={`grid grid-cols-[64px_minmax(0,1fr)] gap-3 ${on ? "text-paper" : "text-grey-5"}`}
                  >
                    <span className="tabular-nums">{level.points} puan</span>
                    <span>
                      {level.when}
                      {on && <span className="font-medium"> (bu dosya)</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </dd>
        </dl>
      )}
    </Fold>
  );
}

const EFFECT = { stop: "Araştırmayı durdurur", ask: "Size sorar", warn: "Uyarır" };

function Rules({ rules }: { rules: WorkCaseScore["rules"] }) {
  return (
    <Panel title="Durdurma kuralları">
      {rules.map((rule) => (
        <Fold
          key={rule.key}
          className="flex items-baseline justify-between gap-3"
          head={
            <>
              <span className="min-w-0 text-paper">{rule.name}</span>
              <Word tone={rule.answer === "yes" ? "bad" : "quiet"}>
                {rule.answer === "yes" ? "Geçerli" : rule.answer === "no" ? "Yok" : "Bilinmiyor"}
              </Word>
            </>
          }
        >
          {() => (
            <div className="grid gap-1.5 text-grey-7">
              <p>
                <span className="text-grey-5">Kural: </span>
                {rule.when}
                {rule.effect && `. ${EFFECT[rule.effect]}`}.
              </p>
              {rule.because && (
                <p>
                  {rule.because}
                  <Cites claims={rule.claims} />
                </p>
              )}
            </div>
          )}
        </Fold>
      ))}
    </Panel>
  );
}
