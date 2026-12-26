// The demo's third customer: an invented studio whose manager signs in for the first time. Its team is there and nothing
// else is, so /c/alan/kurulum stands open with every step to do.

import type pg from "pg";

export const NEW_COMPANY = {
  short: "ornek-tasarim",
  name: "Örnek Tasarım",
  site: "ornek-tasarim.example",
  person: { name: "Örnek Selin", title: "Kurucu", email: "selin@ornek-tasarim.example" },
} as const;

/** The customer, its manager's sign-in and the bought product. Answers what the team is loaded with. */
export async function addNewCompany(client: pg.Client, ours: string) {
  const { short, name, site, person } = NEW_COMPANY;
  const id = async (sql: string, values: unknown[]) =>
    (await client.query<{ id: string }>(`${sql} returning id::text as id`, values)).rows[0]
      ?.id as string;
  await client.query("select set_config('hq.customer_who', $1, false)", [ours]);
  const customerId = await id(
    "insert into customer (name, state, site, first_day) values ($1, 'active', $2, current_date)",
    [name, site],
  );
  await client.query("insert into customer_short_name (short, customer_id) values ($1, $2)", [
    short,
    customerId,
  ]);
  await client.query(
    "insert into hub_settings (customer_id, opened_on) values ($1, current_date)",
    [customerId],
  );
  const theirs = await id(
    `insert into customer_person (customer_id, name, job_title, email, active_from)
     values ($1, $2, $3, $4, current_date)`,
    [customerId, person.name, person.title, person.email],
  );
  const signIn = await id("insert into person (email, name, role) values ($1, $2, 'customer')", [
    person.email,
    person.name,
  ]);
  await client.query(
    `insert into customer_access (customer_id, person_id, their_person, hub, panel, work_role)
     values ($1, $2, $3, true, false, 'manager')`,
    [customerId, signIn, theirs],
  );
  const productId = await id(
    `insert into customer_product (customer_id, product, line, state, since, month_usd)
     values ($1, 'newfleet', 'Marka araştırma', 'active', current_date, 120)`,
    [customerId],
  );
  return { customerId, productId };
}
