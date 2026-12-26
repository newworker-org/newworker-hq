// What is typed for a new customer, what is still missing in it, and what is sent. Pure.

import {
  type hubNewCustomerBody,
  type hubPlanBody,
  hubShortName,
  RESERVED_SHORT_NAMES,
} from "@hq/contracts";
import { z } from "zod";
import { foldName } from "../../../ui/fold.js";
import { S } from "./words.js";

/** A chosen product. `start`: its own first day. `end`: the last day of one without a template. */
export type Chosen = { product: string; start?: string; end?: string };
export type Form = {
  name: string;
  /** Null: made from the name. */
  short: string | null;
  person: string;
  title: string;
  email: string;
  start: string;
  products: Chosen[];
  note: string;
};

/** "Örnek Lojistik A.Ş." is "ornek-lojistik-a-s". */
export const shortFrom = (name: string) =>
  foldName(name)
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-|-$/g, "");
export const shortOf = (form: Form) => form.short ?? shortFrom(form.name);

const isDay = (day: string | undefined): day is string => /^20\d\d-\d\d-\d\d$/.test(day ?? "");
const isEmail = (email: string) => z.email().max(320).safeParse(email.trim()).success;

/** What is missing, by the field it is missing in. `bare`: the products without a template. */
export function missingIn(form: Form, bare: ReadonlySet<string>): Record<string, string> {
  const need = S.needNew;
  const out: Record<string, string> = {};
  const short = shortOf(form);
  if (!form.name.trim()) out.name = need.name;
  if (RESERVED_SHORT_NAMES.includes(short)) out.short = need.shortOurs;
  else if ((form.name.trim() || form.short !== null) && !hubShortName.safeParse(short).success)
    out.short = need.short;
  if (!form.person.trim()) out.person = need.person;
  if (!form.title.trim()) out.title = need.title;
  if (!isEmail(form.email)) out.email = need.email;
  if (!isDay(form.start)) out.start = need.start;
  if (form.products.length === 0) out.products = need.products;
  for (const one of form.products)
    if (bare.has(one.product) && !isDay(one.end)) out[`${one.product}.end`] = need.start;
  if (!form.note.trim()) out.note = need.note;
  return out;
}

const productOf = ({ product, start, end }: Chosen, bare: ReadonlySet<string>) => ({
  product,
  ...(isDay(start) ? { start } : {}),
  ...(bare.has(product) && isDay(end) ? { stage: S.ownStage, end } : {}),
});

/** What to ask the plan with. Null: there is nothing to lay yet. */
export const planAsk = (
  form: Form,
  bare: ReadonlySet<string>,
): z.input<typeof hubPlanBody> | null =>
  isDay(form.start) && form.products.length > 0
    ? { start: form.start, products: form.products.map((one) => productOf(one, bare)) }
    : null;

/** `versions`: the template each product was seen with. */
export const bodyOf = (
  form: Form,
  versions: ReadonlyMap<string, number>,
  bare: ReadonlySet<string>,
): z.input<typeof hubNewCustomerBody> => ({
  name: form.name.trim(),
  short: shortOf(form),
  person: { name: form.person.trim(), title: form.title.trim(), email: form.email.trim() },
  start: form.start,
  products: form.products.map((one) => ({
    ...productOf(one, bare),
    n: versions.get(one.product) ?? null,
  })),
  note: form.note.trim(),
});
