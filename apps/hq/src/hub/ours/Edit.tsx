// Words of the customer's page that one of us changes where they stand: a press opens a line to write in, or a menu.
// What is changed and not published has a dashed line under it, as everything only we see is dashed.

import type { HubOursEdit, HubStageShort } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Menu, type MenuItem, wordTrigger } from "../../ui/parts/Menu.js";
import { press } from "../../ui/parts/state.js";
import { peopleQuery } from "../api.js";
import { useHubNav } from "../nav.js";
import { nameOf } from "../People.js";
import type { Editable } from "../tools.js";
import { W } from "../words.js";
import { sayOurs, useDrafts, useOursAct } from "./api.js";
import { changesOf, draftOf } from "./drafts.js";
import { O } from "./words.js";

type Row = { id: string };
type Objects = "stage" | "delivery" | "test";
/** Changes one row. The words are the ones of its draft (contracts/hub-ours-drafts.ts). */
export function useChange(object: Objects, row: Row) {
  const act = useOursAct("edit");
  const change = (words: object, then?: Parameters<typeof act.mutate>[1]) =>
    act.mutate({ object, id: row.id, change: words } as HubOursEdit, then);
  return { change, act };
}

export const Failed = ({ error }: { error: unknown }) =>
  error ? (
    <span role="alert" className="block text-(--nw-late-word)">
      {sayOurs(error)}
    </span>
  ) : null;

/** The dashed line under what is not published, and the word for who hears the page. */
const Changed = ({ on, children }: { on: boolean; children: ReactNode }) =>
  on ? (
    <span className="inline-block max-w-full border-b border-dashed border-current">
      {children}
      <span className="sr-only">, {O.unpublished}</span>
    </span>
  ) : (
    children
  );

export function Edit({ what, children }: { what: Editable; children: ReactNode }) {
  const drafts = useDrafts();
  const draft = draftOf(drafts, what.row.id);
  const key = what.field;
  const changed =
    what.field === "day"
      ? changesOf(drafts, "stage_date").some(
          (one) =>
            one.change.stage_id === what.row.id || (one.stage === what.row.no && one.object_id),
        )
      : what.of === draft?.object &&
        (draft.object_id !== null
          ? Object.hasOwn(draft.change, key)
          : key === "name" || key === "sentence");
  const words = <Changed on={changed}>{children}</Changed>;
  if (what.of === "stage") {
    const { row, field } = what;
    // What is closed stays as it was. One that is given up in a draft only is still ours to change.
    const closed = row.state === "done" || (row.state === "dropped" && !draft?.change.state);
    if (closed) return children;
    if (field === "name")
      return (
        <TextEdit of="stage" row={row} field="name" label={O.name} value={row.name} max={200}>
          {words}
        </TextEdit>
      );
    if (field === "ready")
      return (
        <TextEdit
          of="stage"
          row={row}
          field="ready"
          label={O.ready}
          value={`${row.ready}`}
          number={[0, 100]}
        >
          {words}
        </TextEdit>
      );
    if (field === "day") return <DayEdit stage={row}>{words}</DayEdit>;
    if (field === "approver") return <ApproverEdit stage={row}>{words}</ApproverEdit>;
    return row.no === 0 || row.state === "asked" ? (
      children
    ) : (
      <StateEdit stage={row}>{words}</StateEdit>
    );
  }
  if (what.of === "delivery") {
    const { row, field } = what;
    if (field === "state")
      return (
        <ChoiceEdit
          of="delivery"
          row={row}
          label={W.column.state}
          at={row.state}
          choices={W.deliveryState}
        >
          {words}
        </ChoiceEdit>
      );
    return (
      <TextEdit
        {...{ of: "delivery", row, field, max: field === "name" ? 200 : 300 }}
        label={field === "name" ? O.name : O.line}
        value={(field === "name" ? row.name : row.line) ?? ""}
        empty={field === "line" ? O.addLine : undefined}
      >
        {words}
      </TextEdit>
    );
  }
  const { row, field } = what;
  if (field === "sentence")
    return (
      <TextEdit
        of="test"
        row={row}
        field="sentence"
        label={O.sentence}
        value={row.sentence}
        max={300}
      >
        {words}
      </TextEdit>
    );
  return (
    <TextEdit
      {...{ of: "test", row, field: "limit", number: [-1e9, 1e9] }}
      label={O.limit}
      value={row.limit === null ? "" : `${row.limit}`.replace(".", ",")}
      empty={O.addLimit}
    >
      {words}
    </TextEdit>
  );
}

/** "12,5" → 12.5. Nothing else than a number is one. */
export const numberFrom = (text: string): number | null => {
  const said = text.trim().replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(said) ? Number(said) : null;
};

/** One line in place of the words. Enter and leaving it write it down, Esc leaves them as they were. */
function TextEdit({
  of,
  row,
  field,
  label,
  value,
  max,
  number,
  empty,
  children,
}: {
  of: Objects;
  row: Row;
  field: string;
  label: string;
  value: string;
  max?: number;
  /** It is a number between these. */
  number?: [number, number];
  /** It may be empty, and this stands in its place then. */
  empty?: string;
  children: ReactNode;
}) {
  const { change, act } = useChange(of, row);
  const [text, setText] = useState<string | null>(null);
  /** What was written, until the page has it. */
  const [sent, setSent] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const leave = (focus: boolean) => {
    setText(null);
    setWrong(false);
    if (focus) requestAnimationFrame(() => button.current?.focus());
  };
  const save = (focus: boolean) => {
    const next = (text ?? "").trim();
    if (text === null || next === value || (next === "" && empty === undefined))
      return leave(focus);
    let words: string | number | null = next === "" ? null : next;
    if (number && next !== "") {
      words = numberFrom(next);
      if (words === null || words < number[0] || words > number[1]) return setWrong(true);
    }
    setSent(next);
    change({ [field]: words }, { read: () => setSent(null) });
    leave(focus);
  };
  const failed = act.error !== null;
  useEffect(() => {
    if (failed) setSent(null);
  }, [failed]);
  if (text !== null)
    return (
      <span className="block w-full">
        <Line
          {...{ label, value: text, max, wrong }}
          onChange={setText}
          onEnter={() => save(true)}
          onLeave={() => save(false)}
          onEsc={() => leave(true)}
          className={number ? "w-20" : "relative w-full max-rail:z-10 max-rail:min-w-60"}
        />
        {wrong && (
          <span role="alert" className="block text-(--nw-late-word)">
            {O.badNumber}
          </span>
        )}
      </span>
    );
  const nothing = value === "" && !sent;
  return (
    <>
      <button
        ref={button}
        type="button"
        title={label}
        onPointerDown={press.onPointerDown}
        onClick={() => setText(value)}
        className={`${wordTrigger} ${nothing ? "text-grey-5" : ""}`}
      >
        <span className="min-w-0 wrap-anywhere">
          {sent !== null && !number ? sent : nothing ? empty : children}
        </span>
      </button>
      <Failed error={act.error} />
    </>
  );
}

/** The bare line to write in, as large as the words it stands for. */
export function Line({
  label,
  value,
  example,
  max,
  wrong = false,
  focus = true,
  onChange,
  onEnter,
  onLeave,
  onEsc,
  className = "w-full",
}: {
  label: string;
  value: string;
  example?: string;
  max?: number;
  wrong?: boolean;
  /** The hand goes on writing here at once. */
  focus?: boolean;
  onChange: (value: string) => void;
  onEnter?: () => void;
  onLeave?: () => void;
  onEsc?: () => void;
  className?: string;
}) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focus) return;
    // Not every browser moves the hand into the line with select() alone.
    box.current?.focus();
    box.current?.select();
  }, [focus]);
  return (
    <input
      ref={box}
      type="text"
      aria-label={label}
      aria-invalid={wrong || undefined}
      placeholder={example}
      value={value}
      maxLength={max}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onLeave}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && !(event.key === "Escape" && onEsc)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Enter") onEnter?.();
        else onEsc?.();
      }}
      className={`min-w-0 border bg-grey-1 px-1.5 py-0.5 text-paper outline-none focus:border-paper ${wrong ? "border-risk" : "border-grey-3"} ${className}`}
    />
  );
}

function ChoiceEdit<K extends string>({
  of,
  row,
  label,
  at,
  choices,
  children,
}: {
  of: Objects;
  row: Row;
  label: string;
  at: K;
  choices: Record<K, string>;
  children: ReactNode;
}) {
  const { change, act } = useChange(of, row);
  const items = (Object.keys(choices) as K[]).map((key) => ({
    label: choices[key],
    current: key === at,
    onPick: () => change({ state: key }),
  }));
  return (
    <>
      <Menu label={label} words={children} items={items} />
      <Failed error={act.error} />
    </>
  );
}

/** To begin a stage and to stop it. To give one up needs a reason, so it has a window. */
function StateEdit({ stage, children }: { stage: HubStageShort; children: ReactNode }) {
  const nav = useHubNav();
  const { change, act } = useChange("stage", stage);
  const item = (state: "planned" | "working"): MenuItem => ({
    label: W.stageState[state],
    current: stage.state === state,
    onPick: () => change({ state }),
  });
  const items = [
    item("planned"),
    item("working"),
    {
      label: O.drop,
      divider: true,
      current: stage.state === "dropped",
      onPick: () => nav.open({ kind: "ours", name: "vazgec", about: stage.id }),
    },
  ];
  return (
    <>
      <Menu label={W.column.state} words={children} items={items} />
      <Failed error={act.error} />
    </>
  );
}

/** Another day has a window of its own: it says what the customer is asked. */
function DayEdit({ stage, children }: { stage: HubStageShort; children: ReactNode }) {
  const nav = useHubNav();
  return (
    <button
      type="button"
      title={O.newDay}
      onPointerDown={press.onPointerDown}
      onClick={() => nav.open({ kind: "ours", name: "tarih", about: stage.id })}
      className={`${wordTrigger} whitespace-nowrap`}
    >
      {children}
    </button>
  );
}

function ApproverEdit({ stage, children }: { stage: HubStageShort; children: ReactNode }) {
  const { data } = useQuery(peopleQuery);
  const { change, act } = useChange("stage", stage);
  const items: MenuItem[] = (data?.theirs ?? []).map((one) => ({
    label: nameOf(one),
    current: one.id === stage.approver?.id,
    onPick: () => change({ approver: one.id }),
  }));
  if (stage.approver)
    items.push({ label: O.nobody, divider: true, onPick: () => change({ approver: null }) });
  return (
    <>
      <Menu
        label={W.approver}
        words={stage.approver ? children : <span className="text-grey-5">{O.pickApprover}</span>}
        items={items}
      />
      <Failed error={act.error} />
    </>
  );
}
