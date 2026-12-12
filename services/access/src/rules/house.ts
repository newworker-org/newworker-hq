// Kurallar (plan 4, thread K; contract list 1 item 17): the house values of config/ given as plain rules.
//
// The values come from config/rules.yaml, budgets.yaml, packages.yaml and danger.yaml, read once at start (Node
// reads the files, the Worker gets them as text). Changing a value there changes the read with no code change.
// The words are here: one plain Turkish sentence per rule. No model name is ever in a rule, and the customer's
// read (view "theirs") has no Sınırlar and no money.

import {
  BRAIN_STATES,
  type BrainState,
  RULE_LINE_MAX,
  type RuleBlock,
  type RulesReply,
} from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

// ---------- The files ----------

const live = z.boolean();
const counted = (max: number) => z.strictObject({ value: z.number().int().min(0).max(max), live });

const rulesFile = z.strictObject({
  keep: z.strictObject({
    step_log_days: counted(3650),
    copies_weekly: counted(100),
    copy_days: counted(3650),
  }),
  see: z.strictObject({
    ours_level: counted(4),
    link_level: counted(4),
  }),
  gates: z.record(z.string(), z.strictObject({ live })),
  upkeep: z.strictObject({
    proposals_a_morning: counted(1000),
    asleep_days: counted(3650),
    night_hour: z.strictObject({
      value: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
      live,
    }),
    shelf_months: z.strictObject({
      price: counted(600),
      job_holder: counted(600),
      founding_year: counted(600),
    }),
  }),
});

const budgetsFile = z.object({
  budgets: z.object({
    "run:light": z.number().nonnegative(),
    "run:standard": z.number().nonnegative(),
    "run:deep": z.number().nonnegative(),
    month: z.number().nonnegative(),
    ask: z.number().nonnegative(),
  }),
});

const packagesFile = z.object({ default_storage_bytes: z.number().int().positive() });

const waitDays = z.number().int().min(1);
const dangerFile = z.object({
  wait_days: z.object({
    prospect_public_only: waitDays,
    prospect_with_files: waitDays,
    customer: waitDays,
    target: waitDays,
    sector: waitDays,
  }),
  act_record_keep_years: z.number().int().positive(),
});

/** The gates of ruling 4 (designs/4-agent-area.md): every key in rules.yaml must be one of these. */
const GATE_WORDS = {
  leaves_house: "Dışarı çıkan ya da müşterinin göreceği her şeyi bir kişi onaylar.",
  person_fact: "Bir kişi hakkındaki her bilgiyi bir kişi onaylar.",
  money_fact: "Parayla ilgili her bilgiyi bir kişi onaylar.",
  open_clash: "Denetimin çözemediği her çelişkiyi bir kişi çözer.",
  cap_raise: "Bir sınırı yükseltmeyi bir kişi onaylar.",
  new_card_version: "Bir ajanın kartının ya da becerisinin yeni sürümünü bir kişi onaylar.",
} as const;
type GateKey = keyof typeof GATE_WORDS;

export type HouseFiles = { rules: string; budgets: string; packages: string; danger: string };

export type HouseRules = {
  rules: z.infer<typeof rulesFile>;
  budgets: z.infer<typeof budgetsFile>["budgets"];
  storageBytes: number;
  danger: z.infer<typeof dangerFile>;
};

function read<T>(name: string, text: string, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(load(text, { schema: CORE_SCHEMA }));
  if (!parsed.success) {
    const where = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`config/${name} cannot be read as Kurallar: ${where}`);
  }
  return parsed.data;
}

/** The house rules from the files' text. A mistake stops here, with the file's name. */
export function houseRulesFromText(files: HouseFiles): HouseRules {
  const rules = read("rules.yaml", files.rules, rulesFile);
  for (const key of Object.keys(rules.gates)) {
    if (!(key in GATE_WORDS)) throw new Error(`config/rules.yaml: gates.${key} has no sentence`);
  }
  const house: HouseRules = {
    rules,
    budgets: read("budgets.yaml", files.budgets, budgetsFile).budgets,
    storageBytes: read("packages.yaml", files.packages, packagesFile).default_storage_bytes,
    danger: read("danger.yaml", files.danger, dangerFile),
  };
  // Every read once now, so a value that makes a line too long stops the service at start, not a request later.
  for (const state of [null, ...BRAIN_STATES]) {
    rulesRead(house, {
      brain: state === null ? null : { slug: "x", state },
      view: "ours",
      pack: null,
    });
  }
  return house;
}

// ---------- The words ----------

/** Dollars as the screen writes them: "150 $", "0,50 $". */
export const usd = (n: number): string =>
  `${Number.isInteger(n) ? String(n) : n.toFixed(2).replace(".", ",")} $`;
/** Decimal bytes as gigabytes: "50 GB". */
const gb = (bytes: number): string =>
  `${String(Math.round((bytes / 1e9) * 10) / 10).replace(".", ",")} GB`;

/** A Brain's package as the read needs it (null money where the viewer does not see money). */
export type PackageLimits = {
  month_usd: number | null;
  per_team_usd: number | null;
  ask_reserve_usd: number | null;
  storage_bytes: number;
  seats: number | null;
  teams: number | null;
  rounds: number | null;
};

export type RulesFor = {
  /** The Brain's slug and state, or null for the house. */
  brain: { slug: string; state: BrainState } | null;
  /** "theirs": what a customer's person reads. */
  view: "ours" | "theirs";
  /** The Brain's open package, or null (the house numbers hold). */
  pack: PackageLimits | null;
  /** False for a role that does not see money: no line with a sum of money. Left out: true. */
  money?: boolean;
  /** The Brain's own values (brain_rule, 0058). A key it may not set, or a value out of shape, is left out. */
  own?: readonly OwnRule[];
  /**
   * S6.1: the house's subgroup line for this Brain (config/things.yaml; 0: every thing is one). Left out: no line in
   * Kurallar for it. The Brain's own (key `things.subgroup_at`, set in Alanlar) wins.
   */
  subgroupAt?: number;
};

/** One row of brain_rule as the read needs it: `by` is the person's name. */
export type OwnRule = { key: string; value: unknown; by: string; at: string };

const hour = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
/**
 * The rules a Brain may set for itself, and the value each takes. Kurallar's limits come from the package, the
 * levels and the gates never change per Brain (a Brain may add a gate later, never remove one).
 */
export const OWN_KEYS = {
  "keep.step_log_days": z.number().int().min(1).max(3650),
  "keep.copies_weekly": z.number().int().min(1).max(100),
  "keep.copy_days": z.number().int().min(1).max(3650),
  "upkeep.proposals_a_morning": z.number().int().min(1).max(1000),
  "upkeep.asleep_days": z.number().int().min(1).max(3650),
  "upkeep.night_hour": hour,
  "upkeep.shelf_months.price": z.number().int().min(0).max(600),
  "upkeep.shelf_months.job_holder": z.number().int().min(0).max(600),
  "upkeep.shelf_months.founding_year": z.number().int().min(0).max(600),
  // S6.1: the subgroup line. Its house value is config/things.yaml's, not rules.yaml's (subgroupLine below).
  "things.subgroup_at": z.number().int().min(1).max(50),
} as const;
/** The key of the subgroup line: its house value lives in config/things.yaml. */
export const SUBGROUP_LINE_KEY = "things.subgroup_at";
export type OwnKey = keyof typeof OWN_KEYS;
/** The house's value of a key that a Brain can change (rules.yaml). */
export function houseValue(house: HouseRules, key: OwnKey, subgroupAt = 0): unknown {
  if (key === SUBGROUP_LINE_KEY) return subgroupAt;
  let at: Record<string, unknown> = house.rules as unknown as Record<string, unknown>;
  for (const part of key.split(".")) at = at[part] as Record<string, unknown>;
  return at.value;
}
export const isOwnKey = (key: string): key is OwnKey => Object.hasOwn(OWN_KEYS, key);

/** The house rules with this Brain's own values written in, and the keys that took one. */
function withOwn(
  house: HouseRules,
  own: readonly OwnRule[],
): { house: HouseRules; took: Map<string, OwnRule>; line: number | null } {
  const rules = structuredClone(house.rules);
  const took = new Map<string, OwnRule>();
  let line: number | null = null;
  for (const row of own) {
    if (!isOwnKey(row.key)) continue;
    const value = OWN_KEYS[row.key].safeParse(row.value);
    if (!value.success) continue;
    if (row.key === SUBGROUP_LINE_KEY) {
      line = value.data as number;
      took.set(row.key, row);
      continue;
    }
    // The key names its place in rules.yaml: keep.copy_days is rules.keep.copy_days.value.
    let at: Record<string, unknown> = rules as unknown as Record<string, unknown>;
    for (const part of row.key.split(".")) at = at[part] as Record<string, unknown>;
    at.value = value.data;
    took.set(row.key, row);
  }
  return { house: { ...house, rules }, took, line };
}

/** The subgroup line's sentence (S6.1). */
function subgroupLine(value: number): Line {
  return line(
    SUBGROUP_LINE_KEY,
    value === 0
      ? "Adı geçen her konu bir alt gruptur ve Haritada topunu alır."
      : `Bir konu en az ${value} bilgi ya da bağla alt grup olur ve Haritada topunu alır.`,
  );
}

type Line = RulesReply["blocks"][number]["lines"][number];
const line = (key: string, text: string, isLive = true): Line => {
  if (text.length > RULE_LINE_MAX) throw new Error(`rule ${key} is longer than ${RULE_LINE_MAX}`);
  return { key, text, live: isLive, own: null };
};

function keepLines(house: HouseRules, brain: RulesFor["brain"]): Line[] {
  const { keep } = house.rules;
  const wait = house.danger.wait_days;
  const waits: Line[] = [];
  const state = brain?.state ?? null;
  if (state === "ours") waits.push(line("keep.erase_wait.ours", "Bizim Beynimiz hiç silinmez."));
  if (state === null || state === "customer")
    waits.push(
      line(
        "keep.erase_wait.customer",
        `Silinmesi istenen bir müşteri Beyni ${wait.customer} gün bekler, sonra silinir.`,
      ),
    );
  if (state === null || state === "prospect") {
    waits.push(
      line(
        "keep.erase_wait.prospect_with_files",
        `Dosyası olan bir aday Beyni silinmeden önce ${wait.prospect_with_files} gün bekler.`,
      ),
      line(
        "keep.erase_wait.prospect_public_only",
        `Dosyası olmayan bir aday Beyni silinmeden önce ${wait.prospect_public_only} gün bekler.`,
      ),
    );
  }
  if (state === null || state === "target")
    waits.push(
      line("keep.erase_wait.target", `Bir hedef Beyni silinmeden önce ${wait.target} gün bekler.`),
    );
  if (state === null || state === "sector")
    waits.push(
      line("keep.erase_wait.sector", `Bir sektör Beyni silinmeden önce ${wait.sector} gün bekler.`),
    );
  return [
    line("keep.files", "Yüklenen dosyalar Beyin silinene kadar saklanır."),
    line(
      "keep.step_log_days",
      `İşlerin adım kayıtları ${keep.step_log_days.value} gün sonra silinir; Geçmiş sekmesindeki satırlar kalır.`,
      keep.step_log_days.live,
    ),
    line(
      "keep.copies_weekly",
      `Haftalık kopyaların son ${keep.copies_weekly.value} tanesi tutulur.`,
      keep.copies_weekly.live,
    ),
    line("keep.copy_days", `Her kopya ${keep.copy_days.value} gün saklanır.`, keep.copy_days.live),
    ...waits,
    line(
      "keep.erase_record_years",
      `Silme kaydı ${house.danger.act_record_keep_years} yıl saklanır; silinen bilgiyi içermez.`,
    ),
  ];
}

function seeLines(house: HouseRules): Line[] {
  const { see } = house.rules;
  return [
    line("see.level_1", "1. düzey: herkese açık bilgi."),
    line("see.level_2", "2. düzey: şirket içi bilgi."),
    line(
      "see.level_3",
      "3. düzey: kişisel veri; kişiler hakkındaki her bilgi en az bu düzeydedir.",
    ),
    line("see.level_4", "4. düzey: gizli bilgi."),
    line(
      "see.ours_level",
      `newworker ekibinden giriş yapan herkes ${see.ours_level.value}. düzeye kadar görür.`,
      see.ours_level.live,
    ),
    line(
      "see.link_level",
      `Paylaşım bağlantısı yalnızca onaylı baskıyı, ${see.link_level.value}. düzeye kadar gösterir.`,
      see.link_level.live,
    ),
  ];
}

function gateLines(house: HouseRules): Line[] {
  const gates = Object.entries(house.rules.gates).map(([key, g]) =>
    line(`gates.${key}`, GATE_WORDS[key as GateKey], g.live),
  );
  return [
    ...gates,
    line("gates.floor", "Bir Beyin bu onaylara yenisini ekleyebilir, hiçbirini kaldıramaz."),
  ];
}

function upkeepLines(house: HouseRules): Line[] {
  const { upkeep } = house.rules;
  const shelf = upkeep.shelf_months;
  const stale = (key: keyof typeof shelf, what: string) =>
    line(
      `upkeep.shelf_months.${key}`,
      shelf[key].value === 0
        ? `${what} hiç eskimez.`
        : `${what} ${shelf[key].value} ay sonra eski sayılır.`,
      shelf[key].live,
    );
  return [
    stale("price", "Fiyat bilgisi"),
    stale("job_holder", "Kimin hangi işte olduğu"),
    stale("founding_year", "Kuruluş yılı"),
    line("upkeep.contract_end", "Bir sözleşme bilgisi bitiş gününe kadar geçerlidir."),
    line(
      "upkeep.hard_keys",
      "Aynı vergi, sicil ya da sözleşme numarası veya e-posta, aynı şirket ya da kişi demektir.",
    ),
    line(
      "upkeep.proposals_a_morning",
      `Bakım her sabah en fazla ${upkeep.proposals_a_morning.value} öneri getirir, kalanı bekler.`,
      upkeep.proposals_a_morning.live,
    ),
    line(
      "upkeep.night_hour",
      `Gece bakımının başlama saati, İstanbul saatiyle ${upkeep.night_hour.value}.`,
      upkeep.night_hour.live,
    ),
    line(
      "upkeep.asleep_days",
      `${upkeep.asleep_days.value} gün dokunulmayan bir Beyin uykuya geçer.`,
      upkeep.asleep_days.live,
    ),
  ];
}

function limitLines(
  house: HouseRules,
  brain: RulesFor["brain"],
  pack: PackageLimits | null,
  money: boolean,
): Line[] {
  const b = house.budgets;
  const lines: Line[] = !money
    ? []
    : [
        line(
          "limits.house_month_usd",
          `newworker'ın bütün harcaması ayda en fazla ${usd(b.month)}.`,
        ),
        line(
          "limits.run_light_usd",
          `Hafif bir araştırma turu en fazla ${usd(b["run:light"])} harcar.`,
        ),
        line(
          "limits.run_standard_usd",
          `Standart bir araştırma turu en fazla ${usd(b["run:standard"])} harcar.`,
        ),
        line(
          "limits.run_deep_usd",
          `Derin bir araştırma turu en fazla ${usd(b["run:deep"])} harcar.`,
        ),
        line("limits.ask_usd", `Bir soru en fazla ${usd(b.ask)} harcar, fazlası sıraya girer.`),
      ];
  if (brain === null || pack === null) {
    lines.push(
      line(
        "limits.storage_bytes",
        brain === null
          ? `Paketi olmayan bir Beyin ${gb(house.storageBytes)} yer kullanabilir.`
          : `Bu Beynin paketi yok: ${gb(house.storageBytes)} yer kullanabilir.`,
      ),
    );
    return lines;
  }
  if (pack.month_usd !== null)
    lines.push(line("limits.month_usd", `Bu Beyin ayda en fazla ${usd(pack.month_usd)} harcar.`));
  if (pack.per_team_usd !== null)
    lines.push(
      line("limits.per_team_usd", `Bir ekip ayda en fazla ${usd(pack.per_team_usd)} harcar.`),
    );
  if (pack.ask_reserve_usd !== null && pack.ask_reserve_usd > 0)
    lines.push(
      line("limits.ask_reserve_usd", `Sorular için her ay ${usd(pack.ask_reserve_usd)} ayrılır.`),
    );
  lines.push(line("limits.storage_bytes", `Bu Beyin ${gb(pack.storage_bytes)} yer kullanabilir.`));
  if (pack.seats !== null)
    lines.push(line("limits.seats", `Bu Beyinde en fazla ${pack.seats} kişi çalışabilir.`));
  if (pack.teams !== null)
    lines.push(line("limits.teams", `Bu Beyinde en fazla ${pack.teams} ekip açık olabilir.`));
  if (pack.rounds !== null)
    lines.push(line("limits.rounds", `Ayda en fazla ${pack.rounds} araştırma turu yapılır.`));
  return lines;
}

/** Kurallar for the house or one Brain, for us or for the customer's person. */
export function rulesRead(houseRules: HouseRules, at: RulesFor): RulesReply {
  const { house, took, line: ownLine } = withOwn(houseRules, at.own ?? []);
  const upkeep = upkeepLines(house);
  // S6.1: subgroups are ours only (Ayarlar → Alanlar), like Sınırlar: the customer's read has no subgroup line.
  if (at.subgroupAt !== undefined && at.view === "ours")
    upkeep.push(subgroupLine(ownLine ?? at.subgroupAt));
  const blocks: { key: RuleBlock; lines: Line[] }[] = [
    { key: "saklama", lines: keepLines(house, at.brain) },
    { key: "kim", lines: seeLines(house) },
    { key: "onay", lines: gateLines(house) },
    { key: "bakim", lines: upkeep },
  ];
  if (at.view === "ours")
    blocks.push({
      key: "sinirlar",
      lines: limitLines(house, at.brain, at.pack, at.money ?? true),
    });
  if (took.size > 0) {
    // The house's own sentence beside each changed line, so a reader sees what changed.
    const plain = rulesRead(houseRules, { ...at, own: [] });
    const houseText = new Map(plain.blocks.flatMap((b) => b.lines.map((l) => [l.key, l.text])));
    for (const block of blocks) {
      for (const l of block.lines) {
        const mine = took.get(l.key);
        // The customer's read names us, not one of our people.
        if (mine)
          l.own = {
            by: at.view === "theirs" ? "newworker" : mine.by,
            at: mine.at,
            house: houseText.get(l.key) ?? l.text,
          };
      }
    }
  }
  // C2.3 (the lead): the customer's read holds only rules that apply today; a block left with none goes.
  const shown =
    at.view === "theirs"
      ? blocks
          .map((b) => ({ ...b, lines: b.lines.filter((l) => l.live) }))
          .filter((b) => b.lines.length > 0)
      : blocks;
  return { brain: at.brain?.slug ?? null, view: at.view, blocks: shown };
}
