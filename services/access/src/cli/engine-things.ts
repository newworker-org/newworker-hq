// pnpm engine:things <brain>                         a count, read only: things, subgroups, candidates, one-sign
//                                                    things, things named as a source's title, and the Brain's own
//                                                    name as more than one ball. Then the merge list, as text.
// pnpm engine:things <brain> --list <file>           the same, and the merge list written to <file> (JSON) for a
//                                                    person to read. Remove a group or a line to leave it out.
// pnpm engine:things <brain> --report <file.md>      the same, and the count and the list written to <file.md> as
//                                                    a page a person reads before saying yes. Nothing is merged.
// pnpm engine:things <brain> --numbers               the count, the size of the merge list and the links by state
//                                                    (S1.5), as numbers only: no thing's name or kind. For a public log (the deploy workflow:
//                                                    the repository is public, so its run logs are too).
// pnpm engine:things <brain> --suggest               the merge list as "Aynı mı?" cards in Bekleyen, biggest groups
//                                                    first, at most 20 open at a time, never a card twice. Nothing is
//                                                    merged: a person's yes on a card merges the pair.
//                                                    Prints numbers only, like --numbers.
// pnpm engine:things <brain> --apply <file> --by <e-mail>
//                                                    a person's yes: merges every pair left in <file>, as a person
//                                                    merges an "Aynı mı?" card. Each merge is undone exactly by "Geri
//                                                    al". All pairs or none.
//
// Task T8-5 (page 8 part 3, point 6). It calls no model, so it costs nothing. It signs in as the access service's own
// login (ACCESS_DATABASE_URL). The subgroup line is config/things.yaml's for this Brain.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { createData } from "../data/index.js";
import { nodePool } from "../platform/node.js";
import { readThingsConfig } from "../work/things-config.js";
import {
  CARDS_AT_A_TIME,
  type CountThing,
  cardOrder,
  countThings,
  mergeList,
} from "../work/things-count.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const one = z
  .object({ id: z.string().regex(ID), name: z.string(), kind: z.string() })
  .passthrough();
const listFile = z.object({
  brain: z.string(),
  groups: z.array(z.object({ keep: one, into: z.array(one).min(1) })),
});

const said = (t: CountThing) => `${t.name} (${t.kind}, ${t.signs} sign${t.signs === 1 ? "" : "s"})`;

export async function engineThings(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
): Promise<number> {
  const which = args[0]?.trim();
  const flag = (name: string) => {
    const at = args.indexOf(name);
    return at < 0 ? undefined : (args[at + 1] ?? "");
  };
  const known = new Set(["--list", "--apply", "--by", "--report"]);
  const numbers = args.slice(1).includes("--numbers");
  const suggest = args.slice(1).includes("--suggest");
  const odd = args
    .slice(1)
    .filter((a) => a !== "--numbers" && a !== "--suggest")
    .filter((a, i, all) => (a.startsWith("--") ? !known.has(a) : !known.has(all[i - 1] ?? "")));
  const list = flag("--list");
  const report = flag("--report");
  const apply = flag("--apply");
  const by = flag("--by");
  const bad = (v: string | undefined) => v === "" || v?.startsWith("--");
  if (
    !which ||
    which.startsWith("--") ||
    odd.length > 0 ||
    bad(list) ||
    bad(apply) ||
    bad(by) ||
    bad(report)
  ) {
    say(
      "Use: pnpm engine:things <brain> [--list <file>] [--report <file.md>] [--numbers | --suggest] [--apply <file> --by <e-mail>]",
    );
    return 2;
  }
  if (
    (numbers || suggest) &&
    (numbers === suggest ||
      list !== undefined ||
      report !== undefined ||
      apply !== undefined ||
      by !== undefined)
  ) {
    say("--numbers and --suggest each go alone. Neither merges anything.");
    return 2;
  }
  if (apply !== undefined && (by === undefined || list !== undefined || report !== undefined)) {
    say(
      "--apply needs --by <e-mail> (the person who said yes), and goes without --list or --report.",
    );
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    // By slug only: the subgroup line and the list file name a Brain by its slug.
    const brain = ID.test(which) ? null : await data.brainIdOf(which);
    if (!brain) {
      say(`No Brain with the slug "${which}".`);
      return 1;
    }

    if (apply !== undefined) {
      const person = await data.personByEmail(by ?? "");
      if (!person) {
        say(`No person with the e-mail "${by}". Nothing was merged.`);
        return 1;
      }
      const parsed = listFile.safeParse(JSON.parse(readFileSync(apply, "utf8")));
      if (!parsed.success) {
        say(`${apply} is not a merge list made by this command. Nothing was merged.`);
        return 1;
      }
      if (parsed.data.brain !== which) {
        say(
          `${apply} is the list of "${parsed.data.brain}", not of "${which}". Nothing was merged.`,
        );
        return 1;
      }
      const pairs = parsed.data.groups.flatMap((g) =>
        g.into.map((t) => ({ keep: g.keep.id, into: t.id })),
      );
      // A person may leave pairs out, never add one: every pair must be on the list this command makes now (same name,
      // a person only with a person, never A.Ş. with Ltd., never a refused pair).
      const allowed = new Set(
        mergeList(await data.readForCount(brain)).flatMap((g) =>
          g.into.map((t) => `${g.keep.id}|${t.id}`),
        ),
      );
      const odd = pairs.filter((p) => !allowed.has(`${p.keep}|${p.into}`));
      if (odd.length > 0) {
        say(
          `${odd.length} pair(s) in ${apply} are not on the merge list as it stands now (added by hand, or merged or refused since). Nothing was merged. Make the list again with --list.`,
        );
        return 1;
      }
      const done = await data.mergeByList(brain, pairs, person.id);
      const n = (o: string) => done.filter((d) => d.outcome === o).length;
      say(
        `Merged ${n("merged")} of ${pairs.length}. Merged before: ${n("already")}. Refused by a person before: ${n("refused")}. No longer there: ${n("gone")}.`,
      );
      say(
        "Each merge can be undone exactly by its match row (undoMerge); the HQ has no button for it yet.",
      );
      return 0;
    }

    const input = await data.readForCount(brain);
    // S6.1: the Brain's own line (Ayarlar, Alanlar) first, as the Map and the Matcher read it.
    const line = (await data.subgroups.ownLine(brain)) ?? readThingsConfig().subgroupAt(which);
    const c = countThings(input, line);
    if (suggest) {
      // Numbers only, every line fixed text: the names are on the cards, behind the HQ's sign-in.
      const r = await data.suggestFromList(brain, cardOrder(mergeList(input)), CARDS_AT_A_TIME);
      say(
        `"Aynı mı?" cards made: ${r.made}. Still open from before: ${r.waiting}. Had a card or an answer already: ${r.there}. No longer there: ${r.gone}. Left for a later run: ${r.later}.`,
      );
      say("Nothing was merged. A person's yes on a card merges the pair.");
      return 0;
    }
    if (numbers) {
      // Numbers only, every line fixed text: no name, kind or other text read from the Brain.
      const groups = mergeList(input);
      say(`The subgroup line: ${line} signs (the Brain's own, else config/things.yaml).`);
      say(`Things (not merged): ${c.things}`);
      say(`  subgroups (a ball): ${c.subgroups}`);
      say(`  candidates (no ball yet): ${c.candidates}`);
      say(`  with one sign: ${c.oneSign}`);
      say(`  named as a source's title: ${c.titles.length}`);
      say(`  named as the Brain itself: ${c.ownBalls.length}`);
      say(
        `Merge list: ${groups.length} groups, ${groups.reduce((n, g) => n + g.into.length, 0)} merges. Nothing was merged. The names: pnpm engine:things ${which} --report <file.md>, on a machine of ours.`,
      );
      // S1.5: the links (claims of kind relation), by state.
      const links = await data.linkCounts(brain);
      say(
        `Links: ${Object.values(links).reduce((n, v) => n + v, 0)} (proposed ${links.proposed}, live ${links.live}, closed ${links.closed}, superseded ${links.superseded}, rejected ${links.rejected})`,
      );
      return 0;
    }
    say(`Brain "${input.own}". The subgroup line: ${line} signs (config/things.yaml).`);
    say(`Things (not merged): ${c.things}`);
    say(`  subgroups (a ball): ${c.subgroups}`);
    say(`  candidates (no ball yet): ${c.candidates}`);
    say(`  with one sign: ${c.oneSign}`);
    say(`  named as a source's title: ${c.titles.length}`);
    for (const t of c.titles) say(`    ${said(t)}`);
    say(
      `  named as the Brain itself: ${c.ownBalls.length}${c.ownBalls.length > 1 ? " (one is right)" : ""}`,
    );
    for (const t of c.ownBalls) say(`    ${said(t)}`);

    const groups = mergeList(input);
    const pairs = groups.reduce((n, g) => n + g.into.length, 0);
    say(
      `Merge list: ${groups.length} groups, ${pairs} merges (same name, folded; never A.Ş. with Ltd.).`,
    );
    for (const g of groups) {
      say(`  keep ${said(g.keep)}`);
      for (const t of g.into) say(`    + ${said(t)}`);
    }
    if (report !== undefined) {
      const row = (t: CountThing) => `| ${t.name.replace(/\|/g, "/")} | ${t.kind} | ${t.signs} |`;
      const page = [
        `# Our own Brain: count and merge list (${which})`,
        "",
        `Made by \`pnpm engine:things ${which} --report\` on ${new Date().toISOString().slice(0, 10)}. Read only: nothing was merged. The subgroup line is ${line} signs (config/things.yaml).`,
        "",
        "## Count",
        "",
        `- Things (not merged): ${c.things}`,
        `- Subgroups (a ball): ${c.subgroups}`,
        `- Candidates (no ball yet): ${c.candidates}`,
        `- With one sign: ${c.oneSign}`,
        `- Named as a source's title: ${c.titles.length}`,
        `- Named as the Brain itself: ${c.ownBalls.length}${c.ownBalls.length > 1 ? " (one is right)" : ""}`,
        "",
        ...(c.titles.length > 0
          ? [
              "### Named as a source's title",
              "",
              "| Name | Kind | Signs |",
              "|---|---|---|",
              ...c.titles.map(row),
              "",
            ]
          : []),
        ...(c.ownBalls.length > 0
          ? [
              "### Named as the Brain itself",
              "",
              "| Name | Kind | Signs |",
              "|---|---|---|",
              ...c.ownBalls.map(row),
              "",
            ]
          : []),
        "## Merge list",
        "",
        `${groups.length} groups, ${pairs} merges. Same name with case, İ/ı, accents, punctuation and spaces folded; a person only with a person; never A.Ş. with Ltd.; never a pair a person refused. The first line of each group stays; the others go into it. Each merge can be undone exactly by its match row (undoMerge); the HQ has no button for it yet.`,
        "",
        ...groups.flatMap((g, i) => [
          `### ${i + 1}. ${g.keep.name}`,
          "",
          "| | Name | Kind | Signs |",
          "|---|---|---|---|",
          `| stays | ${g.keep.name.replace(/\|/g, "/")} | ${g.keep.kind} | ${g.keep.signs} |`,
          ...g.into.map(
            (t) => `| goes in | ${t.name.replace(/\|/g, "/")} | ${t.kind} | ${t.signs} |`,
          ),
          "",
        ]),
      ];
      writeFileSync(report, `${page.join("\n")}\n`);
      say(`The count and the list are written to ${report}.`);
    }
    if (list !== undefined) {
      const shape = (t: CountThing) => ({ id: t.id, name: t.name, kind: t.kind, signs: t.signs });
      writeFileSync(
        list,
        `${JSON.stringify(
          {
            brain: which,
            groups: groups.map((g) => ({ keep: shape(g.keep), into: g.into.map(shape) })),
          },
          null,
          2,
        )}\n`,
      );
      say(`Written to ${list}. Nothing was merged. A person's yes: --apply ${list} --by <e-mail>.`);
    } else {
      say("Nothing was merged. To write the list for a person's yes: --list <file>.");
    }
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineThings(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
