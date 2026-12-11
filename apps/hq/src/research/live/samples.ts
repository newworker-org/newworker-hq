// Made-up live rounds for the tests and the picture walk (e2e/walk.ts): "Örnek Havayolu A.Ş." on invented hosts.
// One reply per state the pictures must show (plan 1, R2.2).

import type { roundLiveReply } from "@hq/contracts";
import type { z } from "zod";

export type LiveReply = z.infer<typeof roundLiveReply>;
export const LIVE_ROOT = "00000000-0000-4000-8000-00000000e201";

const HOSTS = [
  "ornekhavayolu.com.tr",
  "ornek-haber.com.tr",
  "ornek-ekonomi.com",
  "ornek-sicil.gov.tr",
  "ornek-kariyer.com.tr",
  "ornek-blog.com.tr",
];

export type LiveSample =
  | "queued"
  | "first"
  | "mid"
  | "cap80"
  | "cap"
  | "stuck"
  | "nomoney"
  | "many";

const ago = (now: number, min: number) => new Date(now - min * 60_000).toISOString();

export function liveSample(kind: LiveSample, now = Date.now()): LiveReply {
  const base: LiveReply = {
    round: {
      task_id: LIVE_ROOT,
      depth: "standard",
      state: "running",
      started_at: ago(now, 14),
      step: "read",
      pass: 2,
      passes: 3,
      waits: null,
      now: { host: "ornekhavayolu.com.tr", address: "/hakkimizda/yonetim", page: 3 },
      counts: { sites: 6, pages: 23, facts: 31, links: 4 },
      cost_usd: 1.8,
      cap_usd: 12,
    },
    sites: HOSTS.map((host, i) => ({
      host,
      pages: [6, 5, 4, 3, 3, 2][i] ?? 1,
      facts: [12, 8, 6, 5, 0, 0][i] ?? 0,
      state: i === 0 ? "reading" : i === 4 ? "none" : i === 5 ? "blocked" : "done",
      last_read_at: ago(now, i),
    })),
    events: [],
    cursor: "0.0",
    reset: false,
  };
  const r = base.round;
  switch (kind) {
    case "queued":
      return {
        ...base,
        round: {
          ...r,
          state: "queued",
          started_at: ago(now, 2),
          step: null,
          pass: 0,
          now: null,
          waits: {
            reason: "queue",
            ahead: 2,
            next_start: new Date(now + 3 * 60_000).toISOString(),
            since: ago(now, 2),
            stuck: false,
          },
          counts: { sites: 0, pages: 0, facts: 0, links: 0 },
          cost_usd: 0,
        },
        sites: [],
      };
    case "stuck":
      return {
        ...base,
        round: {
          ...r,
          state: "queued",
          started_at: ago(now, 12),
          step: null,
          pass: 0,
          now: null,
          waits: {
            reason: "worker",
            ahead: 0,
            next_start: new Date(now + 60_000).toISOString(),
            since: ago(now, 12),
            stuck: true,
          },
          counts: { sites: 0, pages: 0, facts: 0, links: 0 },
          cost_usd: 0,
        },
        sites: [],
      };
    case "first":
      return {
        ...base,
        round: {
          ...r,
          started_at: ago(now, 1),
          pass: 1,
          now: { host: "ornekhavayolu.com.tr", address: "/", page: 1 },
          counts: { sites: 3, pages: 3, facts: 0, links: 0 },
          cost_usd: 0.12,
        },
        sites: base.sites.slice(0, 3).map((s, i) => ({
          ...s,
          pages: 1,
          facts: 0,
          state: i === 0 ? "reading" : "done",
        })),
      };
    case "cap80":
      return { ...base, round: { ...r, cost_usd: 10.2 } };
    case "cap":
      // At the cap the runner holds the round: it waits, spends nothing more, and no site is read now.
      return {
        ...base,
        round: { ...r, state: "waiting", step: "check", now: null, cost_usd: 12 },
        sites: base.sites.map((x) =>
          x.state === "reading" ? { ...x, state: "done" as const } : x,
        ),
      };
    case "nomoney":
      return { ...base, round: { ...r, cost_usd: null, cap_usd: null } };
    case "many":
      return {
        ...base,
        // A round this size costs more than six sites: near the 80% line.
        round: { ...r, counts: { sites: 120, pages: 410, facts: 960, links: 37 }, cost_usd: 9.4 },
        sites: Array.from({ length: 120 }, (_, i) => ({
          host: i === 0 ? "ornekhavayolu.com.tr" : `ornek-kaynak-${i}.com.tr`,
          pages: 1 + (i % 5),
          facts: (i * 7) % 13,
          state: i === 0 ? ("reading" as const) : ("done" as const),
          last_read_at: ago(now, i),
        })),
      };
    default:
      return base;
  }
}
