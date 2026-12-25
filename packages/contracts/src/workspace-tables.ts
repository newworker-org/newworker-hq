// The tables of the customer's workspace (migration 0115; docs/contracts/data.md, "The workspace"). What a screen reads is
// in workspace.ts. As in hub-tables.ts: tables.ts, values.ts and checks.ts take the schemas, the lists and the checks from
// here, so the drift test holds them to the database.

import { z } from "zod";
import { int, jsonObject, text, timestamp, uuid } from "./columns.js";
import { WORK_MEMORY_KINDS, WORK_MEMORY_STATES, WORK_ROLES } from "./workspace.js";

export const WORK_GATE_STATES = ["open", "passed", "refused", "withdrawn"] as const;
export const COMPANY_LOGO_TYPES = ["image/png", "image/webp"] as const;
export const COMPANY_LOGO_MAX_BYTES = 200 * 1024;

const who = text;
const line = (max: number) => text.min(1).max(max);
const key = text.regex(/^[a-z][a-z0-9_]{0,59}$/);

/** A company's logo: of a case, or with none the customer's own. The newest one counts. */
export const companyLogo = z.object({
  id: uuid,
  customer_id: uuid,
  case_id: uuid.nullable(),
  type: z.enum(COMPANY_LOGO_TYPES),
  bytes: z.instanceof(Uint8Array),
  sha256: text,
  source_address: line(2000).nullable(),
  who,
  at: timestamp,
});

/** The open draft of a team's settings. `patch` null: none is open, and `rev` goes on counting. */
export const teamDraft = z.object({
  product_id: uuid,
  customer_id: uuid,
  patch: jsonObject.nullable(),
  rev: int.min(1),
  who,
  at: timestamp,
});

/** A gate at which a run stopped to ask a person, and what they said. */
export const workGateRow = z.object({
  id: uuid,
  customer_id: uuid,
  case_id: uuid,
  run_id: uuid,
  gate: key,
  ask: line(1000),
  facts: z.array(z.unknown()).max(6), // each one { label, value }, as in workApproval
  state: z.enum(WORK_GATE_STATES),
  answer: key.nullable(),
  reason: line(1000).nullable(),
  who,
  at: timestamp,
  answered_by: text.nullable(),
  answered_at: timestamp.nullable(),
});

/** What the teams of a workspace know and follow. Its words may go with an erase of a person. */
export const workMemoryTable = z.object({
  id: uuid,
  customer_id: uuid,
  kind: z.enum(WORK_MEMORY_KINDS),
  text: line(500).nullable(),
  state: z.enum(WORK_MEMORY_STATES),
  product_id: uuid.nullable(),
  case_id: uuid.nullable(),
  why: line(300).nullable(),
  run_id: uuid.nullable(),
  who,
  at: timestamp,
  erased_at: timestamp.nullable(),
});

/** Every state a memory ever had, whole. The database writes it. */
export const workMemoryChangeTable = z.object({
  id: uuid,
  customer_id: uuid,
  memory_id: uuid,
  state: z.enum(WORK_MEMORY_STATES),
  text: line(500).nullable(),
  why: line(300).nullable(),
  who,
  at: timestamp,
  erased_at: timestamp.nullable(),
});

/** A step of the first set-up that is done. */
export const workSetupRow = z.object({ customer_id: uuid, step: key, done_at: timestamp, who });

export const workTables = {
  company_logo: companyLogo,
  team_draft: teamDraft,
  work_gate: workGateRow,
  work_memory: workMemoryTable,
  work_memory_change: workMemoryChangeTable,
  work_setup: workSetupRow,
} as const;

export const WORK_CHECKED_VALUES = {
  "customer_access.work_role": WORK_ROLES,
  "hub_invitation.work_role": WORK_ROLES,
  "company_logo.type": COMPANY_LOGO_TYPES,
  "work_gate.state": WORK_GATE_STATES,
  "work_memory.kind": WORK_MEMORY_KINDS,
  "work_memory.state": WORK_MEMORY_STATES,
  "work_memory_change.state": WORK_MEMORY_STATES,
} as const;

const UP_TO = (column: string, max: number) =>
  `CHECK (((char_length(${column}) >= 1) AND (char_length(${column}) <= ${max})))`;
const ERASED =
  "CHECK ((((erased_at IS NULL) = (text IS NOT NULL)) AND ((erased_at IS NULL) OR (why IS NULL))))";

export const WORK_EXPECTED_CHECKS = {
  company_logo: [
    "CHECK (((octet_length(bytes) >= 1) AND (octet_length(bytes) <= 204800)))",
    "CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))",
    "CHECK (((source_address ~ '^https?://'::text) AND (char_length(source_address) <= 2000)))",
  ],
  team_draft: ["CHECK ((jsonb_typeof(patch) = 'object'::text))", "CHECK ((rev > 0))"],
  work_gate: [
    "CHECK ((gate ~ '^[a-z][a-z0-9_]{0,59}$'::text))",
    UP_TO("ask", 1000),
    "CHECK (((jsonb_typeof(facts) = 'array'::text) AND (jsonb_array_length(facts) <= 6)))",
    "CHECK ((answer ~ '^[a-z][a-z0-9_]{0,59}$'::text))",
    UP_TO("reason", 1000),
    "CHECK ((((state = 'open'::text) = (answered_at IS NULL)) AND ((answered_at IS NULL) = (answered_by IS NULL)) AND ((answer IS NOT NULL) = (state = ANY (ARRAY['passed'::text, 'refused'::text]))) AND ((reason IS NULL) OR (state <> 'open'::text))))",
  ],
  work_memory: [UP_TO("text", 500), UP_TO("why", 300), ERASED],
  work_memory_change: [UP_TO("text", 500), UP_TO("why", 300), ERASED],
  work_setup: ["CHECK ((step ~ '^[a-z][a-z0-9_]{0,59}$'::text))"],
} as const;

export type CompanyLogo = z.infer<typeof companyLogo>;
export type TeamDraft = z.infer<typeof teamDraft>;
export type WorkGateRow = z.infer<typeof workGateRow>;
export type WorkMemoryTable = z.infer<typeof workMemoryTable>;
export type WorkMemoryChangeRow = z.infer<typeof workMemoryChangeTable>;
export type WorkSetupRow = z.infer<typeof workSetupRow>;
