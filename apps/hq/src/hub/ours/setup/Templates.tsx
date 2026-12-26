// /musteriler/sablonlar: what a plan of each product starts from. All products on one line of working days, one of them
// open under it. A save is a new version; a plan that was laid keeps the version it has.

import { useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { H1 } from "../../../ui/bits.js";
import { Button } from "../../../ui/parts/Button.js";
import { Field } from "../../../ui/parts/Field.js";
import { Pick } from "../../../ui/parts/Pick.js";
import { dayMonth, placeInTime } from "../../dates.js";
import { usePageTitle } from "../../Frame.js";
import { useTyped } from "../../kept.js";
import { useLook } from "../../look.js";
import { Mark } from "../../Mark.js";
import { useNarrow } from "../../narrow.js";
import { nameOf } from "../../People.js";
import { ProductName } from "../../ProductName.js";
import { Quiet, Reading } from "../../windows/bits.js";
import { ALL } from "../place.js";
import { O } from "../words.js";
import { sayFailure, type Template, templatesQuery, useSaveTemplate, wordOf } from "./api.js";
import { Lanes } from "./Lanes.js";
import {
  daysOf,
  type Editing,
  faultsOf,
  fileOf,
  inOrder,
  newKey,
  rowsFrom,
  type StageRow,
} from "./rows.js";
import { S } from "./words.js";

/** A page beside all customers: its name, the way back, and what is on it. */
export function DeskPage({
  name,
  actions,
  children,
}: {
  name: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  usePageTitle(name);
  useLook("light");
  return (
    <main className="mx-auto grid w-full max-w-360 content-start gap-6 px-4.5 py-6 max-rail:p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button kind="icon" icon="back" label={O.toAll} href={ALL} />
        <H1 className="text-title outline-none">{name}</H1>
        {actions && <div className="ml-auto flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </main>
  );
}

/** The first field that says what is missing takes the hand, and comes into view. */
export function toFirstFault(within: HTMLElement | null) {
  const field = within?.querySelector<HTMLElement>('[aria-invalid="true"], [data-missing] button');
  field?.focus({ preventScroll: true });
  field?.scrollIntoView?.({ block: "center" });
}

/** What was typed and not saved, kept in this tab until it is saved or given up. */
function useEditing(product: string | undefined) {
  const [raw, set] = useTyped(`template.${product ?? ""}`);
  let editing: Editing | null = null;
  try {
    editing = raw === "" ? null : (JSON.parse(raw) as Editing);
  } catch {
    // Not a text of ours: as if nothing was typed.
  }
  return [editing, (next: Editing | null) => set(next ? JSON.stringify(next) : "")] as const;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The template's own order of keys, so that two files compare as texts. */
const plain = (one: Template) => fileOf(rowsFrom(one.file));

export function Templates() {
  const query = useQuery(templatesQuery);
  const all = query.data?.templates ?? [];
  const [picked, pick] = useState<string>();
  const open = all.find((one) => one.product === picked) ?? all[0];
  const [editing, edit] = useEditing(open?.product);
  const narrow = useNarrow();
  const rows = editing?.rows ?? (open ? rowsFrom(open.file) : []);

  const lanes = all.map((one) => {
    const mine = one === open ? inOrder(rows) : rowsFrom(one.file);
    const marks = mine.flatMap((row) => {
      const at = daysOf(row.days);
      return at === null
        ? []
        : [{ key: row.key, at, said: [row.name.trim(), S.dayN(at)].filter(Boolean).join(", ") }];
    });
    return {
      ...{ key: one.product, product: one.product, from: 0, marks },
      line: S.size(mine.length, marks.at(-1)?.at ?? 0),
    };
  });
  const last = Math.max(10, ...lanes.flatMap((lane) => lane.marks.map((one) => one.at)));
  return (
    <DeskPage name={S.templates}>
      {!query.data ? (
        <Reading query={query} blocks={["h-80 w-full", "h-80 w-full"]} />
      ) : !open ? (
        <Quiet>{S.noTemplates}</Quiet>
      ) : (
        <>
          {narrow ? (
            <div className="flex flex-wrap gap-1.5">
              {all.map((one) => (
                <Pick
                  key={one.product}
                  on={one === open}
                  label={S.open(one.product)}
                  onPress={() => pick(one.product)}
                  className="h-10 px-3"
                >
                  <ProductName product={one.product} />
                </Pick>
              ))}
            </div>
          ) : (
            <div className="border border-grey-2 bg-grey-1 px-5 pt-3 pb-1">
              <Lanes
                lanes={lanes}
                from={0}
                to={last}
                title={S.days}
                ticks={(width) => {
                  const every =
                    [5, 10, 20, 50, 100, 200].find((n) => (width * n) / last > 70) ?? 400;
                  return Array.from({ length: Math.floor(last / every) + 1 }, (_, i) => ({
                    at: i * every,
                    label: i === 0 ? S.start : String(i * every),
                  })).filter(({ at }) => at === 0 || last - at > last * 0.03);
                }}
                chosen={open.product}
                onChoose={{ label: (lane) => S.open(lane.product), pick }}
              />
            </div>
          )}
          <Editor key={open.product} template={open} editing={editing} rows={rows} onEdit={edit} />
        </>
      )}
    </DeskPage>
  );
}

function Editor({
  template,
  editing,
  rows,
  onEdit,
}: {
  template: Template;
  editing: Editing | null;
  rows: StageRow[];
  onEdit: (next: Editing | null) => void;
}) {
  const save = useSaveTemplate();
  const [tried, setTried] = useState(false);
  const faults = faultsOf(rows);
  const shown = tried ? faults : {};
  const changed =
    editing !== null && (Object.keys(faults).length > 0 || !same(fileOf(rows), plain(template)));
  const behind = editing !== null && editing.from !== template.n;
  const change = (next: StageRow[]) => {
    if (save.status !== "pending") save.reset();
    onEdit({ from: editing?.from ?? template.n, rows: next });
  };
  const { isSuccess, reset } = save;
  useEffect(() => {
    if (!isSuccess) return;
    const later = setTimeout(reset, 2000);
    return () => clearTimeout(later);
  }, [isSuccess, reset]);

  const box = useRef<HTMLElement>(null);
  const send = () => {
    flushSync(() => setTried(true));
    if (Object.keys(faults).length > 0) return toFirstFault(box.current);
    save.mutate(
      { product: template.product, from: editing?.from ?? template.n, file: fileOf(rows) },
      {
        onSuccess: () => {
          setTried(false);
          onEdit(null);
        },
      },
    );
  };
  const failed = save.error && wordOf(save.error) !== "changed" ? sayFailure(save.error) : null;
  return (
    <section
      ref={box}
      aria-label={template.product}
      data-product={template.product}
      className="grid border border-grey-2 bg-grey-1 px-5 pb-5 max-rail:px-4"
    >
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-x-6 gap-y-3 bg-grey-1 py-5 max-rail:py-3">
        <h2 className="text-head">
          <ProductName product={template.product} />
        </h2>
        <Versions template={template} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {editing && (
            <Button
              label={S.undo}
              onPress={() => {
                save.reset();
                setTried(false);
                onEdit(null);
              }}
            />
          )}
          <Button
            kind="main"
            label={S.save}
            loading={save.isPending}
            done={save.isSuccess && !editing ? S.saved : undefined}
            closed={!changed || behind}
            onPress={send}
          />
        </div>
      </header>
      {(behind || failed) && (
        <p role="alert" className="mb-5 bg-(--nw-late-soft) px-3 py-2 text-(--nw-late-word)">
          {behind ? S.behind : failed}
        </p>
      )}
      <ol className="grid">
        {rows.map((row, i) => (
          <Stage
            key={row.key}
            n={i + 1}
            product={template.product}
            row={row}
            faults={shown}
            alone={rows.length === 1}
            onChange={(next) => change(rows.map((one) => (one === row ? next : one)))}
            onRemove={() => change(rows.filter((one) => one !== row))}
            onPlace={() => {
              const next = inOrder(rows);
              if (next.some((one, at) => one !== rows[at])) change(next);
            }}
          />
        ))}
      </ol>
      <div>
        <Button
          icon="plus"
          label={S.addStage}
          onPress={() =>
            change([...rows, { key: newKey(), name: "", days: "", deliveries: [], tests: [] }])
          }
        />
      </div>
    </section>
  );
}

function Versions({ template: { n, by, at, used } }: { template: Template }) {
  return (
    <div className="grid gap-0.5 text-grey-5">
      <span>
        {S.version(n)}, {by ? `${nameOf(by)}, ${dayMonth(placeInTime(at).day)}` : S.first}
      </span>
      {used.length === 0 ? (
        <span>{S.unused}</span>
      ) : (
        used.map((one) => (
          <span key={one.n} title={one.customers.map((c) => c.name).join(", ")}>
            {S.usedBy(one.n, one.customers.length)}
          </span>
        ))
      )}
    </div>
  );
}

function Stage({
  n,
  product,
  row,
  faults,
  alone,
  onChange,
  onRemove,
  onPlace,
}: {
  n: number;
  product: string;
  row: StageRow;
  faults: Record<string, string>;
  alone: boolean;
  onChange: (next: StageRow) => void;
  onRemove: () => void;
  /** The day is typed to its end: the row goes where the day puts it. */
  onPlace: () => void;
}) {
  const what = row.name.trim() || S.stageN(n);
  const put = (part: Partial<StageRow>) => onChange({ ...row, ...part });
  return (
    <li
      aria-label={what}
      className="grid grid-cols-[minmax(0,1fr)_36px] items-start gap-x-6 gap-y-4 border-t border-grey-2 py-5 rail:grid-cols-[34px_minmax(0,1fr)_36px]"
    >
      <span className="rail:pt-6.5">
        <Mark look="working" n={n} product={product} />
      </span>
      <div className="grid min-w-0 items-start gap-x-6 gap-y-6 max-rail:order-last max-rail:col-span-2 bar:grid-cols-[minmax(0,5fr)_minmax(0,5fr)_minmax(0,7fr)]">
        <div className="grid grid-cols-[minmax(0,1fr)_92px] items-start gap-2">
          <Field
            label={S.stage}
            value={row.name}
            max={200}
            keepOnEsc
            error={faults[`${row.key}.name`]}
            onChange={(name) => put({ name })}
          />
          {/* biome-ignore lint/a11y/noStaticElementInteractions: it listens to the field inside being left. */}
          <div onBlur={onPlace}>
            <Field
              label={S.days}
              value={row.days}
              max={3}
              keepOnEsc
              error={faults[`${row.key}.days`]}
              onChange={(days) => put({ days })}
              onSend={onPlace}
            />
          </div>
        </div>
        <Items
          name={S.deliveries}
          add={S.addDelivery}
          onAdd={() => put({ deliveries: [...row.deliveries, { key: newKey(), name: "" }] })}
        >
          {row.deliveries.map((one, i) => (
            <Item
              key={one.key}
              what={one.name.trim() || `${S.delivery} ${i + 1}`}
              onRemove={() => put({ deliveries: row.deliveries.filter((d) => d !== one) })}
            >
              <Field
                hideLabel
                label={`${S.delivery} ${i + 1}`}
                value={one.name}
                max={200}
                keepOnEsc
                onChange={(name) =>
                  put({ deliveries: row.deliveries.map((d) => (d === one ? { ...d, name } : d)) })
                }
                className="flex-1"
              />
            </Item>
          ))}
        </Items>
        <Items
          name={S.tests}
          add={S.addTest}
          onAdd={() => put({ tests: [...row.tests, { key: newKey(), sentence: "", limit: "" }] })}
        >
          {row.tests.map((one, i) => {
            const set = (part: Partial<typeof one>) =>
              put({ tests: row.tests.map((t) => (t === one ? { ...t, ...part } : t)) });
            return (
              <Item
                key={one.key}
                what={one.sentence.trim() || `${S.test} ${i + 1}`}
                onRemove={() => put({ tests: row.tests.filter((t) => t !== one) })}
              >
                <Field
                  hideLabel
                  label={`${S.test} ${i + 1}`}
                  value={one.sentence}
                  max={300}
                  keepOnEsc
                  error={faults[`${row.key}/${one.key}.sentence`]}
                  onChange={(sentence) => set({ sentence })}
                  className="flex-1"
                />
                <Field
                  hideLabel
                  label={`${S.limit}: ${one.sentence.trim() || `${S.test} ${i + 1}`}`}
                  example={S.limit}
                  value={one.limit}
                  max={16}
                  keepOnEsc
                  error={faults[`${row.key}/${one.key}.limit`]}
                  onChange={(limit) => set({ limit })}
                  className="w-20"
                />
              </Item>
            );
          })}
        </Items>
      </div>
      <span className="justify-self-end rail:pt-6.5">
        {!alone && <Button kind="icon" glyph={X} label={S.takeOut(what)} onPress={onRemove} />}
      </span>
    </li>
  );
}

function Items({
  name,
  add,
  onAdd,
  children,
}: {
  name: string;
  add: string;
  onAdd: () => void;
  children: ReactNode;
}) {
  return (
    <section aria-label={name} className="grid min-w-0 gap-2.5">
      <div className="flex h-4 items-center justify-between gap-3">
        <h3 className="font-medium">{name}</h3>
        <Button kind="icon" glyph={Plus} label={add} onPress={onAdd} />
      </div>
      {children}
    </section>
  );
}

function Item({
  what,
  onRemove,
  children,
}: {
  what: string;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-1">
      {children}
      <Button kind="icon" glyph={X} label={S.takeOut(what)} onPress={onRemove} className="mt-0.5" />
    </div>
  );
}
