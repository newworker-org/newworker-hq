// Reads and checks the files in config/. A mistake in a file stops here, with the file's name.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BUDGET_SCOPES,
  DANGER_ACT_KEEP_YEARS,
  isTeamBudgetScope,
  ROUTING_JOBS,
  SECTION_COLORS,
  THING_KINDS,
} from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import { caseSetups } from "../../services/access/src/case-run/config.js";
import type { Team } from "../../services/access/src/teams.js";
import { readStuckMinutes, readTeams } from "../../services/access/src/teams-file.js";

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const CONFIG_DIR = join(REPO_ROOT, "config");

// Sections and questions exist for these kinds of Brain. A sector Brain has none yet.
const KINDS = ["company", "own"] as const;
export type ConfigBrainKind = (typeof KINDS)[number];

const sectionSchema = z
  .strictObject({
    code: z.string().regex(/^[A-Z]$/, "one capital letter"),
    name: z.string().min(1),
    // A token name (0039): data-1 to data-6, or grey-4 / grey-5 for a section that is ours only.
    color: z.enum(SECTION_COLORS, "a colour token like data-2"),
    us_only: z.boolean(),
    // The lowest sensitivity a claim in this section can have. People is 3: personal data.
    sensitivity_floor: z.number().int().min(1).max(4).default(1),
    tip: z.string().min(1).optional(),
    found_in: z.string().min(1).optional(),
    // What belongs in the section, for the Reader (0039). A Brain may write its own.
    definition: z.string().min(1).max(2000).optional(),
  })
  .refine((s) => s.us_only || !s.color.startsWith("grey-"), {
    message: "a grey is only for a section that is ours only (us_only: true)",
    path: ["color"],
  });

const questionSchema = z.strictObject({
  code: z.string().regex(/^[A-Z][1-9][0-9]?$/, "a section letter and a number, like B3"),
  label: z.string().min(1),
  body: z.string().min(1),
});

// A type (migration 0016): a kind of thing, which sets the area and the kind of every thing that carries it.
const typeSchema = z.strictObject({
  key: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/, "lower-case letters, digits and _, starting with a letter"),
  label: z.string().min(1),
  plural: z.string().min(1),
  area: z.string().regex(/^[A-Z]$/, "one capital letter: a section of a company Brain"),
  base: z.enum(THING_KINDS),
});
const typesFileSchema = z.strictObject({ types: z.array(typeSchema).min(1) });
const PACK_NAME = /^[a-z][a-z0-9_]*$/;

// A link word (migration 0055): every Brain starts with these, pack "core" (config/relations.yaml).
const relationSchema = z.strictObject({
  key: z.string().regex(/^[a-z][a-z_]*$/, "lower-case letters and _, starting with a letter"),
  label: z.string().min(1),
  // The plain English words the link step writes that mean it: lower case, trimmed, each once in the file.
  words: z.array(
    z
      .string()
      .min(1)
      .refine((w) => w === w.trim().toLowerCase(), "lower case, no space at either end"),
  ),
  code_only: z.boolean().default(false),
});
const relationsFileSchema = z.strictObject({ relations: z.array(relationSchema).min(1) });
export type RelationRow = z.infer<typeof relationSchema> & { pack: string };

/** config/relations.yaml: each key and each plain word once; a word the link step may write has plain words. */
export function loadRelations(dir: string = CONFIG_DIR): RelationRow[] {
  const { relations } = readYaml(dir, "relations.yaml", relationsFileSchema);
  unique(
    relations.map((r) => r.key),
    "config/relations.yaml, keys",
  );
  unique(
    relations.flatMap((r) => r.words),
    "config/relations.yaml, words",
  );
  for (const r of relations) {
    if (!r.code_only && r.words.length === 0) {
      throw new Error(`config/relations.yaml: ${r.key} needs its plain words (or code_only: true)`);
    }
    if (r.code_only && r.words.length > 0) {
      throw new Error(
        `config/relations.yaml: ${r.key} is code only, so the link step has no words for it`,
      );
    }
  }
  return relations.map((r) => ({ ...r, pack: "core" }));
}

const byKind = <T extends z.ZodType>(item: T) =>
  z.strictObject({ company: z.array(item).min(1), own: z.array(item).min(1) });

const priceSchema = z.strictObject({
  model: z.string().min(1),
  valid_from: z.iso.date(),
  source: z.url(),
  usd_in: z.number().nonnegative(),
  usd_out: z.number().nonnegative(),
  usd_cache_read: z.number().nonnegative().optional(),
  usd_cache_write: z.number().nonnegative().optional(), // the 5-minute price
  usd_cache_write_1h: z.number().nonnegative().optional(),
  // A prompt longer than long_from_tokens pays the two "long" prices.
  long_from_tokens: z.number().int().positive().optional(),
  usd_in_long: z.number().nonnegative().optional(),
  usd_out_long: z.number().nonnegative().optional(),
  // The long tier has its own cache prices.
  usd_cache_read_long: z.number().nonnegative().optional(),
  usd_cache_write_long: z.number().nonnegative().optional(),
  usd_cache_write_1h_long: z.number().nonnegative().optional(),
  // The batch door (contract list 4, CA4): its price as a share of this row's prices, 50 = half. Left out: no batch
  // price, and the model's calls go the normal way.
  batch_percent: z.number().positive().max(100).optional(),
});

const exactKeys = <K extends string, V extends z.ZodType>(keys: readonly K[], value: V) =>
  z.strictObject(Object.fromEntries(keys.map((k) => [k, value])) as Record<K, V>);

const modelsSchema = z.strictObject({
  routes: exactKeys(ROUTING_JOBS, z.string().min(1)),
  prices: z.array(priceSchema),
  // The set-ups of a customer's run (config/case-run.yaml has the rest).
  case_setups: caseSetups,
  case_terms: z.string().min(1),
  // The provider's cacheable minimum by model, with its page and date in the file (review SW6-2, finding 2).
  cache_min_tokens: z.record(z.string().min(1), z.number().int().positive()).optional(),
});

// The five fixed caps are required. A team cap, "team:<key>" (0018), is optional: esad sets them when a team has one.
const budgetsSchema = z
  .strictObject({
    budgets: exactKeys(BUDGET_SCOPES, z.number().positive()).and(
      z.record(z.string(), z.number().positive()),
    ),
  })
  .superRefine((file, ctx) => {
    for (const scope of Object.keys(file.budgets)) {
      if (!(BUDGET_SCOPES as readonly string[]).includes(scope) && !isTeamBudgetScope(scope)) {
        ctx.addIssue({
          code: "custom",
          message: `unknown budget scope "${scope}"`,
          path: ["budgets", scope],
        });
      }
    }
  });

/** Whether a name is an IANA time zone, as Intl knows it ("Europe/Istanbul"). */
function knownZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

// config/packages.yaml (migration 0038): the starting numbers of a package. Every package says whether its
// numbers are still placeholders. `own` names the package the seed gives our own Brain.
const packageSchema = z
  .strictObject({
    placeholder: z.boolean(),
    month_usd: z.number().nonnegative(),
    per_team_usd: z.number().nonnegative().nullable(),
    ask_reserve_usd: z.number().nonnegative(),
    storage_bytes: z.number().int().positive(),
    seats: z.number().int().nonnegative().nullable(),
    teams: z.number().int().nonnegative().nullable(),
    rounds: z.number().int().nonnegative().nullable(),
  })
  .refine((p) => p.ask_reserve_usd <= p.month_usd, {
    message: "the Ask reserve is not more than the month",
    path: ["ask_reserve_usd"],
  });
const packagesSchema = z
  .strictObject({
    default_storage_bytes: z.number().int().positive(),
    own: z.string().regex(/^[a-z][a-z0-9_-]*$/),
    month_time_zone: z
      .string()
      .refine(knownZone, { message: "not a time zone this machine knows" }),
    packages: z.record(z.string().regex(/^[a-z][a-z0-9_-]*$/), packageSchema),
  })
  .refine((f) => f.own in f.packages, { message: "own names no package", path: ["own"] });
export type PackageFile = z.infer<typeof packagesSchema>;

// config/danger.yaml (migration 0041): how many days a Brain waits before the hand erase, by what it is, and how
// many years a line of the log of danger acts is kept. Our own Brain has no wait: it is never deleted, so the file
// may not name it. The database refuses an erase day before tomorrow, so every wait is a whole number from 1.
const waitDays = z.number().int().min(1).max(30);
const dangerSchema = z.strictObject({
  wait_days: z.strictObject({
    prospect_public_only: waitDays,
    prospect_with_files: waitDays,
    customer: waitDays,
    target: waitDays,
    sector: waitDays,
  }),
  act_record_keep_years: z.literal(DANGER_ACT_KEEP_YEARS),
});
export type DangerFile = z.infer<typeof dangerSchema>;

/** Reads config/danger.yaml alone, for the access service and the erase job. */
export function loadDanger(dir: string = CONFIG_DIR): DangerFile {
  return readYaml(dir, "danger.yaml", dangerSchema);
}

export type SectionRow = z.infer<typeof sectionSchema> & {
  brain_kind: ConfigBrainKind;
  pos: number;
};
export type QuestionRow = z.infer<typeof questionSchema> & {
  brain_kind: ConfigBrainKind;
  section_code: string;
  pos: number;
};
export type Price = z.infer<typeof priceSchema>;
export type TypeRow = z.infer<typeof typeSchema> & { pack: string; pos: number };

export type Config = {
  sections: SectionRow[];
  questions: QuestionRow[];
  routes: { job: string; model: string }[];
  prices: Price[];
  types: TypeRow[];
  /** config/relations.yaml: the link words every Brain starts with (0055). */
  relations: RelationRow[];
  budgets: { scope: string; usd: number }[];
  teams: Team[];
  /** config/teams.yaml's stuck_minutes: the file must name it (the service reads it at start). */
  stuckMinutes: number;
  packages: PackageFile;
  danger: DangerFile;
};

function readYaml<T extends z.ZodType>(dir: string, file: string, schema: T): z.infer<T> {
  // CORE_SCHEMA keeps dates as text and has no YAML 1.1 surprises.
  const raw = load(readFileSync(join(dir, file), "utf8"), { schema: CORE_SCHEMA });
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`config/${file} is not valid:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

function unique(values: string[], what: string): void {
  const seen = new Set<string>();
  for (const v of values) {
    if (seen.has(v)) throw new Error(`${what}: "${v}" appears twice`);
    seen.add(v);
  }
}

/** The core types, then every pack's, in the order of the files. A pack is the name of its file. */
function loadTypes(dir: string, areas: string[]): TypeRow[] {
  const files: { pack: string; file: string }[] = [{ pack: "core", file: "types/core.yaml" }];
  const packsDir = join(dir, "types", "packs");
  const names = readdirSync(packsDir)
    .filter((f) => f.endsWith(".yaml"))
    .map((f) => f.slice(0, -".yaml".length))
    .sort();
  for (const name of names) {
    if (!PACK_NAME.test(name) || name === "core") {
      throw new Error(
        `config/types/packs/${name}.yaml: a pack's name is lower-case letters, digits and _, and is never "core"`,
      );
    }
    files.push({ pack: name, file: `types/packs/${name}.yaml` });
  }

  const rows: TypeRow[] = [];
  const coreKeys = new Set<string>();
  for (const { pack, file } of files) {
    const { types } = readYaml(dir, file, typesFileSchema);
    unique(
      types.map((t) => t.key),
      `config/${file}`,
    );
    types.forEach((t, i) => {
      if (!areas.includes(t.area)) {
        throw new Error(`config/${file}: type ${t.key} has no area ${t.area} in a company Brain`);
      }
      if (pack === "core") coreKeys.add(t.key);
      else if (coreKeys.has(t.key)) {
        throw new Error(`config/${file}: type ${t.key} is a core type already`);
      }
      rows.push({ ...t, pack, pos: i + 1 });
    });
  }
  return rows;
}

export function loadConfig(
  dir: string = CONFIG_DIR,
  workersDir: string = join(REPO_ROOT, "workers"),
): Config {
  const sectionsFile = readYaml(dir, "sections.yaml", byKind(sectionSchema));
  const questionsFile = readYaml(dir, "questions.yaml", byKind(questionSchema));
  const models = readYaml(dir, "models.yaml", modelsSchema);
  const budgets = readYaml(dir, "budgets.yaml", budgetsSchema);
  const packages = readYaml(dir, "packages.yaml", packagesSchema);
  const danger = loadDanger(dir);

  const sections: SectionRow[] = [];
  const questions: QuestionRow[] = [];
  for (const kind of KINDS) {
    const codes = sectionsFile[kind].map((s) => s.code);
    unique(codes, `config/sections.yaml, ${kind}`);
    sectionsFile[kind].forEach((s, i) => {
      sections.push({ ...s, brain_kind: kind, pos: i + 1 });
    });

    unique(
      questionsFile[kind].map((q) => q.code),
      `config/questions.yaml, ${kind}`,
    );
    questionsFile[kind].forEach((q, i) => {
      const section_code = q.code.charAt(0);
      if (!codes.includes(section_code)) {
        throw new Error(
          `config/questions.yaml, ${kind}: question ${q.code} has no section ${section_code}`,
        );
      }
      questions.push({ ...q, brain_kind: kind, section_code, pos: i + 1 });
    });
  }

  const types = loadTypes(
    dir,
    sections.filter((x) => x.brain_kind === "company").map((x) => x.code),
  );

  unique(
    models.prices.map((p) => `${p.model} from ${p.valid_from}`),
    "config/models.yaml, prices",
  );

  return {
    sections,
    questions,
    routes: Object.entries(models.routes).map(([job, model]) => ({ job, model })),
    prices: models.prices,
    types,
    relations: loadRelations(dir),
    budgets: Object.entries(budgets.budgets).map(([scope, usd]) => ({ scope, usd })),
    // The workers config/teams.yaml names must have a card in workers/ or be marked planned.
    teams: readTeams(join(dir, "teams.yaml"), workersDir),
    stuckMinutes: readStuckMinutes(join(dir, "teams.yaml")),
    packages,
    danger,
  };
}
