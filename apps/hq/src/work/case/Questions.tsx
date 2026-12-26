// Sorular: every question the team asks of a company, with its answer or why there is none (screens.md, 6d).

import type { WorkApproval, WorkCase, WorkCaseQuestions } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { approvalsQuery, questionsQuery } from "../api.js";
import { useSearch } from "../go.js";
import { useAnswering, useMayAnswer } from "../kit/Answer.js";
import { Ask } from "../kit/Ask.js";
import { Box } from "../kit/Box.js";
import { Choices } from "../kit/Choices.js";
import { Nothing, Panel } from "../kit/Panel.js";
import { type Tone, Word } from "../kit/Say.js";
import { count, date } from "../say.js";
import { Cites } from "./Evidence.js";

type Question = WorkCaseQuestions["parts"][number]["questions"][number];

const STATE: Record<Question["state"], [string, Tone]> = {
  answered: ["Yanıtlandı", "good"],
  partly: ["Kısmen", "plain"],
  not_found: ["Bulunamadı", "quiet"],
  not_asked: ["Sorulmadı", "quiet"],
  company: ["Yalnız siz yanıtlayabilirsiniz", "waits"],
};

export function Questions({ data, team }: { data: WorkCase; team: string }) {
  const asked = useQuery(questionsQuery(team, data.no));
  // A question of the company that the team has put to a person can be answered from here.
  const open = useQuery(approvalsQuery).data?.open ?? [];
  const waiting = open.filter((one) => one.kind === "answer" && one.about?.no === data.no);
  return (
    <Ask of={asked} rows={10}>
      {(found) => <List found={found} waiting={waiting} />}
    </Ask>
  );
}

function List({ found, waiting }: { found: WorkCaseQuestions; waiting: WorkApproval[] }) {
  const { yanit } = useSearch();
  const all = found.parts.flatMap((part) => part.questions);
  const answered = all.filter((one) => one.state === "answered").length;
  const keep = (one: Question) => !yanit || one.state !== "answered";
  if (all.length === 0)
    return (
      <div className="border border-grey-2 bg-grey-1">
        <Nothing line="Bu dosyada henüz bir soru sorulmadı." />
      </div>
    );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-grey-5">
          {count(all.length)} sorudan {count(answered)} tanesi yanıtlandı.
        </p>
        <Choices
          ask="yanit"
          label="Hangi sorular"
          choices={[
            { key: undefined, name: "Tümü" },
            { key: "eksik", name: "Eksik kalanlar" },
          ]}
        />
      </div>
      {found.parts
        .filter((part) => part.questions.some(keep))
        .map((part) => (
          <Panel key={part.key} title={part.name}>
            <ul>
              {part.questions.filter(keep).map((one) => (
                <Row
                  key={one.key}
                  question={one}
                  waits={waiting.find((ask) => ask.ask === one.ask)}
                />
              ))}
            </ul>
          </Panel>
        ))}
    </>
  );
}

function Row({ question, waits }: { question: Question; waits: WorkApproval | undefined }) {
  const [word, tone] = STATE[question.state];
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_220px] items-start gap-x-6 gap-y-1 border-b border-grey-2 px-4 py-3 last:border-b-0 max-rail:grid-cols-1">
      <div className="grid gap-1">
        <p className="text-paper">
          {question.ask}
          {question.must && <span className="lbl-plain ml-2 text-grey-5">zorunlu</span>}
        </p>
        {question.answer && (
          <p className="text-grey-6">
            {question.answer}
            <Cites claims={question.claims} />
          </p>
        )}
      </div>
      <div className="grid justify-items-end gap-1 text-right max-rail:justify-items-start max-rail:text-left">
        <Word tone={tone}>{word}</Word>
        {question.answeredOn && (
          <span className="lbl-plain text-grey-5">{date(question.answeredOn)}</span>
        )}
        {waits && <Reply ask={waits} />}
      </div>
    </li>
  );
}

function Reply({ ask }: { ask: WorkApproval }) {
  const may = useMayAnswer(ask);
  const [open, setOpen] = useState(false);
  const { press, busy, error, window } = useAnswering(ask, () => setOpen(false));
  if (!may) return null;
  return (
    <>
      <Button label="Yanıtla" onPress={() => setOpen(true)} />
      <Box open={open} onClose={() => setOpen(false)} title="Yanıtla">
        <div className="grid gap-4">
          <p className="text-lead text-paper">{ask.ask}</p>
          <p className="text-grey-5">{ask.why}</p>
          <div className="flex flex-wrap gap-2">
            {ask.options.map((option) => (
              <Button
                key={option.key}
                label={option.label}
                loading={busy === option.key}
                onPress={() => press(option)}
              />
            ))}
          </div>
          {error && (
            <p role="alert" className="text-grey-6">
              {error}
            </p>
          )}
        </div>
      </Box>
      {window}
    </>
  );
}
