// Which sessions of customers were started here. The object that owns the container keeps the SHA-256 of each session's
// token, so a made-up cookie is refused before the container is woken: awake costs money (keep.ts). It is a gate in front
// and nothing more: whether a session holds, and what it may see, is still the service's to say on every request.

import { customerTokenIn } from "../../services/access/src/auth/customer.js";
import { sha256 } from "../../services/access/src/sha256.js";
import { isOpen, say } from "./door.js";

export type SessionStore = {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<unknown>;
  list<T>(options: { prefix: string }): Promise<Map<string, T>>;
};

const KEY = "session:";
/** A session lives 30 days (auth/customer.ts). */
const DAYS_30 = 30 * 24 * 60 * 60_000;

/** Hands a request under /api/c on, unless it needs a session and brings none that was started here. */
export async function withSession(
  store: SessionStore,
  request: Request,
  now: () => number,
  goOn: () => Promise<Response>,
): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (!path.startsWith("/api/c/")) return goOn();
  if (isOpen(request.method, path)) {
    const answer = await goOn();
    if (path === "/api/c/sign-in" && answer.ok) await keep(store, answer, now());
    return answer;
  }
  const token = customerTokenIn(request.headers.get("cookie"));
  const key = token ? KEY + (await sha256(token)) : null;
  const until = key === null ? undefined : await store.get<number>(key);
  if (key === null || until === undefined || until <= now()) {
    if (key !== null && until !== undefined) await store.delete(key);
    // Who is not signed in is signed out already.
    if (request.method === "POST" && path === "/api/c/sign-out") return Response.json({ ok: true });
    return say(401, "not_signed_in");
  }
  const answer = await goOn();
  // Ended: signed out, taken off the list, or past its end.
  if (answer.status === 401 || (path === "/api/c/sign-out" && answer.ok)) await store.delete(key);
  return answer;
}

async function keep(store: SessionStore, answer: Response, now: number): Promise<void> {
  for (const [key, until] of await store.list<number>({ prefix: KEY }))
    if (until <= now) await store.delete(key);
  for (const line of answer.headers.getSetCookie()) {
    const token = customerTokenIn(line.split(";", 1)[0] ?? null);
    if (token) await store.put(KEY + (await sha256(token)), now + DAYS_30);
  }
}
