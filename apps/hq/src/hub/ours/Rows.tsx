// The rows one of us works in: the stages of a product in the plan, and what is handed over and tested in a stage. Each
// can be moved, taken out and added to where it stands.

import type { HubOursEdit, HubProduct, HubStage } from "@hq/contracts";
import { ArrowDownToLine, ArrowUpRight, ChevronRight, FileText } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Menu, type MenuItem } from "../../ui/parts/Menu.js";
import { Pick } from "../../ui/parts/Pick.js";
import { WriteLine } from "../../ui/parts/WriteLine.js";
import { stageWindow } from "../address.js";
import { fileHref } from "../api.js";
import { useHubNav } from "../nav.js";
import { isClosed } from "../stages.js";
import type { HubTools } from "../tools.js";
import { WinLink } from "../WinLink.js";
import { useFrame } from "../windows/bits.js";
import { TryLine } from "../windows/StageWindow.js";
import { W } from "../words.js";
import { useDrafts, useOursAct } from "./api.js";
import { dayFrom, written } from "./days.js";
import { draftOf } from "./drafts.js";
import { Edit, Failed, numberFrom, useChange } from "./Edit.js";
import { DROP, type Order, useOrder } from "./order.js";
import { O } from "./words.js";

type Props<K extends keyof HubTools> = HubTools[K] extends React.ComponentType<infer P> ? P : never;

/** Up and down, for a menu. */
const moves = (order: Order, id: string): MenuItem[] =>
  ([-1, 1] as const).flatMap((by) => {
    const go = order.step(id, by);
    return go ? [{ label: by < 0 ? O.up : O.down, onPick: go }] : [];
  });

/** Changes a row, and takes back what was changed in it. */
function useRow(object: "stage" | "delivery" | "test", id: string) {
  const drafts = useDrafts();
  const back = useOursAct("take_back");
  const { change, act } = useChange(object, { id });
  const draft = draftOf(drafts, id);
  return {
    change,
    error: act.error ?? back.error,
    /** It is not there for the customer yet. */
    made: draft?.object_id === null,
    removed: draft?.change.removed === true,
    undo: draft && (() => back.mutate({ drafts: [draft.id] })),
  };
}
const useOrderOf = (object: "stage" | "delivery" | "test", ids: string[]) => {
  const act = useOursAct("edit");
  const order = useOrder(ids, (id, after) =>
    act.mutate({ object, id, change: { after } } as HubOursEdit),
  );
  return { order, error: act.error };
};

// ---------- the stages of a product ----------

export function Stages({ product, shown, className, row }: Props<"Stages">) {
  const ids = product.stages.map((one) => one.id);
  const { order, error } = useOrderOf("stage", ids);
  /** Behind which a new one is written now. Null: none is. */
  const [adding, setAdding] = useState<string | "last" | null>(null);
  const last = ids.at(-1) ?? null;
  const add = (after: string | null) => (
    <NewStage product={product} after={after} onEnd={() => setAdding(null)} />
  );
  return (
    <>
      <ol className={className}>
        {shown.map((stage) => (
          <li key={stage.id} {...order.at(stage.id)} className={`border-b border-grey-2 ${DROP}`}>
            <StageLine stage={stage} order={order} onAdd={() => setAdding(stage.id)}>
              {row(stage)}
            </StageLine>
            {adding === stage.id && add(stage.id)}
          </li>
        ))}
      </ol>
      <Failed error={error} />
      {adding === "last" ? (
        add(last)
      ) : (
        <Button
          icon="plus"
          label={O.addStage}
          onPress={() => setAdding("last")}
          className="mt-3 border-transparent"
        />
      )}
    </>
  );
}

function StageLine({
  stage,
  order,
  onAdd,
  children,
}: {
  stage: HubProduct["stages"][number];
  order: Order;
  onAdd: () => void;
  children: ReactNode;
}) {
  const nav = useHubNav();
  const { made, undo, error } = useRow("stage", stage.id);
  const open = isClosed(stage) && !undo;
  const items: MenuItem[] = [
    ...(open ? [] : moves(order, stage.id)),
    { label: O.addUnder, onPick: onAdd },
    ...(undo ? [{ label: made ? O.remove : O.undo, divider: true, onPick: undo }] : []),
    ...(made || isClosed(stage)
      ? []
      : [
          {
            label: O.drop,
            divider: !undo,
            onPick: () => nav.open({ kind: "ours" as const, name: "vazgec", about: stage.id }),
          },
        ]),
  ];
  return (
    <div className={`relative flex items-center ${made ? "bg-grey-1" : ""}`}>
      <span className="absolute inset-y-0 -left-4 grid max-rail:hidden">
        {!open && order.handle(stage.id, stage.name)}
      </span>
      <div className="min-w-0 flex-1">
        {children}
        <Failed error={error} />
      </div>
      <Menu dots label={O.more(stage.name)} items={items} />
      <WinLink
        to={stageWindow(stage)}
        className="grid size-8 flex-none place-items-center text-grey-5 hov:bg-grey-2 hov:text-paper"
      >
        <ChevronRight aria-hidden="true" size={18} strokeWidth={2} />
        <span className="sr-only">{O.open(stage.name)}</span>
      </WinLink>
    </div>
  );
}

/** A new stage: its name and its day, in the row it will have. */
function NewStage({
  product,
  after,
  onEnd,
}: {
  product: HubProduct;
  after: string | null;
  onEnd: () => void;
}) {
  const { today } = useFrame();
  const act = useOursAct("edit");
  const [name, setName] = useState("");
  const [said, setSaid] = useState("");
  const [asked, setAsked] = useState(false);
  const day = dayFrom(said, today);
  const send = () => {
    setAsked(true);
    if (!name.trim() || !day) return;
    act.mutate(
      { object: "stage", change: { product_id: product.id, name: name.trim(), day, after } },
      { read: onEnd },
    );
  };
  return (
    <div className="grid gap-1 border-b border-grey-2 bg-grey-1 px-2 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <WriteLine
          {...{ label: O.name, example: O.addStage, value: name, max: 200 }}
          onChange={setName}
          onEnter={send}
          onEsc={onEnd}
          className="flex-1"
        />
        <WriteLine
          {...{ label: O.day, example: "14 Ocak", value: said, focus: false }}
          wrong={asked && !day}
          onChange={setSaid}
          onEnter={send}
          onEsc={onEnd}
          className="w-32"
        />
        <Button kind="main" label={W.add} loading={act.isPending} onPress={send} />
        <Button label={W.giveUp} onPress={onEnd} />
      </div>
      {asked && !day && (
        <span role="alert" className="text-(--nw-late-word)">
          {O.badDay}
        </span>
      )}
      <Failed error={act.error} />
    </div>
  );
}

// ---------- in the window of a stage ----------

/** A row there: its handle, its words, what else can be done. One that is taken out says so until it is taken back. */
function Item({
  name,
  id,
  object,
  order,
  items = [],
  children,
}: {
  name: string;
  id: string;
  object: "delivery" | "test";
  order: Order | null;
  items?: MenuItem[];
  children: ReactNode;
}) {
  const { change, removed, undo, error } = useRow(object, id);
  const line = `border-b border-grey-2 last:border-b-0 ${DROP}`;
  if (removed)
    return (
      <li className={`flex items-center gap-3 py-3 ${line}`}>
        <s className="min-w-0 flex-1 text-grey-5">{name}</s>
        <Button label={O.undo} onPress={undo} />
      </li>
    );
  return (
    <li {...order?.at(id)} className={line}>
      <div className="flex items-start gap-1 py-3">
        <span className="-ml-5 flex-none pt-1 max-rail:hidden">{order?.handle(id, name)}</span>
        <div className="min-w-0 flex-1">
          {children}
          <Failed error={error} />
        </div>
        {order && (
          <Menu
            dots
            small
            label={O.more(name)}
            items={[
              ...items,
              ...moves(order, id),
              { label: O.remove, divider: true, onPick: () => change({ removed: true }) },
            ]}
          />
        )}
      </div>
    </li>
  );
}

/** A line under a list that begins a new row: a press, the words, Enter. */
function AddLine({
  label,
  error,
  onAdd,
}: {
  label: string;
  error: unknown;
  onAdd: (text: string, then: () => void) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  if (text === null)
    return (
      <Button
        icon="plus"
        label={label}
        onPress={() => setText("")}
        className="-ml-3 justify-self-start border-transparent"
      />
    );
  const add = () => text.trim() && onAdd(text.trim(), () => setText(""));
  return (
    <div className="grid gap-1">
      <div className="flex gap-2">
        <WriteLine
          {...{ label, example: label, value: text, max: 200 }}
          onChange={setText}
          onEnter={add}
          onEsc={() => setText(null)}
        />
        <Button label={W.add} closed={text.trim() === ""} onPress={add} />
      </div>
      <Failed error={error} />
    </div>
  );
}

export function Deliveries({ stage }: { stage: HubStage }) {
  const closed = isClosed(stage);
  const { order, error } = useOrderOf(
    "delivery",
    stage.deliveries.map((one) => one.id),
  );
  const act = useOursAct("edit");
  return (
    <div className="-mt-1 grid gap-3">
      <ul className="grid">
        {stage.deliveries.map((one) => (
          <Delivery key={one.id} one={one} order={closed ? null : order} />
        ))}
      </ul>
      <Failed error={error} />
      {!closed && (
        <AddLine
          label={O.addDelivery}
          error={act.error}
          onAdd={(name, then) =>
            act.mutate({ object: "delivery", change: { stage_id: stage.id, name } }, { read: then })
          }
        />
      )}
    </div>
  );
}

function Delivery({ one, order }: { one: HubStage["deliveries"][number]; order: Order | null }) {
  const [linking, setLinking] = useState(false);
  const { change } = useChange("delivery", one);
  const at = one.file
    ? { href: fileHref(one.file.no), download: one.file.name, icon: ArrowDownToLine }
    : one.link
      ? { href: one.link, target: "_blank", rel: "noreferrer", icon: ArrowUpRight }
      : null;
  const { icon: Icon = ArrowUpRight, ...link } = at ?? { href: "" };
  const word = <span className="text-grey-5">{W.deliveryState[one.state]}</span>;
  const line = one.line && <span className="text-grey-5">{one.line}</span>;
  return (
    <Item
      {...{ name: one.name, id: one.id, object: "delivery", order }}
      items={[{ label: O.link, onPick: () => setLinking(true) }]}
    >
      <div className="flex gap-3">
        <FileText
          aria-hidden="true"
          size={20}
          strokeWidth={1.6}
          className={`mt-0.5 flex-none ${at ? "text-(--p-word)" : "text-grey-4"}`}
        />
        <div className="grid min-w-0 flex-1 justify-items-start gap-0.5">
          {order ? (
            <>
              <Edit what={{ of: "delivery", row: one, field: "name" }}>{one.name}</Edit>
              <Edit what={{ of: "delivery", row: one, field: "line" }}>{line}</Edit>
              <Edit what={{ of: "delivery", row: one, field: "state" }}>{word}</Edit>
            </>
          ) : (
            <>
              <span>{one.name}</span>
              {line ?? word}
            </>
          )}
          {linking && (
            <LinkLine
              link={one.link ?? ""}
              onEnd={() => setLinking(false)}
              onSave={(next) => change({ link: next })}
            />
          )}
        </div>
        {at && (
          <a {...link} className="grid size-6 flex-none place-items-center hov:bg-grey-2">
            <Icon aria-hidden="true" size={18} strokeWidth={1.6} />
            <span className="sr-only">{O.open(one.name)}</span>
          </a>
        )}
      </div>
    </Item>
  );
}

function LinkLine({
  link,
  onEnd,
  onSave,
}: {
  link: string;
  onEnd: () => void;
  onSave: (link: string | null) => void;
}) {
  const [text, setText] = useState(link);
  const [wrong, setWrong] = useState(false);
  const save = () => {
    const next = text.trim();
    if (next !== "" && !(URL.canParse(next) && next.startsWith("https://"))) return setWrong(true);
    if (next !== link) onSave(next || null);
    onEnd();
  };
  return (
    <span className="grid w-full gap-1">
      <WriteLine
        {...{ label: O.link, example: "https://", value: text, max: 2000, wrong }}
        onChange={setText}
        onEnter={save}
        onEsc={onEnd}
      />
      {wrong && (
        <span role="alert" className="text-(--nw-late-word)">
          {O.badLink}
        </span>
      )}
    </span>
  );
}

export function Tests({ stage }: { stage: HubStage }) {
  const closed = isClosed(stage);
  const { order, error } = useOrderOf(
    "test",
    stage.tests.map((one) => one.id),
  );
  const act = useOursAct("edit");
  return (
    <div className="-mt-1 grid gap-3">
      <ul className="grid">
        {stage.tests.map((one) => (
          <Test key={one.id} one={one} order={closed ? null : order} />
        ))}
      </ul>
      <Failed error={error} />
      {!closed && (
        <AddLine
          label={O.addTest}
          error={act.error}
          onAdd={(sentence, then) =>
            act.mutate({ object: "test", change: { stage_id: stage.id, sentence } }, { read: then })
          }
        />
      )}
    </div>
  );
}

function Test({ one, order }: { one: HubStage["tests"][number]; order: Order | null }) {
  const drafts = useDrafts();
  const { change } = useChange("test", one);
  const [writing, setWriting] = useState(false);
  const last = one.results.at(-1);
  /** The last try is only ours yet: it can be taken out again. */
  const fresh = Boolean(draftOf(drafts, one.id)?.change.result);
  // A test that was tried before the customer's eyes keeps its words.
  const tried = one.results.length > (fresh ? 1 : 0);
  return (
    <Item
      {...{ name: one.sentence, id: one.id, object: "test", order }}
      items={[
        { label: O.writeResult, onPick: () => setWriting(true) },
        ...(fresh ? [{ label: O.undo, onPick: () => change({ result: null }) }] : []),
      ]}
    >
      <div className="grid justify-items-stretch gap-2">
        <span className="font-medium">
          {order && !tried ? (
            <Edit what={{ of: "test", row: one, field: "sentence" }}>{one.sentence}</Edit>
          ) : (
            one.sentence
          )}
        </span>
        {last && (
          <div className={fresh ? "border border-dashed border-grey-4 p-2" : ""}>
            <TryLine one={last} limit={one.limit} />
          </div>
        )}
        {order && !last && (
          <span className="text-grey-5">
            <Edit what={{ of: "test", row: one, field: "limit" }}>
              {one.limit !== null && W.limit(W.number(one.limit))}
            </Edit>
          </span>
        )}
        {writing ? (
          <ResultForm
            outOf={last?.out_of ?? null}
            onEnd={() => setWriting(false)}
            onSave={(result) => change({ result }, { read: () => setWriting(false) })}
          />
        ) : (
          order &&
          !last && (
            <Button
              label={O.writeResult}
              onPress={() => setWriting(true)}
              className="justify-self-start"
            />
          )
        )}
      </div>
    </Item>
  );
}

type Result = { day: string; passed: boolean; result: number | null; out_of: number | null };
/** Passed or not, the number it reached, out of how many, and the day. */
function ResultForm({
  outOf,
  onEnd,
  onSave,
}: {
  outOf: number | null;
  onEnd: () => void;
  onSave: (result: Result) => void;
}) {
  const { today } = useFrame();
  const [passed, setPassed] = useState(true);
  const [n, setN] = useState("");
  const [of, setOf] = useState(outOf === null ? "" : `${outOf}`);
  const [said, setSaid] = useState(written(today, today));
  const [wrong, setWrong] = useState<string | null>(null);
  const save = () => {
    const [result, out_of] = [n, of].map((one) => (one.trim() === "" ? null : numberFrom(one)));
    // A test was tried on a day that has been: "24 Aralık" is this year's.
    const found = dayFrom(said, today);
    const day =
      found && found > today ? `${Number(found.slice(0, 4)) - 1}${found.slice(4)}` : found;
    if ((n.trim() !== "" && result === null) || (of.trim() !== "" && out_of === null))
      return setWrong(O.badNumber);
    if (!day) return setWrong(O.badDay);
    // "Out of how many" says nothing without the number that was reached.
    onSave({
      day,
      passed,
      result: result ?? null,
      out_of: result === null ? null : (out_of ?? null),
    });
  };
  const keys = { onEnter: save, onEsc: onEnd, focus: false };
  return (
    <div className="grid gap-2 border border-dashed border-grey-4 p-3">
      {/* biome-ignore lint/a11y/useSemanticElements: on and off buttons, one of them is on. */}
      <div role="group" aria-label={O.result} className="flex gap-1.5">
        {([true, false] as const).map((one) => (
          <Pick
            key={`${one}`}
            on={passed === one}
            label={one ? W.passed : W.failedTest}
            onPress={() => setPassed(one)}
            className="h-8 px-3"
          >
            {one ? W.passed : W.failedTest}
          </Pick>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <WriteLine
          {...keys}
          label={O.result}
          example={O.result}
          value={n}
          onChange={setN}
          className="w-20"
        />
        <span className="text-grey-5">/</span>
        <WriteLine
          {...keys}
          label={O.outOf}
          example={O.outOf}
          value={of}
          onChange={setOf}
          className="w-20"
        />
        <WriteLine {...keys} label={O.day} value={said} onChange={setSaid} className="w-32" />
      </div>
      {wrong && (
        <span role="alert" className="text-(--nw-late-word)">
          {wrong}
        </span>
      )}
      <div className="flex gap-2">
        <Button kind="main" label={O.save} onPress={save} />
        <Button label={W.giveUp} onPress={onEnd} />
      </div>
    </div>
  );
}
