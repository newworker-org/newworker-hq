// An answer to something that waits, wherever it is shown: on the approvals page, on a company's page, on a run. One set
// of buttons, one window for a reason or a value, one line after it.

import type { WorkApproval, WorkApprovals, WorkOption } from "@hq/contracts";
import { useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { Menu } from "../../ui/parts/Menu.js";
import { toasts } from "../../ui/parts/Toast.js";
import { refusalOf, sentenceIn, useAnswer } from "../api.js";
import { useFrame } from "../Shell.js";
import { failure } from "../words.js";
import { Box } from "./Box.js";

/** Whom this kind of question may be answered by. */
export function useMayAnswer(ask: WorkApproval | null): boolean {
  const { can } = useFrame();
  if (!ask?.mine) return false;
  return ask.kind === "limit" || ask.kind === "memory" ? can.manage : can.decide;
}

/** Who answers what this person may not: the service names them, else the kind of the question does. */
export const whoAnswers = (ask: WorkApproval) =>
  ask.who ?? (ask.kind === "limit" || ask.kind === "memory" ? "Yönetici" : "Karar veren");

const toldBy = (ask: WorkApproval, option: WorkOption, now: WorkApprovals) => {
  const row = now.answered.find((one) => one.id === ask.id);
  const did = [row?.effect, row?.next].filter(Boolean).join(" ") || option.leads;
  return `${ask.about?.name ?? ask.team.name}: ${option.label}. ${did}`;
};

/**
 * Sends one answer and asks for what the answer needs first. What became of it is said by the page itself (onDone), or
 * in a line at the foot. The question may leave the page before the answer is back, so the way on hangs on the promise.
 */
export function useAnswering(ask: WorkApproval, onDone?: () => void) {
  const send = useAnswer();
  const [asks, setAsks] = useState<WorkOption | null>(null);
  const answer = (
    option: WorkOption,
    given: { reason?: string; text?: string; usd?: number } = {},
  ) =>
    void send.mutateAsync({ id: ask.id, answer: { option: option.key, ...given } }).then(
      (now) => {
        setAsks(null);
        if (onDone) onDone();
        else toasts.show({ line: toldBy(ask, option, now) });
      },
      () => {},
    );
  const press = (option: WorkOption) =>
    option.needsReason || option.gives ? setAsks(option) : answer(option);
  return {
    press,
    /** For a page that draws the fields in place (GiveHere) and not in the window. */
    asked: asks && {
      ask,
      option: asks,
      busy: send.isPending,
      onClose: () => setAsks(null),
      onSend: (given: { reason?: string; text?: string; usd?: number }) => answer(asks, given),
    },
    busy: send.isPending ? send.variables?.answer.option : undefined,
    error: send.error ? failure(refusalOf(send.error), sentenceIn(send.error)) : null,
    window: asks && (
      <Give
        ask={ask}
        option={asks}
        busy={send.isPending}
        onClose={() => setAsks(null)}
        onSend={(given) => answer(asks, given)}
      />
    ),
  };
}

/** What an answer needs first: an amount, the right sentence, a reason. The same fields in the window and in place. */
function useGive(
  option: WorkOption,
  start: string,
  onSend: (given: { reason?: string; text?: string; usd?: number }) => void,
) {
  const [value, setValue] = useState(option.gives === "text" ? start : "");
  const [reason, setReason] = useState("");
  const dollars = Number(value.replace(",", "."));
  const ready =
    (option.gives === null ||
      (option.gives === "usd" ? dollars > 0 && dollars <= 1000 : value.trim().length > 2)) &&
    (!option.needsReason || reason.trim().length > 2);
  const send = () =>
    ready &&
    onSend({
      ...(option.gives === "text" ? { text: value.trim() } : {}),
      ...(option.gives === "usd" ? { usd: dollars } : {}),
      ...(option.needsReason ? { reason: reason.trim() } : {}),
    });
  const fields = (
    <>
      {option.gives === "usd" && (
        <Field
          label="Yeni sınır, dolar"
          value={value}
          onChange={setValue}
          onSend={send}
          className="w-44"
        />
      )}
      {option.gives === "text" && (
        <Field kind="many" label="Doğrusu" value={value} onChange={setValue} max={2000} />
      )}
      {option.needsReason && (
        <Field
          kind="many"
          label="Neden? Ekip sonraki işlerde bunu göz önünde tutar."
          value={reason}
          onChange={setReason}
          onSend={send}
          max={1000}
        />
      )}
    </>
  );
  return { fields, ready, send };
}

type GiveProps = {
  ask: WorkApproval;
  option: WorkOption;
  busy: boolean;
  onClose: () => void;
  onSend: (given: { reason?: string; text?: string; usd?: number }) => void;
};
const startOf = (ask: WorkApproval) => (ask.kind === "memory" ? ask.ask : "");

function Give({ ask, option, busy, onClose, onSend }: GiveProps) {
  const { fields, ready, send } = useGive(option, startOf(ask), onSend);
  return (
    <Box
      open
      onClose={onClose}
      title={option.label}
      foot={
        <>
          <Button label="Geri" onPress={onClose} />
          <Button
            kind={option.kind === "danger" ? "danger" : "main"}
            label={option.label}
            closed={!ready}
            loading={busy}
            onPress={send}
          />
        </>
      }
    >
      <div className="grid gap-5">
        <div className="grid gap-1">
          <p className="text-paper">{ask.ask}</p>
          <p className="text-grey-5">{option.leads}</p>
        </div>
        {fields}
      </div>
    </Box>
  );
}

/** The same fields opened under the question, where there is room for them. */
export function GiveHere({ ask, option, busy, onClose, onSend }: GiveProps) {
  const { fields, ready, send } = useGive(option, startOf(ask), onSend);
  return (
    <div className="grid max-w-140 gap-4">
      <p className="text-grey-6">
        <span className="font-medium text-paper">{option.label}.</span> {option.leads}
      </p>
      {fields}
      <div className="flex flex-wrap justify-end gap-2">
        <Button label="Geri" onPress={onClose} />
        <Button
          kind={option.kind === "danger" ? "danger" : "main"}
          label={option.label}
          closed={!ready}
          loading={busy}
          onPress={send}
        />
      </div>
    </div>
  );
}

/** In the head of a page: the main answer, the second, and the rest behind "…". */
export function AnswerButtons({ ask }: { ask: WorkApproval }) {
  const may = useMayAnswer(ask);
  const { press, busy, error, window } = useAnswering(ask);
  if (!may) return <span className="text-grey-5">{whoAnswers(ask)} yanıtlar</span>;
  const [first, second, ...rest] = ask.options;
  return (
    <>
      {rest.length > 0 && (
        <Menu
          label="Diğer"
          dots
          items={rest.map((option) => ({ label: option.label, onPick: () => press(option) }))}
        />
      )}
      {second && (
        <Button label={second.label} loading={busy === second.key} onPress={() => press(second)} />
      )}
      {first && (
        <Button
          kind="main"
          label={first.label}
          loading={busy === first.key}
          error={error ?? undefined}
          onPress={() => press(first)}
        />
      )}
      {window}
    </>
  );
}
