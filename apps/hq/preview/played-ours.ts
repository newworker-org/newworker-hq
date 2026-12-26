// Our side of the played server: the customer's own answers (played.ts) with what only we see beside them.

import {
  HUB_OURS_ACTS,
  type HubFrame,
  type HubHome,
  type HubOursAct,
  type HubOursCustomers,
  type HubOursEdit,
  type HubOursMarks,
  type HubOursMeasure,
  type HubOursNote,
  type HubOursWait,
  type HubPeople,
  type HubPlan,
  type HubStage,
} from "@hq/contracts";
import { CUSTOMERS, play, type Who } from "./played.js";
import { playDrafts, Refused } from "./played-drafts.js";
import { putOut } from "./played-publish.js";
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

/** `server`: the customer's own side, where both are to be seen in turn. */
export function playOurs(who: Who, day: string, wait = 120, server = play(who, day, 0)) {
  const read = async <T>(path: string) => server.look<T>(path);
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
  /** Our notes and drafts of this customer, from the first question on: what one of us changes stays for this visit. */
  const begin = async () => {
    const people = await read<HubPeople>("/people");
    const by = people.ours[0] ?? null;
    let stages: HubStage[] = [];
    const look = async () => {
      const all = (await read<HubPlan>("/plan")).products.flatMap((one) => one.stages);
      stages = await Promise.all(all.map((one) => read<HubStage>(`/stages/${one.no}`)));
    };
    await look();
    const { drafts, edit, takeBack, changes } = playDrafts(
      () => stages,
      people,
      by,
      at,
      server.data,
    );
    const none = { by, at, person: null, stage: null, meeting: null, request: null };
    const notes: HubOursNote[] = [];
    const working = stages.find((one) => one.no === 8);
    if (who === "agency" && working) {
      const note = (n: number) => ({ ...none, id: `00000000-0000-4000-8000-0000000000a${n}` });
      notes.push({ ...note(1), text: "Örnek iç not." });
      notes.push({ ...note(2), text: "Örnek aşama notu.", stage: 8 });
      edit({ object: "stage", id: working.id, change: { ready: 70 } });
    }
    const acts = {
      edit: (body: HubOursEdit) => ({ id: edit(body) }),
      take_back: (body: { drafts: string[]; only?: string }) => takeBack(body.drafts, body.only),
      publish: ({ seen }: { seen: string }) => {
        const list = changes();
        if (list.seen !== seen) throw new Refused("changed_meanwhile");
        const clashed = list.changes.filter((one) => one.clash).map((one) => one.id);
        if (clashed.length > 0) return { published: 0, clashed, asked: [] };
        const asked = putOut(server.data, [...drafts], day);
        server.settle();
        return { published: drafts.splice(0).length, clashed, asked };
      },
      add_note: ({ corrects, ...body }: { text: string; corrects?: string }) => {
        const old = notes.findIndex((one) => one.id === corrects);
        if (old >= 0) notes.splice(old, 1);
        const made = { ...none, ...body, id: crypto.randomUUID() };
        notes.unshift(made);
        return { id: made.id };
      },
    };
    return { people, drafts, changes, notes, acts, look, stages: () => stages };
  };
  type Begun = Awaited<ReturnType<typeof begin>>;
  let begun: Promise<Begun> | undefined;

  const act = async (found: Begun, name: string, body: string) => {
    const shape = HUB_OURS_ACTS[name as HubOursAct]?.body.safeParse(JSON.parse(body));
    const does = found.acts[name as keyof typeof found.acts] as
      | ((b: unknown) => unknown)
      | undefined;
    if (!does || !shape?.success) return json({ error: "bad_request" }, 400);
    await found.look();
    try {
      return json({ ok: true, ...(does(shape.data) as object | undefined) });
    } catch (error) {
      if (error instanceof Refused) return json({ error: error.message }, 409);
      throw error;
    }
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
    if (short !== SHORT[who]) return json({ error: "not_found" }, 404);
    await new Promise((resolve) => setTimeout(resolve, wait));
    begun ??= begin();
    const all = await begun;
    if (body !== undefined) return act(all, rest.replace("/acts/", ""), body);
    const { people, notes, drafts } = all;
    if (rest === "/changes") {
      await all.look();
      return json(all.changes());
    }
    const marks: HubOursMarks = { drafts, hidden: [], notes };
    if (rest === "/frame") {
      const frame = await read<HubFrame>("/frame");
      const me = { ...people.ours[0], address_as: null };
      const found = waits(await read<HubHome>("/home")).length;
      return json({ ...frame, me, short, sides: { hub: { waits: found }, panel: null } });
    }
    const found = server.look<object | undefined>(rest);
    if (!found) return json({ error: "not_found" }, 404);
    if (rest === "/home") {
      const measures = (found as HubHome).products.slice(0, 1).map(
        (one): HubOursMeasure => ({
          ...{ id: one.id, name: "Örnek süre", unit: "dakika", product: one.product },
          last: { day, value: 12.5 },
        }),
      );
      return json({ ...found, marks: { ...marks, waits: waits(found as HubHome), measures } });
    }
    const no = /^\/stages\/(\d+)$/.exec(rest)?.[1];
    if (no) {
      const mine = <T extends { stage: number | null }>(one: T) => one.stage === Number(no);
      const of = { hidden: [], drafts: drafts.filter(mine), notes: notes.filter(mine) };
      const can: HubStage["can"] = { answer_date: false, answer_approval: false };
      return json({ ...found, can, marks: of });
    }
    if (rest === "/people") return json({ ...found, marks: { drafts: [], hidden: [], notes: [] } });
    if (rest !== "/plan") return json(found);
    for (const stage of (found as HubPlan).products.flatMap((one) => one.stages))
      stage.deliveries = all.stages().find((one) => one.no === stage.no)?.deliveries ?? [];
    return json({ ...found, marks });
  };
}
