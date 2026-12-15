// config/report-topics/*.yaml, read and checked (reports build, task R1). One file a topic: its question, style,
// scope, blocks in order, figures, who sees it and when it is written. Node code. No runtime use yet: nothing
// imports this file but its test. An unknown key, an unknown block kind, a minimum below the sheet's least, a file
// whose key differs from its name, a topic for ours only marked shareable, more blocks than the scope's cap, and two
// topics with one key are all refused.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const REPORT_TOPICS_DIR = join(REPO_ROOT, "config", "report-topics");

// mirrors packages/contracts REPORT_BLOCK_MIN once contract R0 merges
const BLOCK_MIN = {
  figures: 0,
  timeline: 3,
  share: 2,
  ranked: 3,
  links: 3,
  quote: 1,
  areas: 0,
  next: 0, // the next steps list of "Bizim görüşümüz"; added by R1
  list: 0, // the list of unreadable files of the upload report; added by R1
} as const;

// A Profil sheet shrinks with its scope (proposal, "Three report styles"). Batch has no cap.
const SCOPE_CAP = { brain: 6, area: 4, group: 3, thing: 2 } as const;

const blockKinds = Object.keys(BLOCK_MIN) as [
  keyof typeof BLOCK_MIN,
  ...(keyof typeof BLOCK_MIN)[],
];
const scopeKinds = ["brain", "area", "group", "thing", "batch"] as const;
const text = z.string().min(1);
const kebab = z.string().regex(/^[a-z]+(-[a-z]+)*$/);

const shape = z
  .object({
    key: kebab,
    name: text,
    question: text,
    style: z.enum(["profil", "is", "gorus"]),
    scope: z.union([z.enum(scopeKinds), z.array(z.enum(scopeKinds)).min(1)]),
    area: text.optional(),
    blocks: z
      .array(z.object({ kind: z.enum(blockKinds), min: z.number().int().min(0) }).strict())
      .min(1),
    figures: z
      .array(z.object({ key: z.string().regex(/^[a-z_]+$/), label: text }).strict())
      .optional(),
    sees: z.enum(["everyone", "area", "uploader", "ours"]),
    shareable: z.boolean(),
    people_on_share: z.enum(["counts"]).optional(),
    written: z.array(z.enum(["first_round", "on_ask", "new_facts_20", "upload_end"])).min(1),
  })
  .strict();

export type ReportBlockKind = (typeof blockKinds)[number];
export type ReportScope = (typeof scopeKinds)[number];
export type ReportTopic = {
  key: string;
  name: string;
  question: string;
  style: "profil" | "is" | "gorus";
  scopes: ReportScope[];
  area: string | null;
  blocks: { kind: ReportBlockKind; min: number }[];
  figures: { key: string; label: string }[];
  sees: "everyone" | "area" | "uploader" | "ours";
  shareable: boolean;
  peopleOnShare: "counts" | null;
  written: ("first_round" | "on_ask" | "new_facts_20" | "upload_end")[];
};

export function parseReportTopic(source: string, fileName: string): ReportTopic {
  const name = `config/report-topics/${fileName}`;
  const parsed = shape.safeParse(load(source, { schema: CORE_SCHEMA }));
  if (!parsed.success) throw new Error(`${name} is not valid:\n${z.prettifyError(parsed.error)}`);
  const t = parsed.data;
  if (`${t.key}.yaml` !== fileName)
    throw new Error(`${name}: key "${t.key}" differs from the file name`);
  const scopes = Array.isArray(t.scope) ? t.scope : [t.scope];
  for (const b of t.blocks) {
    if (b.min < BLOCK_MIN[b.kind]) {
      throw new Error(
        `${name}: block ${b.kind} has min ${b.min}, below the sheet's least ${BLOCK_MIN[b.kind]}`,
      );
    }
  }
  if (t.sees === "ours" && t.shareable)
    throw new Error(`${name}: a topic for ours only cannot be shareable`);
  if (scopes.includes("area") && !t.area)
    throw new Error(`${name}: scope area needs "area:" naming the section`);
  // A topic that serves several scopes is capped by the widest of them; the narrower scope shows fewer blocks.
  const caps = scopes.flatMap((s) => (s === "batch" ? [] : [SCOPE_CAP[s]]));
  if (t.style === "profil" && caps.length > 0 && t.blocks.length > Math.max(...caps)) {
    throw new Error(
      `${name}: ${t.blocks.length} blocks, more than the cap ${Math.max(...caps)} of its scope`,
    );
  }
  return {
    key: t.key,
    name: t.name,
    question: t.question,
    style: t.style,
    scopes,
    area: t.area ?? null,
    blocks: t.blocks,
    figures: t.figures ?? [],
    sees: t.sees,
    shareable: t.shareable,
    peopleOnShare: t.people_on_share ?? null,
    written: t.written,
  };
}

export function loadReportTopics(dir = REPORT_TOPICS_DIR): ReportTopic[] {
  const topics: ReportTopic[] = [];
  const seen = new Set<string>();
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".yaml"))
    .sort()) {
    const topic = parseReportTopic(readFileSync(join(dir, file), "utf8"), file);
    if (seen.has(topic.key))
      throw new Error(`config/report-topics: two topics with the key "${topic.key}"`);
    seen.add(topic.key);
    topics.push(topic);
  }
  return topics;
}
