// Karar özeti: one minute, one decision (screens.md, 6a). The verdict and what stands behind it at the left, the score
// and the gates at the right. Everything deeper is one press away, in the other tabs.

import type { WorkCase } from "@hq/contracts";
import type { ReactNode } from "react";
import { Button } from "../../ui/parts/Button.js";
import { useSaved } from "../../ui/parts/state.js";
import { at, L } from "../go.js";
import { Panel } from "../kit/Panel.js";
import { Bar } from "../kit/Say.js";
import { W } from "../words.js";
import { Cites } from "./Evidence.js";
import { Gates } from "./Gates.js";

function Block({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-[104px_1fr] gap-x-4 gap-y-1 border-t border-grey-2 px-5 py-4 max-rail:grid-cols-1">
      <h3 className="font-normal text-grey-5">{name}</h3>
      <div className="grid gap-2.5 text-grey-7">{children}</div>
    </section>
  );
}

export function Summary({ data, team }: { data: WorkCase; team: string }) {
  const { verdict, reasons, against, unknown, advice, score, gates, evidence } = data;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_360px] items-start gap-6 max-bar:grid-cols-1">
      <section aria-label="Karar özeti" className="min-w-0 border border-grey-2 bg-grey-1">
        <p className="p-5 text-head leading-snug font-medium text-paper">
          {verdict ?? "Bu dosya için henüz bir sonuç yazılmadı."}
        </p>
        {reasons.length > 0 && (
          <Block name="Neden">
            <ol className="grid gap-2.5">
              {reasons.map((reason) => (
                <li key={reason.text}>
                  {reason.text}
                  <Cites claims={reason.claims} />
                </li>
              ))}
            </ol>
          </Block>
        )}
        {against && (
          <Block name="Karşı görüş">
            <p>
              {against.text}
              <Cites claims={against.claims} />
            </p>
          </Block>
        )}
        {unknown && (
          <Block name="Bilinmeyen">
            <p>
              {unknown.text}
              {unknown.points !== null && (
                <span className="text-grey-5"> Yanıtı en çok {unknown.points} puan getirir.</span>
              )}
            </p>
          </Block>
        )}
        {advice && <Advice advice={advice} />}
      </section>
      <div className="grid gap-6">
        {score && (
          <Panel
            title={W.score}
            link={{ to: at.case(team, data.no, "puan"), label: "Nasıl hesaplandı" }}
            flush={false}
          >
            <div className="grid gap-4">
              <div className="grid gap-2">
                <p className="flex items-baseline gap-2">
                  <span className="text-title font-medium text-paper tabular-nums">
                    {score.value}
                  </span>
                  <span className="text-grey-5">
                    / 100, sınır {score.line}
                    {score.possible > score.value && `, en çok ${score.possible}`}
                  </span>
                </p>
                <Bar value={score.value} could={score.possible} of={100} line={score.line} />
              </div>
              <ul className="grid gap-2">
                {score.parts.map((part) => (
                  <li
                    key={part.key}
                    className="grid grid-cols-[1fr_92px_52px] items-center gap-3 text-grey-6"
                  >
                    <span className="truncate">{part.name}</span>
                    <Bar value={part.points} could={part.possible} of={part.of} />
                    <span className="text-right text-paper tabular-nums">
                      {part.points}
                      <span className="text-grey-5"> / {part.of}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Panel>
        )}
        <Panel title="Kapılar" flush={false}>
          <Gates gates={gates} />
        </Panel>
        {evidence && (
          <p className="px-4 text-grey-5">
            Kanıt {W.evidence[evidence.level].toLocaleLowerCase("tr")}: gerekli {evidence.required}{" "}
            yerden {evidence.read} tanesi okundu.{" "}
            <L
              to={at.case(team, data.no, "kaynaklar")}
              className="text-grey-6 underline underline-offset-3 hov:text-paper"
            >
              {W.sources}
            </L>
          </p>
        )}
      </div>
    </div>
  );
}

function Advice({ advice }: { advice: NonNullable<WorkCase["advice"]> }) {
  const [copied, mark] = useSaved();
  const { service, contact, opening, steps = [] } = advice;
  return (
    <Block name="Öneri">
      {service && <p>{service}</p>}
      {contact && (
        <p>
          <span className="text-grey-5">Kiminle: </span>
          {contact.name}, {contact.title}
          <Cites claims={contact.claims} />
        </p>
      )}
      {steps.length > 0 && (
        <div className="grid gap-1">
          <span className="text-grey-5">Sıradaki adımlar</span>
          <ul className="grid gap-1">
            {steps.map(({ what, who, when }) => (
              <li key={what}>
                {what}
                {(who || when) && (
                  <span className="text-grey-5"> · {[who, when].filter(Boolean).join(", ")}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {opening && (
        <div className="grid justify-items-start gap-2.5">
          <p>
            <span className="text-grey-5">İlk cümle: </span>
            {opening}
          </p>
          <Button
            size="S"
            label="İlk cümleyi kopyala"
            done={copied ? "Kopyalandı" : undefined}
            onPress={() => void navigator.clipboard?.writeText(opening).then(mark)}
          />
        </div>
      )}
    </Block>
  );
}
