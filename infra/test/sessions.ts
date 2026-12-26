// Which sessions of customers were started here. The object that owns the container keeps the SHA-256 of each session's
// token, so a made-up cookie is refused before the container is woken: awake costs money (keep.ts). It is a gate in front
// and nothing more: whether a session holds, and what it may see, is still the service's to say on every request.

import { customerTokenIn } from "../../services/access/src/auth/customer.js";
import { sha256 } from "../../services/access/src/sha256.js";
import { isOpen, say, visitorOf } from "./door.js";

export type SessionStore = {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<unknown>;
  list<T>(options: { prefix: string }): Promise<Map<string, T>>;
};

const KEY = "session:";
/** A session lives 30 days (auth/customer.ts). */
const DAY = 24 * 60 * 60_000;
const DAYS_30 = 30 * DAY;

/**
 * What one visitor may ask without a session. The service locks an address for 15 minutes after five wrong codes, whoever
 * typed them, and sends it a code a minute. So the visitor is stopped first: one connection alone can neither keep somebody
 * out nor fill their mailbox, and it cannot keep the container awake all day. Five people of one mailbox need about 10.
 */
const ASKED = "asked:";
export const ASKS_A_DAY = 40;
export const WRONG_CODES = 4;
const WRONG_FOR = 15 * 60_000;
type Asked = { since: number; asks: number; wrong: number[] };

/** Hands a request under /api/c on, unless it needs a session and brings none that was started here. */
export async function withSession(
  store: SessionStore,
  request: Request,
  now: () => number,
  goOn: () => Promise<Response>,
): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (!path.startsWith("/api/c/")) return goOn();
  // A calendar neither wakes the container nor tries anything: its secret is as long as a session's.
  if (isOpen(request.method, path) && path.startsWith("/api/c/calendar/")) return goOn();
  if (isOpen(request.method, path)) {
    const visitor = ASKED + (await sha256(visitorOf(request)));
    const before = await store.get<Asked>(visitor);
    const at = now();
    const asked =
      before && before.since > at - DAY ? before : { since: at, asks: 0, wrong: [] as number[] };
    const wrong = asked.wrong.filter((w) => w > at - WRONG_FOR);
    if (asked.asks >= ASKS_A_DAY) return say(429, "too_many");
    const [first] = wrong;
    if (path === "/api/c/sign-in" && first !== undefined && wrong.length >= WRONG_CODES)
      return Response.json(
        { error: "locked", until: new Date(first + WRONG_FOR).toISOString() },
        { status: 423, headers: { "cache-control": "no-store" } },
      );
    // Written before the answer is there, so many at once are counted too.
    const tries = path === "/api/c/sign-in" ? [...wrong, at] : wrong;
    if (asked.asks === 0) await forget(store, at);
    await store.put(visitor, { ...asked, asks: asked.asks + 1, wrong: tries });
    const answer = await goOn();
    if (path === "/api/c/sign-in" && answer.ok) {
      const after = await store.get<Asked>(visitor);
      if (after) await store.put(visitor, { ...after, wrong: [] });
    }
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

/** Takes out the visitors of yesterday. */
async function forget(store: SessionStore, now: number): Promise<void> {
  for (const [key, { since }] of await store.list<Asked>({ prefix: ASKED }))
    if (since <= now - DAY) await store.delete(key);
}

async function keep(store: SessionStore, answer: Response, now: number): Promise<void> {
  for (const [key, until] of await store.list<number>({ prefix: KEY }))
    if (until <= now) await store.delete(key);
  for (const line of answer.headers.getSetCookie()) {
    const token = customerTokenIn(line.split(";", 1)[0] ?? null);
    if (token) await store.put(KEY + (await sha256(token)), now + DAYS_30);
  }
}
