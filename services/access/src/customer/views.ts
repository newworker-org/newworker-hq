// What a team thinks beside its findings (docs/contracts/customer-files.md, "The other view and the ideas"): the case
// against, the ideas, and what is left of them after somebody tried to bring them down. Each rests on findings that stand.
// The agents hand these in; what code turns down by itself, and with which words a person reads it, stands here. Pure.

import { type IDEA_FELL_AT, IDEA_FELL_BY_ATTACK } from "@hq/contracts";
import { z } from "zod";
import type { TeamFile, VersionFile } from "./forms.js";
import { type Grades, isWeak } from "./grades.js";
import { type Carrier, nameWithin, peopleNamed, whyNot } from "./reading.js";

const line = (max: number) => z.string().trim().min(1).max(max);
const no = z.number().int().min(1);
const nos = z.array(no).max(30);

// ---------- the case against ----------
export const VERDICTS = ["holds", "even", "outweighs"] as const;
export const against = z.strictObject({
  explanations: z
    .array(
      z.strictObject({
        says: line(200),
        ours: z.boolean().describe("true for the one the reason to call rests on"),
        fits: nos.describe("the claims that fit it"),
        against: nos.describe("the claims that speak against it"),
      }),
    )
    .min(3)
    .max(5)
    .describe(
      "what else the same findings could mean, ours among them. Hold every claim against every one",
    ),
  case_against: z.strictObject({
    text: line(240).describe(
      "the best honest reason to leave it alone, for a person with a minute",
    ),
    because: line(500).describe("how it follows from the claims"),
    claims: nos.min(1),
  }),
  weakest: z
    .strictObject({ claim: no, why: line(200) })
    .describe("the weakest claim ours can't do without"),
  would_change: z
    .strictObject({ ask: line(200), where: line(200) })
    .describe("the one fact that would settle it, as a question a person can answer"),
  verdict: z
    .enum(VERDICTS)
    .describe(
      "holds: least speaks against ours. even: another explains it as well. outweighs: another has less against it, and a sure claim speaks against ours",
    ),
});
export type Against = z.infer<typeof against>;

/** A finding as the agents of this file may use it. */
export type Ground = Carrier & { grades?: Grades | null };
const standing = (claims: readonly Ground[], n: number) => {
  const c = claims.find((x) => x.no === n);
  if (!c) return `there is no claim ${n} in this case`;
  const why = c.mark === "unknown" ? null : whyNot(c);
  return why === null ? null : `claim ${n} does not stand: ${why}`;
};
const isSure = (c: Ground | undefined) =>
  c !== undefined && c.mark === "sourced" && !isWeak(c.grades) && (c.grades?.fact ?? 2) <= 2;

/** Why the case against can't be taken, or nothing. */
export function againstFaults(a: Against, claims: readonly Ground[], team: TeamFile): string[] {
  const out: string[] = [];
  const named = [
    ...a.explanations.flatMap((e) => [...e.fits, ...e.against]),
    ...a.case_against.claims,
    a.weakest.claim,
  ];
  for (const n of new Set(named)) {
    const why = standing(claims, n);
    if (why) out.push(why);
  }
  const ours = a.explanations.filter((e) => e.ours);
  if (ours.length !== 1) out.push('explanations: exactly one is "ours"');
  const sure = (ours[0]?.against ?? []).some((n) => isSure(claims.find((c) => c.no === n)));
  if (a.verdict === "outweighs" && !sure)
    out.push('"outweighs" needs a sure claim that speaks against ours. Without one it is "even"');
  const texts = [
    ...a.explanations.map((e) => e.says),
    ...[a.weakest.why, a.would_change.ask, a.would_change.where],
  ];
  const who = nameWithin(texts, peopleNamed(claims, team));
  if (who) out.push(`leave the name out (claim ${who.no}): say what the person does there`);
  return out;
}

// ---------- the ideas ----------
export const idea = z.strictObject({
  service: z
    .string()
    .max(60)
    .optional()
    .describe("the key of the one service it belongs to. Needed where the profile lists services"),
  text: line(300).describe("what it is and what one would see, in two short sentences"),
  because: line(300).describe("why this company and why now, from the claims"),
  claims: nos.min(1).max(8).describe("the numbers of the claims it stands on"),
});
export type Idea = z.infer<typeof idea>;

type Fell = (typeof IDEA_FELL_AT)[number];
/** The words a person reads beside an idea that fell. */
export const FELL: Record<Fell, string> = {
  service_off: "Bu hizmet kapalı",
  no_ground: "Sağlam bir bulguya dayanmıyor",
  fits_anyone: "Herhangi bir şirkete uyar",
  exists_already: "Daha önce yapılmış",
  no_link: "Bulgularla bağı kurulmuyor",
  harms: "Şirkete zarar verebilir",
  vague: "Ne olduğu gözde canlanmıyor",
  double: "Başka bir fikirle aynı",
  weaker: "Kalanlardan daha zayıf",
};

/** What is wrong with the form of an idea, so its writer can say it again. */
export function ideaFaults(i: Idea, claims: readonly Ground[], team: TeamFile): string[] {
  const out = i.claims.flatMap((n) => standing(claims, n) ?? []);
  if (team.services && !team.services.some((s) => s.key === i.service))
    out.push(`service: one of ${team.services.map((s) => s.key).join(", ")}`);
  const who = nameWithin([i.text, i.because], peopleNamed(claims, team));
  if (who) out.push(`leave the name out (claim ${who.no})`);
  return out;
}
/** What code turns down by itself, before anybody argues about it. */
export function turnedDown(
  i: Idea,
  claims: readonly Ground[],
  team: TeamFile,
): { at: Fell; why: string } | null {
  const service = team.services?.find((s) => s.key === i.service);
  if (service?.on === false)
    return { at: "service_off", why: `“${service.name}” hizmeti kapalı olduğu için önerilmedi.` };
  if (!i.claims.some((n) => isSure(claims.find((c) => c.no === n))))
    return {
      at: "no_ground",
      why: "Dayandığı bulguların hiçbiri tek başına yeterince sağlam değil.",
    };
  return null;
}

/** An order that has nothing to do with who wrote first: the same for one run each time it is asked. */
export function drawn<T>(list: readonly T[], seed: string): T[] {
  const lot = (i: number) => {
    let h = 2166136261;
    for (const c of `${seed}:${i}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  };
  return list
    .map((x, i) => ({ x, at: lot(i) }))
    .toSorted((a, b) => a.at - b.at)
    .map(({ x }) => x);
}

// ---------- what is left of them ----------
export const verdictOn = z.strictObject({
  idea: no.describe("its number in your list"),
  keep: z.boolean(),
  place: z.number().int().min(1).max(5).optional().describe("of a kept one: 1 for the best"),
  fell_at: z
    .enum(IDEA_FELL_BY_ATTACK)
    .optional()
    .describe(
      "of one that falls: fits_anyone another company could take it as well. exists_already this company, a rival or our customer did it. no_link the findings don't lead to it. harms it touches a complaint, a loss or a ban. vague nobody can picture it. double another idea says the same. weaker the others are better",
    ),
  why: line(200).describe("one sentence for the page: why it stays, or why it falls"),
  could_break: line(200).optional().describe("of a kept one: what could still bring it down"),
});
export type VerdictOn = z.infer<typeof verdictOn>;
export type Judged = Idea & {
  no: number;
  state: "kept" | "refused";
  place: number | null;
  fell: Fell | null;
  why: string;
  couldBreak: string | null;
};

/** Every idea with what became of it. At most "most" stay; of more, the last places fall. */
export function judged(
  ideas: readonly (Idea & { no: number })[],
  verdicts: readonly VerdictOn[],
  { most, claims, team }: { most: number; claims: readonly Ground[]; team: TeamFile },
): Judged[] {
  const said = new Map(verdicts.map((v) => [v.idea, v]));
  const down = new Map(ideas.map((i) => [i.no, turnedDown(i, claims, team)]));
  const kept = ideas
    .filter((i) => !down.get(i.no) && said.get(i.no)?.keep)
    .toSorted((a, b) => (said.get(a.no)?.place ?? 9) - (said.get(b.no)?.place ?? 9))
    .slice(0, most)
    .map((i) => i.no);
  return ideas.map((i) => {
    const code = down.get(i.no);
    const v = said.get(i.no);
    const at = kept.indexOf(i.no);
    if (at >= 0 && v)
      return {
        ...{ ...i, state: "kept", place: at + 1, fell: null },
        ...{ why: v.why, couldBreak: v.could_break ?? null },
      };
    const fell = code?.at ?? (v?.keep ? "weaker" : (v?.fell_at ?? "weaker"));
    const why = code?.why ?? v?.why ?? "Bu fikre sıra gelmedi.";
    return { ...i, state: "refused", place: null, fell, why, couldBreak: null };
  });
}

// ---------- who writes which line ----------
/** The rule of the team that the case against answers, if its file has one that is on. */
export const againstRule = ({ team }: Pick<VersionFile, "team">) =>
  team.stop_rules.find((r) => r.active && r.view === "against");
/** The opening lines the agent that argues against writes, so the writer doesn't. */
export const linesAgainst = (team: TeamFile): string[] => {
  const { brief } = team.front ?? {};
  return team.agents.some((a) => a.job === "case_counter")
    ? [brief?.against, brief?.unknown].filter((k) => k !== undefined)
    : [];
};
/** Whether a part of a run is still wanted: a part whose outputs are all switched off is not done. */
export function isWanted(team: Pick<TeamFile, "outputs">, part: "write" | "ideas"): boolean {
  const makes = (team.outputs ?? []).filter(
    (o) => o.made_by === part || (part === "write" && o.made_by === undefined && o.key === "rapor"),
  );
  return makes.length === 0 || makes.some((o) => o.on !== false);
}
