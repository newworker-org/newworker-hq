// What a person does in the workspace: an answer, a start, the settings of a team, the memory, people and the set-up
// (docs/contracts/workspace.md). Each act is one transaction in the workspace of the sign-in, and answers with the page as
// it stands afterwards.

import {
  WORK_MEMORY_KINDS,
  WORK_MEMORY_STATES,
  workAnswer,
  workApprovals,
  workCase,
  workCatalogue,
  workConfig,
  workConnections,
  workDraftIn,
  workInvite,
  workInvited,
  workMemory,
  workMemoryChange,
  workMemoryIn,
  workPeople,
  workPerformance,
  workPlan,
  workPlanIn,
  workPublishIn,
  workRole,
  workRun,
  workSetup,
  workStarted,
  workSystem,
  workTry,
  workUsage,
  workWish,
} from "@hq/contracts";
import type { Context } from "hono";
import { z } from "zod";
import { answerAsk, carryOn, refute, stopRun, undo } from "../data/work/answer.js";
import { answered, waiting } from "../data/work/approvals.js";
import { wholeCase } from "../data/work/case.js";
import { caseRow } from "../data/work/facts.js";
import { addMemory, changeMemory, memoryOf } from "../data/work/memory.js";
import {
  catalogueOf,
  connectionsOf,
  peopleOf,
  setupOf,
  setupStep,
  systemOf,
  usageOf,
  wishFor,
} from "../data/work/office.js";
import { performanceOf } from "../data/work/performance.js";
import { planOf, start } from "../data/work/start.js";
import { atDoor, teamOf, WorkRefused, type WorkTx } from "../data/work/tx.js";
import { configOf, publish, restore, saveDraft, tryDraft } from "../data/work/versions.js";
import { invitationLink, sendInvitation } from "./invitations.js";
import { askedIn, runPage, type WorkContext, type WorkDoor } from "./work.js";

/** The body of an order, read with its shape. No body at all is nothing given: a shape without a default refuses it. */
async function given<S extends z.ZodType>(c: Context, shape: S): Promise<z.output<S>> {
  const text = await c.req.text();
  let body: unknown;
  try {
    body = text === "" ? undefined : JSON.parse(text);
  } catch {
    throw new WorkRefused("bad_request");
  }
  const read = shape.safeParse(body);
  // A zero byte is in no text of the database.
  if (!read.success || text.includes("\\u0000")) throw new WorkRefused("bad_request");
  return read.data;
}
const word = z.string().max(100).optional();
const memoryAsked = z.object({
  kind: z.enum(WORK_MEMORY_KINDS).optional(),
  state: z.enum(WORK_MEMORY_STATES).optional(),
  ...{ team: word, q: word },
});
const DECIDER = { needs: "decider", writes: true } as const;
const MANAGER = { needs: "manager", writes: true } as const;
const param = (c: WorkContext, name: string) => c.req.param(name) ?? "";

export function workActs({ api, platform, inside }: WorkDoor): void {
  // ---------- answers and runs ----------
  const approvals = async (tx: WorkTx) =>
    workApprovals.parse({ open: await waiting(tx), answered: await answered(tx) });
  api.post("/approvals/:id", async (c) => {
    const body = await given(c, workAnswer);
    await inside(c, (tx) => answerAsk(tx, param(c, "id"), body), DECIDER);
    return c.json(await inside(c, approvals));
  });
  api.post("/approvals/:id/undo", async (c) => {
    await inside(c, (tx) => undo(tx, param(c, "id")), DECIDER);
    return c.json(await inside(c, approvals));
  });
  api.post("/teams/:team/cases/:no/claims/:claim/refute", async (c) => {
    const { why } = await given(c, z.strictObject({ why: z.string().trim().min(3).max(500) }));
    const page = await inside(
      c,
      async (tx) => {
        const team = teamOf(tx, param(c, "team"));
        const row = await caseRow(tx, team, param(c, "no"));
        await refute(tx, row.id, param(c, "claim"), why);
        return wholeCase(tx, team, await caseRow(tx, team, param(c, "no")));
      },
      DECIDER,
    );
    return c.json(workCase.parse(page));
  });
  for (const [path, act] of [
    ["stop", stopRun],
    ["go-on", carryOn],
  ] as const)
    api.post(`/teams/:team/runs/:id/${path}`, async (c) => {
      const page = await inside(
        c,
        async (tx) => {
          const team = teamOf(tx, param(c, "team"));
          await act(tx, team, param(c, "id"));
          return runPage(tx, team, param(c, "id"));
        },
        DECIDER,
      );
      return c.json(workRun.parse(page));
    });

  api.post("/teams/:team/plan", async (c) => {
    const body = await given(c, workPlanIn);
    const plan = await inside(c, (tx) => planOf(tx, teamOf(tx, param(c, "team")), body), {
      needs: "decider",
    });
    return c.json(workPlan.parse(plan));
  });
  api.post("/teams/:team/runs", async (c) => {
    const body = await given(c, workPlanIn);
    const made = await inside(
      c,
      async (tx) => {
        const team = teamOf(tx, param(c, "team"));
        return start(tx, team, body, platform.caseRuns ?? null);
      },
      DECIDER,
    );
    return c.json(workStarted.parse(made), 201);
  });

  // ---------- the settings of a team ----------
  const config = "/teams/:team/config";
  const page = async (c: WorkContext) =>
    c.json(workConfig.parse(await inside(c, (tx) => configOf(tx, teamOf(tx, param(c, "team"))))));
  type Change = (tx: WorkTx, team: ReturnType<typeof teamOf>) => Promise<void>;
  const change = async (c: WorkContext, run: Change) => {
    await inside(c, (tx) => run(tx, teamOf(tx, param(c, "team"))), MANAGER);
    return page(c);
  };
  api.get(config, page);
  api.put(`${config}/draft`, async (c) => {
    const body = await given(c, workDraftIn);
    return change(c, (tx, team) => saveDraft(tx, team, body));
  });
  /** The draft the person saw: its number, or nothing when none was open. */
  const seen = (c: WorkContext) => {
    const { rev } = askedIn(c, z.object({ rev: z.coerce.number().int().min(1).optional() }));
    return rev ?? null;
  };
  api.delete(`${config}/draft`, (c) => {
    const rev = seen(c);
    return change(c, (tx, team) => saveDraft(tx, team, { patch: null, rev }));
  });
  api.post(`${config}/try`, async (c) => {
    const tried = await inside(c, (tx) => tryDraft(tx, teamOf(tx, param(c, "team"))), {
      needs: "manager",
    });
    return c.json(workTry.parse(tried));
  });
  api.post(`${config}/publish`, async (c) => {
    const body = await given(c, workPublishIn);
    return change(c, (tx, team) => publish(tx, team, body));
  });
  api.post(`${config}/restore/:n`, async (c) => {
    const n = /^[1-9]\d{0,8}$/.test(param(c, "n")) ? Number(param(c, "n")) : 0;
    const rev = seen(c);
    return change(c, (tx, team) => restore(tx, team, n, rev));
  });
  api.get("/teams/:team/performance", async (c) =>
    c.json(
      workPerformance.parse(
        await inside(c, (tx) => performanceOf(tx, teamOf(tx, param(c, "team")))),
      ),
    ),
  );

  // ---------- the memory ----------
  const memory = async (c: WorkContext) =>
    c.json(workMemory.parse(await inside(c, (tx) => memoryOf(tx, askedIn(c, memoryAsked)))));
  api.get("/memory", memory);
  api.post("/memory", async (c) => {
    const body = await given(c, workMemoryIn);
    await inside(c, (tx) => addMemory(tx, body), DECIDER);
    return memory(c);
  });
  api.post("/memory/:id", async (c) => {
    const body = await given(c, workMemoryChange);
    await inside(c, (tx) => changeMemory(tx, param(c, "id"), body), DECIDER);
    return memory(c);
  });

  // ---------- the workspace itself ----------
  const show = (path: string, shape: z.ZodType, of: (tx: WorkTx) => Promise<unknown>) =>
    api.get(path, async (c) => c.json(shape.parse(await inside(c, of))));
  show("/usage", workUsage, usageOf);
  show("/connections", workConnections, connectionsOf);
  show("/system", workSystem, systemOf);
  show("/catalogue", workCatalogue, catalogueOf);
  show("/people", workPeople, peopleOf);
  api.get("/setup", async (c) =>
    c.json(workSetup.parse(await inside(c, setupOf, { needs: "manager" }))),
  );
  api.post("/setup/:step", async (c) => {
    await inside(c, (tx) => setupStep(tx, param(c, "step")), MANAGER);
    return c.json(workSetup.parse(await inside(c, setupOf)));
  });
  const wish = (
    path: string,
    kind: "product" | "team",
    shape: z.ZodType,
    of: (tx: WorkTx) => Promise<unknown>,
  ) =>
    api.post(path, async (c) => {
      const { note } = await given(c, workWish);
      await inside(c, async () => {}, { needs: "decider" });
      const { title, text, page: at } = wishFor(kind, param(c, "key"), note);
      await atDoor(platform.db, c.get("who").sessionId, (tx) =>
        tx.query("select work_ask($1, $2, $3)", [title, text, at]),
      );
      return c.json(shape.parse(await inside(c, of)));
    });
  wish("/system/:key/ask", "product", workSystem, systemOf);
  wish("/catalogue/:key/ask", "team", workCatalogue, catalogueOf);

  // ---------- its people ----------
  api.post("/people/invite", async (c) => {
    const body = await given(c, workInvite);
    const email = body.email.toLowerCase();
    if (!z.email().safeParse(email).success)
      throw new WorkRefused("not_possible", "Bu e-posta adresi geçerli değil.");
    const me = await inside(c, async (tx) => tx.me.person, { needs: "manager" });
    const token = platform.crypto.randomToken();
    const [made] = await atDoor(platform.db, c.get("who").sessionId, async (tx) =>
      tx.query<{ company: string }>("select company from work_invite($1, $2, $3, $4)", [
        ...[body.name, email, body.role, await platform.crypto.sha256Hex(token)],
      ]),
    ).catch(notInvited);
    const people = await inside(c, peopleOf);
    const mail = await sendInvitation(platform, {
      ...{ to: email, company: made?.company ?? "", link: invitationLink(c, platform, token) },
      inviter: people.people.find((p) => p.id === me)?.name ?? "",
    });
    return c.json(workInvited.parse({ ...people, sent: mail === "sent" }), 201);
  });
  api.post("/people/invite/:id/withdraw", async (c) => {
    const id = param(c, "id");
    await inside(c, async () => {}, { needs: "manager" });
    if (!z.uuid().safeParse(id).success) throw new WorkRefused("not_found");
    const [done] = await atDoor(platform.db, c.get("who").sessionId, (tx) =>
      tx.query<{ ok: boolean }>("select work_invite_withdraw($1) as ok", [id]),
    );
    if (!done?.ok) throw new WorkRefused("not_found");
    return c.json(workPeople.parse(await inside(c, peopleOf)));
  });
  api.post("/people/:id/role", async (c) => {
    const { role } = await given(c, z.object({ role: workRole }).strict());
    const id = param(c, "id");
    const me = await inside(c, async (tx) => tx.me.person, { needs: "manager" });
    if (!z.uuid().safeParse(id).success) throw new WorkRefused("not_found");
    // Whoever presses is a manager and stays one, so a workspace never loses its last.
    if (id === me)
      throw new WorkRefused(
        "not_possible",
        "Kendi rolünüzü değiştiremezsiniz. Başka bir yönetici yapabilir.",
      );
    const [done] = await atDoor(platform.db, c.get("who").sessionId, (tx) =>
      tx.query<{ ok: boolean }>("select work_role_change($1, $2) as ok", [id, role]),
    ).catch((cause: unknown) => {
      // Somebody took their own right away at the same moment.
      if ((cause as { code?: string } | null)?.code === "42501") throw new WorkRefused("not_yours");
      throw cause;
    });
    if (!done?.ok) throw new WorkRefused("not_found");
    return c.json(workPeople.parse(await inside(c, peopleOf)));
  });
}

/** Why an address was not invited, in words that say nothing about other companies. */
function notInvited(cause: unknown): never {
  const { code, constraint } = (cause ?? {}) as { code?: string; constraint?: string };
  if (constraint === "work_invite_day")
    throw new WorkRefused("too_many", "Bir günde en çok 20 davet gönderilebilir. Yarın deneyin.");
  if (code === "23505") throw new WorkRefused("not_possible", "Bu kişinin açık bir daveti var.");
  if (code === "23514")
    throw new WorkRefused("not_possible", "Bu adres davet edilemiyor. Zaten girişi olabilir.");
  throw cause;
}
