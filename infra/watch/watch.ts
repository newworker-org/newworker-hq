// The outside watcher (page 7 "upkeep and order", step 4d; contract yes lines 39 and 46).
//
// A check that lives inside the thing it watches dies with it. So this is a Worker of its own, hq-watch, on a clock of
// its own (every 5 minutes, day and night). It asks the HQ's health address (GET /api/health, which reads the database
// and judges alarm 1) through a service binding, and e-mails the founders when the HQ says an alarm holds, or when the
// HQ or its database does not answer (alarm 2).
//
// What it sends carries no content: a fixed line for each alarm code and the HQ's address. Never a Brain, a name or a
// text (page 7: "A message outside the HQ carries no content"). The HQ answers codes only, and only known codes are
// written into a message.
//
// When to send: once when an alarm opens, again every REPEAT_HOURS while it holds, and one line when all is well again.
// What was sent is kept in the watcher's own Durable Object (host.ts), so a dead HQ does not lose it.
//
// No sender set (WATCH_ALARM_TO, WATCH_ALARM_FROM or the EMAIL binding): the watcher still checks, and says in its log,
// plainly and on every check that has something to send, that the message was NOT sent.

/** How long the health address may take before the HQ counts as not answering. Short, so that a check with its
 * sends ends well inside the 30 seconds a Durable Object request may take. */
export const ASK_TIMEOUT_MS = 8_000;
/**
 * "The HQ does not answer" (hq_down, database) is sent only once it was seen on an earlier check too: one slow answer,
 * or the few seconds of a redeploy, sends nothing. The HQ's own codes already waited 15 minutes and go at once.
 */
export const DOWN_CODES = ["hq_down", "database"];
export const DOWN_WAIT_MS = 4 * 60_000;
/** An alarm that still holds is sent again after this long. */
export const REPEAT_HOURS = 6;

/** Each code the HQ or the watcher can name, and its line. Turkish, plain, no content. */
export const LINES: Record<string, string> = {
  loop_silent: "İşçi döngüsü 15 dakikadır sinyal vermiyor.",
  work_untaken: "Bekleyen iş var ama 15 dakikadır hiçbiri alınmadı (işçi kartı eksik olabilir).",
  reader_silent: "Dosya okuyucu 15 dakikadır sinyal vermiyor.",
  database: "HQ cevap veriyor ama veritabanı cevap vermiyor.",
  hq_down: "HQ cevap vermiyor.",
};

/** What the health address said: the codes that hold now. [] is all well. */
export async function askHealth(
  hq: { fetch(request: Request): Promise<Response> },
  timeoutMs = ASK_TIMEOUT_MS,
) {
  let answer: Response;
  try {
    answer = await hq.fetch(
      new Request("https://hq-access.internal/api/health", {
        signal: AbortSignal.timeout(timeoutMs),
      }),
    );
  } catch {
    return ["hq_down"];
  }
  if (answer.status !== 200 && answer.status !== 503) return ["hq_down"];
  let body: unknown;
  try {
    body = await answer.json();
  } catch {
    return ["hq_down"];
  }
  const b = body as { ok?: unknown; alarms?: unknown };
  if (answer.status === 200 && b.ok === true) return [];
  const codes = Array.isArray(b.alarms)
    ? b.alarms.filter((c): c is string => typeof c === "string")
    : [];
  // An unknown code or an empty 503 is still an alarm: it is named by a known line, never by the HQ's own words.
  const known = codes.filter((c) => c in LINES);
  return known.length > 0 ? [...new Set(known)] : ["hq_down"];
}

/** What the watcher keeps between checks: for each open code, when it was first seen and last sent. */
export type Kept = Record<string, { since: number; sentAt: number | null }>;

export type Plan = {
  /** The codes to put in a message now (new ones, and ones due to be sent again). */
  send: string[];
  /** All was not well last time and is now: one "over" line. */
  over: boolean;
  next: Kept;
};

/** Pure: what holds now and what was kept, in; what to send and what to keep, out. */
export function plan(now: number, holding: readonly string[], kept: Kept): Plan {
  const next: Kept = {};
  const send: string[] = [];
  for (const code of holding) {
    const before = kept[code];
    const since = before?.since ?? now;
    const waited = !DOWN_CODES.includes(code) || now - since >= DOWN_WAIT_MS;
    const repeat =
      !before || before.sentAt === null || now - before.sentAt >= REPEAT_HOURS * 3_600_000;
    if (waited && repeat) send.push(code);
    next[code] = { since, sentAt: before?.sentAt ?? null };
  }
  // "Over" only for alarms the founders were told of.
  const over = holding.length === 0 && Object.values(kept).some((k) => k.sentAt !== null);
  return { send, over, next };
}

export type Sender = {
  send(message: { to: string; from: string; subject: string; text: string }): Promise<unknown>;
};

export type Settings = { to: string[]; from: string | null; hqUrl: string | null };

/** The addresses and the HQ's link from the Worker's settings. Empty or missing: none. */
export function readSettings(env: Record<string, unknown>): Settings {
  const text = (name: string) =>
    typeof env[name] === "string" ? (env[name] as string).trim() : "";
  const to = text("WATCH_ALARM_TO")
    .split(",")
    .map((a) => a.trim())
    .filter((a) => a !== "");
  return { to, from: text("WATCH_ALARM_FROM") || null, hqUrl: text("WATCH_HQ_URL") || null };
}

/** The message: a subject and a few fixed lines. */
export function message(codes: readonly string[], over: boolean, hqUrl: string | null) {
  const subject = over ? "HQ: alarm geçti" : `HQ: ${LINES[codes[0] ?? "hq_down"] ?? LINES.hq_down}`;
  const lines = over
    ? ["Bütün alarmlar kapandı."]
    : codes.map((c) => `- ${LINES[c] ?? LINES.hq_down}`);
  if (hqUrl) lines.push("", hqUrl);
  return { subject, text: lines.join("\n") };
}

/**
 * One check: ask, plan, send, keep. Returns what it did, for the log. A message that could not be sent is not marked
 * sent: the next check tries again.
 */
export async function check(deps: {
  now: number;
  hq: { fetch(request: Request): Promise<Response> };
  kept: Kept;
  settings: Settings;
  email: Sender | null;
  log: (line: string) => void;
}): Promise<Kept> {
  const holding = await askHealth(deps.hq);
  const p = plan(deps.now, holding, deps.kept);
  deps.log(holding.length === 0 ? "watch: all well" : `watch: holding ${holding.join(", ")}`);
  if (p.send.length === 0 && !p.over) return p.next;
  const { to, from, hqUrl } = deps.settings;
  if (!deps.email || to.length === 0 || !from) {
    const missing = [
      !deps.email && "the EMAIL binding",
      to.length === 0 && "WATCH_ALARM_TO",
      !from && "WATCH_ALARM_FROM",
    ]
      .filter(Boolean)
      .join(", ");
    deps.log(
      `watch: NOT SENT, no sender is set (missing: ${missing}). It would say: ${p.over ? "over" : p.send.join(", ")}`,
    );
    return p.over ? {} : p.next; // nothing is marked sent: the next check says so again
  }
  const m = message(p.send, p.over, hqUrl);
  let sent = 0;
  for (const address of to) {
    try {
      await deps.email.send({ to: address, from, subject: m.subject, text: m.text });
      sent += 1;
    } catch (cause) {
      deps.log(`watch: NOT SENT to one of the addresses: ${String(cause)}`);
    }
  }
  // Nobody got it: nothing is marked, the next check tries again ("over" too: the old state is kept).
  if (sent === 0) return p.over ? deps.kept : p.next;
  // At least one founder got it: marked sent, so the others' failure does not repeat it every 5 minutes.
  deps.log(
    `watch: sent ${p.over ? "over" : p.send.join(", ")} to ${sent} of ${to.length} address(es)`,
  );
  for (const code of p.send) {
    const k = p.next[code];
    if (k) k.sentAt = deps.now;
  }
  return p.next;
}
