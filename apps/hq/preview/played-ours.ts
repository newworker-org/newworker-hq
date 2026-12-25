// Our side of the played server: the customer's own answers (played.ts) with what only we see beside them.

import type {
  HubFrame,
  HubHome,
  HubOursCustomers,
  HubOursMarks,
  HubOursNote,
  HubOursWait,
  HubPeople,
  HubPerson,
  HubStage,
} from "@hq/contracts";
import { CUSTOMERS, play, type Who } from "./played.js";
import { madeCustomer, playSetup } from "./played-setup.js";

/** The short names the addresses of our side carry. */
export const SHORT: Record<Who, string> = {
  agency: "ornek-ajans",
  maker: "ornek-uretim",
  many: "ornek-kalabalik",
  get none() {
    return madeCustomer()?.short ?? "ornek-yeni";
  },
  sixty: "ornek-altmis",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function playOurs(who: Who, day: string, wait = 120) {
  const server = play(who, day, wait);
  const read = async <T>(path: string) => (await (await server(path)).json()) as T;
  const at = `${day}T09:00:00+03:00`;

  /** What the service would find: late stages, no next meeting, and what this customer sent. */
  const waits = (home: HubHome): HubOursWait[] => {
    const none = { product: null, day: null, at: null };
    const late = home.products.flatMap((product) =>
      product.stages
        .filter((one) => ["planned", "working"].includes(one.state))
        .filter((one) => one.date < day && one.asked_date === null)
        .map((one) => ({
          ...{ kind: "late" as const, day: one.date, at: null },
          on: { kind: "stage" as const, no: one.no, name: one.name },
          product: { id: product.id, product: product.product, line: product.line },
        })),
    );
    if (home.next_meeting) return late;
    return [...late, { kind: "no_meeting", on: null, ...none }];
  };
  const marksOf = (ours: HubPerson | undefined): HubOursMarks => {
    const by = ours ?? null;
    if (who !== "agency") return { drafts: [], hidden: [], notes: [] };
    const note = { by, at, person: null, stage: null, meeting: null, request: null };
    const notes: HubOursNote[] = [
      { ...note, id: "00000000-0000-4000-8000-0000000000a1", text: "Örnek iç not." },
      { ...note, id: "00000000-0000-4000-8000-0000000000a2", text: "Örnek aşama notu.", stage: 8 },
    ];
    return {
      drafts: [
        {
          ...{ id: "00000000-0000-4000-8000-0000000000b1", object: "stage", stage: 8 },
          ...{ object_id: "00000000-0000-4000-8000-0000000000b2", change: { ready: 70 } },
          ...{ was: { ready: 60 }, person: null, state: "waiting", by, at },
        },
      ],
      hidden: [],
      notes,
    };
  };

  /** `path` stands under /customers. */
  return async (path: string, body?: string): Promise<Response> => {
    const setup = playSetup(path, body, day, Object.values(SHORT));
    if (setup) return setup;
    if (path === "")
      return json({
        customers: (Object.keys(CUSTOMERS) as Who[]).map((key) => ({
          ...{ short: SHORT[key], name: CUSTOMERS[key].name, mark: null, state: "active" },
        })),
      } satisfies HubOursCustomers);
    const [, short, rest = ""] = /^\/([a-z0-9-]+)\/hub(\/.*)$/.exec(path) ?? [];
    if (short !== SHORT[who] || body !== undefined) return json({ error: "not_found" }, 404);
    const people = await read<HubPeople>("/people");
    const marks = marksOf(people.ours[0]);
    if (rest === "/frame") {
      const frame = await read<HubFrame>("/frame");
      const me = { ...people.ours[0], address_as: null };
      const found = waits(await read<HubHome>("/home")).length;
      return json({ ...frame, me, short, sides: { hub: { waits: found }, panel: null } });
    }
    const reply = await server(rest);
    if (!reply.ok) return reply;
    const found = await reply.json();
    if (rest === "/home")
      return json({ ...found, marks: { ...marks, waits: waits(found), measures: [] } });
    const no = /^\/stages\/(\d+)$/.exec(rest)?.[1];
    if (no) {
      const mine = <T extends { stage: number | null }>(one: T) => one.stage === Number(no);
      const of = { hidden: [], drafts: marks.drafts.filter(mine), notes: marks.notes.filter(mine) };
      const can: HubStage["can"] = { answer_date: false, answer_approval: false };
      return json({ ...found, can, marks: of });
    }
    if (rest === "/people") return json({ ...found, marks: { drafts: [], hidden: [], notes: [] } });
    return json(rest === "/plan" ? { ...found, marks } : found);
  };
}
