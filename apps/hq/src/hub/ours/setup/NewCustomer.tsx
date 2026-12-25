// /musteriler/yeni: one form, and beside it the plan it makes, growing as the form is filled. One press makes the
// customer whole. Nobody is invited by it.

import type { HubPlanReply } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ErrorLine } from "../../../ui/parts/Busy.js";
import { Button } from "../../../ui/parts/Button.js";
import { Field } from "../../../ui/parts/Field.js";
import { Pick } from "../../../ui/parts/Pick.js";
import {
  addDays,
  dayMonth,
  daysBetween,
  mondayOf,
  monthOf,
  placeInTime,
  shortDay,
  yearOf,
} from "../../dates.js";
import { useTyped } from "../../kept.js";
import { useNarrow } from "../../narrow.js";
import { outside } from "../../nav.js";
import { CompanyMark } from "../../People.js";
import { PRODUCTS, ProductName } from "../../ProductName.js";
import { monthsIn } from "../../stages.js";
import { Quiet, Reading } from "../../windows/bits.js";
import { ALL } from "../place.js";
import { planQuery, sayFailure, templatesQuery, useMakeCustomer, wordOf } from "./api.js";
import { bodyOf, type Chosen, type Form, missingIn, planAsk, shortOf } from "./form.js";
import { Lanes } from "./Lanes.js";
import { DeskPage, toFirstFault } from "./Templates.js";
import { S } from "./words.js";

/** The Monday of next week. */
const nextMonday = () => addDays(mondayOf(placeInTime(new Date().toISOString()).day), 7);
const empty = (): Form => ({
  ...{ name: "", short: null, person: "", title: "", email: "" },
  ...{ start: nextMonday(), products: [], note: "" },
});

/** What was typed stays in this tab until the customer is made. */
function useForm() {
  const [raw, set] = useTyped("new-customer");
  let form = empty();
  try {
    if (raw !== "") form = { ...form, ...(JSON.parse(raw) as Partial<Form>) };
  } catch {
    // Not a text of ours: as if nothing was typed.
  }
  const put = (part: Partial<Form>) => set(JSON.stringify({ ...form, ...part }));
  return { form, put, begun: raw !== "", forget: () => set("") };
}

export function NewCustomer() {
  const templates = useQuery(templatesQuery);
  return (
    <DeskPage name={S.add}>
      {templates.data ? (
        <Filling
          versions={new Map(templates.data.templates.map((one) => [one.product, one.n]))}
          sizes={
            new Map(
              templates.data.templates.map((one) => [
                one.product,
                S.size(one.file.stages.length, one.file.stages.at(-1)?.working_days ?? 0),
              ]),
            )
          }
        />
      ) : (
        <Reading query={templates} blocks={["h-120 w-full"]} />
      )}
    </DeskPage>
  );
}

function Filling({
  versions,
  sizes,
}: {
  versions: ReadonlyMap<string, number>;
  sizes: ReadonlyMap<string, string>;
}) {
  const { form, put, begun, forget } = useForm();
  const [tried, setTried] = useState(false);
  const make = useMakeCustomer();
  const box = useRef<HTMLFormElement>(null);
  // Those with a template first, then the others we have.
  const all = [...versions.keys(), ...PRODUCTS.filter((one) => !versions.has(one))];
  const bare = new Set(all.filter((one) => !versions.has(one)));
  const plan = useQuery(planQuery(planAsk(form, bare)));
  const laid = form.products.length > 0 ? plan.data : undefined;

  const word = wordOf(make.error);
  const missing = missingIn(form, bare);
  const taken = word === "short_taken" && make.variables?.short === shortOf(form);
  const shown: Record<string, string> = {
    ...(tried ? missing : {}),
    ...(taken ? { short: S.needNew.shortTaken } : {}),
  };
  const failed =
    word === "changed" ? S.planChanged : make.error && !taken ? sayFailure(make.error) : null;

  const send = () => {
    flushSync(() => setTried(true));
    if (Object.keys(missing).length > 0) return toFirstFault(box.current);
    make.mutate(bodyOf(form, versions, bare), {
      onSuccess: ({ short }) => {
        setTried(false);
        forget();
        outside.go(`${ALL}/${short}`);
      },
      onError: (error) => {
        if (wordOf(error) === "short_taken") setTimeout(() => toFirstFault(box.current));
      },
    });
  };
  const pick = (product: string) => {
    const there = form.products.some((one) => one.product === product);
    // In the order of the list, which is the order they are laid in.
    const next = all.flatMap((key): Chosen[] => {
      const now = form.products.find((one) => one.product === key);
      if (key === product) return there ? [] : [{ product: key }];
      return now ? [now] : [];
    });
    put({ products: next });
  };
  const change = (product: string, part: Partial<Chosen>) =>
    put({
      products: form.products.map((one) => (one.product === product ? { ...one, ...part } : one)),
    });

  const text = (key: "name" | "person" | "title" | "email", label: string, max = 200) => (
    <Field
      label={label}
      value={form[key]}
      max={max}
      keepOnEsc
      error={shown[key]}
      onChange={(value) => put({ [key]: value })}
    />
  );
  return (
    <div className="grid items-start gap-6 bar:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <form
        ref={box}
        noValidate
        onSubmit={(event) => event.preventDefault()}
        className="grid gap-7 border border-grey-2 bg-grey-1 p-5 max-rail:p-4"
      >
        <Pair>
          {text("name", S.company)}
          <Field
            label={S.short}
            value={shortOf(form)}
            max={40}
            keepOnEsc
            error={shown.short}
            onChange={(short) => put({ short })}
          />
        </Pair>
        <Pair>
          {text("person", S.person)}
          {text("title", S.personTitle)}
        </Pair>
        <Pair>
          {text("email", S.email, 320)}
          <Field
            kind="day"
            label={S.startDay}
            value={form.start}
            keepOnEsc
            error={shown.start}
            onChange={(start) => put({ start })}
          />
        </Pair>
        <section
          aria-label={S.products}
          data-missing={shown.products ? "" : undefined}
          className="grid gap-1.5"
        >
          <h2 className="pb-0.5 font-medium">{S.products}</h2>
          {all.map((product) => {
            const at = form.products.findIndex((one) => one.product === product);
            const mine = form.products[at];
            const from = laid?.products.find((one) => one.product === product)?.start ?? "";
            return (
              <div key={product} className="grid gap-2.5">
                <Pick
                  on={mine !== undefined}
                  label={product}
                  onPress={() => pick(product)}
                  className="min-h-11 justify-between gap-3 px-3"
                >
                  <ProductName product={product} />
                  <span className="truncate text-grey-5">{sizes.get(product)}</span>
                </Pick>
                {mine && (at > 0 || bare.has(product)) && (
                  <div className="mb-3 grid gap-x-3 gap-y-5 pl-3 rail:grid-cols-2">
                    {at > 0 ? (
                      <Field
                        kind="day"
                        label={S.startOf(product)}
                        value={mine.start ?? from}
                        keepOnEsc
                        onChange={(start) => change(product, { start: start || undefined })}
                      />
                    ) : null}
                    {bare.has(product) && (
                      <Field
                        kind="day"
                        label={S.endOf(product)}
                        value={mine.end ?? ""}
                        keepOnEsc
                        error={shown[`${product}.end`]}
                        onChange={(end) => change(product, { end: end || undefined })}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {shown.products && (
            <div className="relative">
              <ErrorLine>{shown.products}</ErrorLine>
            </div>
          )}
        </section>
        <Field
          kind="many"
          label={S.note}
          example={S.noteHint}
          value={form.note}
          max={1000}
          keepOnEsc
          error={shown.note}
          onChange={(note) => put({ note })}
        />
        {failed && (
          <p role="alert" className="bg-(--nw-late-soft) px-3 py-2 text-(--nw-late-word)">
            {failed}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button kind="main" label={S.make} loading={make.isPending} onPress={send} />
          {begun && (
            <Button
              label={S.clear}
              onPress={() => {
                make.reset();
                setTried(false);
                forget();
              }}
            />
          )}
        </div>
      </form>
      <Plan name={form.name.trim()} laid={laid} error={plan.error} />
    </div>
  );
}

const Pair = ({ children }: { children: ReactNode }) => (
  <div className="grid gap-x-3 gap-y-7 rail:grid-cols-2">{children}</div>
);

function Plan({
  name,
  laid,
  error,
}: {
  name: string;
  laid: HubPlanReply | undefined;
  error: Error | null;
}) {
  const narrow = useNarrow();
  const products = laid?.products ?? [];
  const from = products.map((one) => one.start).sort()[0];
  const to = products
    .map((one) => one.stages.at(-1)?.date ?? one.start)
    .sort()
    .at(-1);
  const whole = (day: string) => `${dayMonth(day)} ${yearOf(day)}`;
  return (
    <section
      aria-label={S.plan}
      className="grid min-w-0 gap-5 border border-grey-2 bg-grey-1 p-5 max-rail:p-4 bar:sticky bar:top-6"
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {name && <CompanyMark mark={null} name={name} />}
        <h2 className="min-w-0 flex-1 truncate text-head">{name || S.plan}</h2>
        {from && to && (
          <span className="text-grey-5 max-rail:w-full">{S.between(whole(from), whole(to))}</span>
        )}
      </header>
      {error && <p role="alert">{sayFailure(error)}</p>}
      {!from || !to ? (
        !error && <Quiet>{S.noPlan}</Quiet>
      ) : (
        <>
          {laid && laid.years_without.length > 0 && (
            <p className="bg-(--nw-wait-soft) px-3 py-2">
              {S.yearsWithout(laid.years_without.join(", "))}
            </p>
          )}
          {!narrow && (
            <Lanes
              lanes={products.map((one) => ({
                ...{ key: one.product, product: one.product, line: dayMonth(one.start) },
                from: daysBetween(from, one.start),
                marks: one.stages.map((stage, i) => ({
                  key: `${i}`,
                  at: daysBetween(from, stage.date),
                  said: `${stage.name}, ${dayMonth(stage.date)}`,
                })),
              }))}
              from={0}
              to={Math.max(1, daysBetween(from, to))}
              ticks={(width) =>
                // The first day says its month, and the first of a month too near to it gives way.
                [
                  from,
                  ...monthsIn(from, to, width).filter(
                    (day) => daysBetween(from, day) * width > 70 * daysBetween(from, to),
                  ),
                ].map((day) => ({ at: daysBetween(from, day), label: monthOf(day) }))
              }
            />
          )}
          <div className="grid gap-x-8 gap-y-6 rail:grid-cols-2">
            {products.map((one) => (
              <section key={one.product} aria-label={one.product} data-product={one.product}>
                <h3 className="pb-2">
                  <ProductName product={one.product} />
                </h3>
                <ol>
                  {one.stages.map((stage, i) => (
                    <li
                      key={`${stage.date}.${stage.name}`}
                      className="flex items-baseline gap-3 border-t border-grey-2 py-2"
                    >
                      <span className="num w-4 flex-none text-(--p-word)">{i + 1}</span>
                      <span className="min-w-0 flex-1">{stage.name}</span>
                      <time dateTime={stage.date} className="num flex-none text-grey-6">
                        {dayMonth(stage.date)}, {shortDay(stage.date).split(" ")[0]}
                      </time>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
