// The Worker hq-test (infra/test/wrangler.jsonc): the only way to the test copy's container. When the container is up and
// when it sleeps: keep.ts. A Worker's entry may export only its handler and its Durable Object class.
//
// Cloudflare Access stands in front of the address and lets only the people on its list through. Its signed token is
// checked here once more, before anything is started: should Access ever be missing, a stranger gets a plain "no" and
// cannot wake the container.

import { ACCESS_HEADER, verifiedAccess } from "../../services/access/src/auth/access-token.js";
import { remoteAccessKeys } from "../../services/access/src/platform/access-keys.js";
import type { AccessKeys } from "../../services/access/src/platform/types.js";
import { type AccessSettings, readSettings } from "../../services/access/src/settings.js";
import { look, type StateLike, visit } from "./keep.js";

type Namespace = {
  jurisdiction(where: "eu"): Namespace;
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
};
type HostEnv = { COPY: Namespace; [name: string]: unknown };

/** The one Durable Object ("main"), which owns the container. */
export class TestCopy {
  constructor(
    private readonly state: StateLike,
    private readonly env: HostEnv,
  ) {}
  fetch(request: Request): Promise<Response> {
    return visit(this.state, this.env, request);
  }
  alarm(): Promise<void> {
    return look(this.state);
  }
}

/** The team's keys, fetched once by each copy of this Worker. */
let known: { access: AccessSettings; keys: AccessKeys } | null = null;
function signIn(env: HostEnv) {
  if (known) return known;
  const text = Object.entries(env).filter((e): e is [string, string] => typeof e[1] === "string");
  const { access } = readSettings(Object.fromEntries(text));
  if (!access) throw new Error("Cloudflare Access is not set up for this Worker.");
  known = { access, keys: remoteAccessKeys(access) };
  return known;
}

export default {
  async fetch(request: Request, env: HostEnv): Promise<Response> {
    const { access, keys } = signIn(env);
    const token = request.headers.get(ACCESS_HEADER) ?? undefined;
    if ((await verifiedAccess(token, keys, access, new Date())) === null)
      return new Response("Not signed in.", { status: 403 });
    // Its data and its container stay in the EU.
    const eu = env.COPY.jurisdiction("eu");
    return eu.get(eu.idFromName("main")).fetch(request);
  },
};
