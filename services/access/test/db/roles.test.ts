// ROLES1: who may call the fifteen write paths that name a role (src/auth/roles.ts), as founder, engineer, guest and
// customer, against the real database. Örnek data only.
//
// A guest and a customer never get past sign-in (mayEnter), so each person here comes through a door that sets the
// person, as customer-face.test.ts does. That reaches the route's own role check. Through the whole app a customer
// is also refused by the face (403 not_allowed for any write), so the customer is called twice: through the
// whole route list, and through the route files alone, which is the only way to see the role check itself.

import { randomUUID } from "node:crypto";
import type { PersonRole } from "@hq/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mayDo, mayMake } from "../../src/auth/roles.js";
import type { SignedIn } from "../../src/auth/sign-in.js";
import { createData } from "../../src/data/index.js";
import { apiRoutes } from "../../src/routes/api.js";
import { changeRoutes } from "../../src/routes/changes.js";
import { invitationRoutes } from "../../src/routes/invitations.js";
import { jobRoutes } from "../../src/routes/jobs.js";
import { linkRoutes } from "../../src/routes/links.js";
import { workerRoutes } from "../../src/routes/workers.js";
import { devSettings, ORIGIN } from "../support/platform.js";
import { addPerson, harness, unique } from "./support.js";

const ROLES: PersonRole[] = ["founder", "engineer", "guest", "customer"];

type Path = { action: keyof typeof mayDo; path: string; body?: unknown };
const ID = randomUUID();
const PATHS: Path[] = [
  { action: "makeBrain", path: "/brains", body: {} },
  { action: "startResearch", path: "/brains/ornek-yok-boyle/research", body: {} },
  { action: "makeLink", path: "/brains/ornek-yok-boyle/links", body: {} },
  { action: "extendLink", path: `/links/${ID}/extend` },
  { action: "invite", path: "/brains/ornek-yok-boyle/invitations", body: {} },
  { action: "pauseWorker", path: "/workers/ornek-yok-boyle/pause" },
  { action: "resumeWorker", path: "/workers/ornek-yok-boyle/resume" },
  { action: "movePhase", path: "/brains/ornek-yok-boyle/phase/move", body: {} },
  { action: "endJob", path: `/jobs/${ID}/end` },
  { action: "retryJob", path: `/jobs/${ID}/retry` },
  { action: "removeFile", path: `/brains/ornek-yok-boyle/files/${ID}/remove` },
  {
    action: "pauseTeam",
    path: "/brains/ornek-yok-boyle/teams/ornek-ekip/pause",
    body: { reason: "Örnek" },
  },
  { action: "resumeTeam", path: "/brains/ornek-yok-boyle/teams/ornek-ekip/resume" },
  // R5.2 (0076): a Brain's draft.
  {
    action: "sortDraft",
    path: `/brains/ornek-yok-boyle/draft/facts/${ID}`,
    body: { basket: "ours" },
  },
  { action: "approveDraft", path: "/brains/ornek-yok-boyle/draft/approve" },
];

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;
let wholeApp: Record<PersonRole, Hono>;
let routeFilesOnly: Record<PersonRole, Hono>;

beforeAll(async () => {
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
  const data = createData(h.platform.db);
  const door = (role: PersonRole): MiddlewareHandler<SignedIn> => {
    // Only the role is read before the data module; the id is never written, because a refused call stops first and
    // an allowed one is sent to Brains and jobs that do not exist.
    const person = {
      id: randomUUID(),
      email: `${unique("ornek")}@example.com`,
      name: "Örnek Kişi",
      role,
      disabled_at: null,
    } as unknown as SignedIn["Variables"]["person"];
    return async (c, next) => {
      c.set("person", person);
      return next();
    };
  };
  const whole = {} as Record<PersonRole, Hono>;
  const files = {} as Record<PersonRole, Hono>;
  for (const role of ROLES) {
    const a = new Hono();
    a.route("/api", apiRoutes(h.platform, data, door(role)));
    whole[role] = a;
    const b = new Hono<SignedIn>();
    b.use("*", door(role));
    for (const routes of [linkRoutes, workerRoutes, jobRoutes, changeRoutes, invitationRoutes]) {
      b.route("/api", routes(h.platform, data));
    }
    files[role] = b as unknown as Hono;
  }
  wholeApp = whole;
  routeFilesOnly = files;
});
afterAll(() => h.end());

const post = (app: Hono, { path, body }: Path) =>
  app.request(`${ORIGIN}/api${path}`, {
    method: "POST",
    headers: {
      accept: "application/json",
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    },
    body: JSON.stringify(body ?? {}),
  });

const refused = async (res: Response) =>
  res.status === 403 && ((await res.json()) as { error?: string }).error === "not_allowed";

describe("the table", () => {
  it("lets guests and customers do nothing", () => {
    for (const action of Object.keys(mayDo) as (keyof typeof mayDo)[]) {
      expect(mayMake("guest", action)).toBe(false);
      expect(mayMake("customer", action)).toBe(false);
    }
  });
});

describe("fifteen paths, four roles", () => {
  const cases = PATHS.flatMap((p) => ROLES.map((role) => [p, role] as const));
  it.each(cases)("$0.path as $1", async (p, role) => {
    const res = await post(wholeApp[role], p);
    expect(await refused(res)).toBe(!mayMake(role, p.action));
  });
  // The route files alone, with no face in front: this is the role check on its own. Not for the routes in api.ts,
  // which cannot be mounted without it.
  const own = PATHS.filter(
    (p) =>
      ![
        "makeBrain",
        "startResearch",
        "movePhase",
        "pauseTeam",
        "resumeTeam",
        "sortDraft",
        "approveDraft",
      ].includes(p.action),
  );
  const ownCases = own.flatMap((p) => ROLES.map((role) => [p, role] as const));
  it.each(ownCases)("$0.path as $1, route file alone", async (p, role) => {
    const res = await post(routeFilesOnly[role], p);
    expect(await refused(res)).toBe(!mayMake(role, p.action));
  });
});
