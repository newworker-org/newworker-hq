// pnpm meaning:shares export <brain-slug> --dir <meanings folder> [--shares <n>]
// pnpm meaning:shares work   <share number> --dir <meanings folder> [--max-minutes <n>] [--url <meaning server>]
// pnpm meaning:shares import <brain-slug> --dir <meanings folder> [--share <share-NNN>]...
//
// See load/shares.ts. "work" needs no database and no key: only the meaning server (pnpm meaning:serve) and the
// share file. "export" and "import" sign in as the access service's own login (ACCESS_DATABASE_URL). No model
// money is spent by any of the three.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { createData } from "../data/index.js";
import { LINE_BUILD, lineText, passageLine } from "../load/line.js";
import { lineRefusal, textBuildRefusal } from "../load/line-guard.js";
import {
  existingShares,
  importVectors,
  type ShareLine,
  shareName,
  textHash,
  workShare,
  writeShares,
} from "../load/shares.js";
import { httpMeaning } from "../model/meaning.js";
import { nodePool } from "../platform/node.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const USAGE = [
  "Use:",
  "  pnpm meaning:shares export <brain-slug> --dir <folder> [--shares <n>]",
  "  pnpm meaning:shares work <share number> --dir <folder> [--max-minutes <n>] [--url <meaning server>]",
  "  pnpm meaning:shares import <brain-slug> --dir <folder> [--share <share-NNN>]...",
  "  Task S3: add --line to export and to import (a line of context in front of each passage, a whole swap:",
  "  export then takes every passage, or --records <tags.tsv> --kinds original,look-alike). Use a folder of its own,",
  "  and --test-copy <database name> (a test copy only: search does not read the mark of which build made a meaning yet).",
];
const PAGE = 1000;

/** The meaning model's name, from config/models.yaml (the one place a model is named). */
export function meaningModel(): string {
  const file = load(readFileSync(join(REPO_ROOT, "config", "models.yaml"), "utf8"), {
    schema: CORE_SCHEMA,
  }) as { routes?: Record<string, string> };
  const name = file.routes?.meaning;
  if (!name) throw new Error("config/models.yaml has no meaning route");
  return name;
}

/** The build of the meaning model: the first line of infra/meaning/BUILD.txt. */
export function meaningBuild(): string {
  return (
    readFileSync(join(REPO_ROOT, "infra", "meaning", "BUILD.txt"), "utf8")
      .split("\n")[0]
      ?.trim() ?? ""
  );
}

/** The record ids of a tag list (a .tsv: record id, kind, ...) for the kinds named; null when no list is given. */
function recordsOf(
  tsv: string | null,
  kinds: string | null,
  say: (line: string) => void,
): string[] | null | "stop" {
  if (!tsv) return null;
  const want = (kinds ?? "").split(",").filter((k) => k !== "");
  if (want.length === 0) {
    say("--records needs --kinds (for example original,look-alike). Nothing was done.");
    return "stop";
  }
  const ids = readFileSync(tsv, "utf8")
    .split("\n")
    .slice(1)
    .map((l) => l.split("\t"))
    .filter((c) => c[0] && want.includes(c[1] ?? ""))
    .map((c) => c[0] as string);
  say(`records: ${ids.length} of kinds ${want.join(", ")}`);
  return ids;
}

export async function meaningShares(
  env: NodeJS.ProcessEnv,
  argv: string[],
  say: (line: string) => void,
): Promise<number> {
  const flag = (name: string) => {
    const i = argv.indexOf(name);
    return i < 0 ? null : (argv[i + 1] ?? "");
  };
  const [command, what] = argv;
  const dir = flag("--dir");
  if (!command || !what || !dir || !["export", "work", "import"].includes(command)) {
    for (const l of USAGE) say(l);
    return 2;
  }
  if (command === "work") {
    const k = Number(what);
    const file = join(dir, "shares", `${shareName(k)}.jsonl`);
    if (!Number.isInteger(k) || !existsSync(file)) {
      say(`There is no share ${what} in ${join(dir, "shares")}.`);
      return 1;
    }
    const url = flag("--url") ?? env.HQ_MEANING_URL?.trim() ?? "http://127.0.0.1:8790";
    const minutes = Number(flag("--max-minutes") ?? "100");
    if (!(minutes > 0)) {
      say("--max-minutes must be a number above 0.");
      return 2;
    }
    let serverBuild = "";
    try {
      const health = (await (await fetch(`${url.replace(/\/+$/, "")}/health`)).json()) as {
        build?: string;
      };
      serverBuild = health.build ?? "";
    } catch {
      say(`The meaning server at ${url} does not answer. Start it with: pnpm meaning:serve`);
      return 1;
    }
    try {
      const done = await workShare({
        shareFile: file,
        outDir: join(dir, "vectors"),
        embed: httpMeaning(url),
        serverBuild,
        maxMs: minutes * 60_000,
        say,
      });
      say(
        done.finished
          ? `${done.share}: DONE. ${done.pieces} pieces, ${done.written} written in this launch, ${done.seconds} s.`
          : `${done.share}: not finished (${done.piecesDone} of ${done.pieces} pieces). Run the same command again.`,
      );
      return done.finished ? 0 : 3;
    } catch (cause) {
      say(cause instanceof Error ? cause.message : String(cause));
      return 1;
    }
  }

  const accessUrl = env.ACCESS_DATABASE_URL?.trim();
  if (!accessUrl) {
    say("ACCESS_DATABASE_URL is not set (see .env.example). Nothing was done.");
    return 2;
  }
  const pool = nodePool(accessUrl, say);
  try {
    if (argv.includes("--line")) {
      const no = await lineRefusal(flag("--test-copy"), pool);
      if (no) {
        say(no);
        return 2;
      }
    }
    const data = createData(pool);
    await data.checkLogin();
    const brain = await data.brainBySlug(what);
    if (!brain) {
      say(`There is no Brain "${what}".`);
      return 2;
    }
    const model = meaningModel();
    const build = meaningBuild();
    if (command === "export") {
      const shares = Number(flag("--shares") ?? "6");
      const rows: ShareLine[] = [];
      let empty = 0;
      let after: string | null = null;
      if (argv.includes("--line")) {
        const recordIds = recordsOf(flag("--records"), flag("--kinds"), say);
        if (recordIds === "stop") return 2;
        for (;;) {
          const page = await data.passagesForLine(brain.id, { after, limit: PAGE, recordIds });
          if (page.length === 0) break;
          after = page[page.length - 1]?.id ?? null;
          for (const p of page) {
            const text = lineText(
              passageLine(
                {
                  title: p.title,
                  context: p.context,
                  firstBody: p.firstBody,
                  docDate: p.docDate,
                  dateBasis: p.dateBasis,
                },
                { leaveOutCompany: argv.includes("--no-company") },
              ),
              p.body,
            );
            if (p.body.trim() === "") empty++;
            else rows.push({ id: p.id, hash: textHash(text), text });
          }
        }
        const out = writeShares(dir, rows, shares, {
          model,
          build,
          textBuild: argv.includes("--no-company") ? `${LINE_BUILD}-nocompany` : LINE_BUILD,
        });
        for (const w of out.written) say(`${w.share}: ${w.count} passages`);
        say(
          `${rows.length} passages with the line (${LINE_BUILD}): ${out.written.reduce((n, w) => n + w.count, 0)} put in new shares, ` +
            `${out.leftOut} already in a share, ${empty} empty and left out.`,
        );
        return 0;
      }
      for (;;) {
        const page = await data.rowsWithoutMeaning(brain.id, "passages", {
          after,
          limit: PAGE,
          again: false,
        });
        if (page.length === 0) break;
        after = page[page.length - 1]?.id ?? null;
        for (const r of page) {
          if (r.text.trim() === "") empty++;
          else rows.push({ id: r.id, hash: textHash(r.text), text: r.text });
        }
      }
      const known = existingShares(dir).ids.size;
      const out = writeShares(dir, rows, shares, { model, build });
      for (const w of out.written) say(`${w.share}: ${w.count} passages`);
      say(
        `${rows.length} passages without a meaning: ${out.written.reduce((n, w) => n + w.count, 0)} put in new shares, ` +
          `${out.leftOut} already in a share (${known} in shares before), ${empty} empty and left out.`,
      );
      return 0;
    }
    const onlyShares = argv.flatMap((a, i) =>
      a === "--share" && argv[i + 1] ? [argv[i + 1] as string] : [],
    );
    const wrongBuild = textBuildRefusal(
      dir,
      argv.includes("--line")
        ? argv.includes("--no-company")
          ? `${LINE_BUILD}-nocompany`
          : LINE_BUILD
        : undefined,
      onlyShares,
    );
    if (wrongBuild) {
      say(wrongBuild);
      return 2;
    }
    const only = argv.flatMap((a, i) =>
      a === "--share" && argv[i + 1] ? [argv[i + 1] as string] : [],
    );
    const result = await importVectors({
      dir,
      model,
      build,
      texts: argv.includes("--line")
        ? async (ids) =>
            (
              await data.passagesForLine(brain.id, {
                after: null,
                limit: ids.length,
                recordIds: null,
                ids,
              })
            ).map((p) => ({
              id: p.id,
              text: lineText(
                passageLine(
                  {
                    title: p.title,
                    context: p.context,
                    firstBody: p.firstBody,
                    docDate: p.docDate,
                    dateBasis: p.dateBasis,
                  },
                  { leaveOutCompany: argv.includes("--no-company") },
                ),
                p.body,
              ),
            }))
        : (ids) => data.passageTexts(brain.id, ids),
      write: (rows) =>
        data.writeMeanings(
          brain.id,
          "passages",
          rows,
          argv.includes("--line")
            ? argv.includes("--no-company")
              ? `${LINE_BUILD}-nocompany`
              : LINE_BUILD
            : null,
        ),
      say,
      ...(only.length > 0 ? { shares: only } : {}),
    });
    const r = result.refused;
    say(
      `${result.written} meanings written from ${result.pieces} pieces. Refused: ${r.model} (other model or build), ` +
        `${r.hash} (text changed), ${r.gone} (passage gone), ${r.size} (bad vector).`,
    );
    return r.model + r.hash + r.gone + r.size === 0 ? 0 : 1;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  meaningShares(process.env, process.argv.slice(2), (l) => console.log(l)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
