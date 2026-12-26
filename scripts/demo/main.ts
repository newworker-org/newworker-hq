// pnpm demo                     HQ on this machine with a made-up model and web: order a run and watch it. Ctrl-C ends it
// pnpm demo --run-seconds 10    a run to the finished file takes about so long (120 when left out)
// pnpm demo --port 8800         another port (8787, or a free one when that is taken)
// pnpm demo --no-build          don't build the HQ page, also when it is missing or older than its source
//
// No key, no internet, no money. It reads no .env: a key or a real database written there can't reach it. It makes a
// database of its own on the local server and drops it at the end. The server itself is stopped only when this started it.
// The customer's hub stands in it too, with two invented customers. One of them, an agency, has its workspace beside it
// (/c/alan): a team, sixteen invented brands and six weeks of work (workspace.ts). No mail leaves: a sign-in code is
// printed here.
// The pages, the runner, the money counter and the checks are HQ's own. Only the model, the search and the web are played
// (world.ts).

import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { serve } from "@hono/node-server";
import type pg from "pg";
import { buildApp } from "../../services/access/src/app.js";
import { readCaseRunConfig } from "../../services/access/src/case-run/config.js";
import { caseRunner } from "../../services/access/src/cli/case-runner.js";
import { readTeam } from "../../services/access/src/customer/folder.js";
import type { CustomerFile } from "../../services/access/src/customer/forms.js";
import { customers } from "../../services/access/src/data/customer/index.js";
import { readMonthZone } from "../../services/access/src/model/month-zone.js";
import { nodeClock, nodePlatform, nodePool } from "../../services/access/src/platform/node.js";
import { readHouseRules } from "../../services/access/src/rules/house-file.js";
import { readSettings } from "../../services/access/src/settings.js";
import { readStuckMinutes, readTeams } from "../../services/access/src/teams-file.js";
import { readResearchConfig } from "../../services/access/src/work/research-config.js";
import { readThingsConfig } from "../../services/access/src/work/things-config.js";
import { FIXTURES, TEAM_FOLDER, yaml } from "../../services/access/test/customer/sample.js";
import { REPO_ROOT } from "../lib/config.js";
import { dropWhenFree, LOCAL_DATABASE_URL, withClient, withDatabaseName } from "../lib/db.js";
import { loadHubSamples } from "../lib/hub-samples.js";
import { seedHubTemplates } from "../lib/hub-templates.js";
import { ensureLogins, loginUrls } from "../lib/logins.js";
import { migrate } from "../lib/migrate.js";
import { seed } from "../lib/seed.js";
import { guestsOf, nameOf, withDoor } from "./door.js";
import { whyNot } from "./guard.js";
import { NEW_COMPANY } from "./new-company.js";
import { fillWorkspace, WORK_PEOPLE } from "./workspace.js";
import { BRANDS, demoWorld, MODELS, PRICED_AS, SETUP, sites } from "./world.js";

/** What every page of the demo says on top. */
const NOTE = `<p style="position:sticky;top:0;z-index:1;margin:0;padding:8px 16px;background:var(--nw-yellow,#ffd400);color:var(--nw-night,#111);font:600 14px/1.4 var(--nw-sans,sans-serif)">Deneme: model, arama ve web uydurma. Buradaki hiçbir bilgi gerçek değil, para harcanmaz.</p>`;
/** One person of each invented customer of the hub (packages/contracts/samples/hub/data). */
const HUB_PEOPLE = ["derya@ornek-ajans.example", "orhan@ornek-uretim.example"];
/** One who has the dashboard beside the hub: this company's Brain, empty, with this person in it. */
const BOTH_SIDES = {
  person: "kerem@ornek-ajans.example",
  brain: { slug: "ornek-ajans", name: "Örnek Ajans" },
};
/** The run of this brand is ordered at the start, with so little money that it stops on its way. */
const STOPS_FOR_MONEY = { brand: "Örnek Matbaa", limitUsd: "0.3" };

const { values: flags } = parseArgs({
  options: {
    "run-seconds": { type: "string", default: "120" },
    port: { type: "string" },
    "no-build": { type: "boolean", default: false },
    // The first page names the demo's people, and a press signs in as one of them.
    door: { type: "boolean", default: false },
  },
});
const seconds = Number(flags["run-seconds"]);
if (!Number.isFinite(seconds) || seconds < 0) fail("--run-seconds is a number, 0 or more.");

const url = process.env.DATABASE_URL?.trim() || LOCAL_DATABASE_URL;
const refused = whyNot(url, process.env);
if (refused) fail(refused);

function fail(why: string): never {
  console.error(`demo: ${why}`);
  process.exit(1);
}
const say = (line: string) => console.log(line);

const stop = new AbortController();
// Heard again and again: pnpm and the terminal may both pass one Ctrl-C on, and the second must not cut the tidying up.
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop.abort());
// A closed terminal. The runner listens for the two above only, so this is passed on as one of them.
process.on("SIGHUP", () => process.kill(process.pid, "SIGTERM"));

/** Its own process group, so that a Ctrl-C here doesn't reach a database server it started. */
function command(name: string, args: string[]): Promise<boolean> {
  return new Promise((done) => {
    const child = spawn(name, args, { cwd: REPO_ROOT, stdio: "inherit", detached: true });
    child.once("error", () => done(false));
    child.once("close", (status) => done(status === 0));
  });
}

const admin = withDatabaseName(url, "postgres");
const answers = () => withClient(admin, async () => true).catch(() => false);

/** Starts the database server when none answers. Returns how to stop it again, or null when it was up. */
async function databaseServer(): Promise<(() => Promise<unknown>) | null> {
  if (await answers()) return null;
  if (url !== LOCAL_DATABASE_URL) fail("No database server answers at DATABASE_URL.");
  if (await command("bash", ["scripts/db-local.sh", "start"]))
    return () => command("bash", ["scripts/db-local.sh", "stop"]);
  const compose = ["compose", "-f", "infra/docker-compose.yml"];
  say("demo: no PostgreSQL of its own here, trying Docker.");
  if (await command("docker", [...compose, "up", "-d", "--wait"]))
    return () => command("docker", [...compose, "stop"]);
  return fail("The database didn't start. It takes PostgreSQL 16 with pgvector, or Docker.");
}

/** Each demo's own database, with whether that demo still runs. */
async function demoDatabases(client: pg.Client) {
  const { rows } = await client.query<{ datname: string }>(
    "select datname from pg_database where datname like 'hq\\_demo\\_%'",
  );
  return rows.flatMap(({ datname }) => {
    const pid = Number(/^hq_demo_(\d+)$/.exec(datname)?.[1]);
    return pid ? [{ datname, runs: isRunning(pid) }] : [];
  });
}

/** Drops what demos left that ended without a word (kill -9, a power cut). */
async function sweep() {
  await withClient(admin, async (client) => {
    for (const { datname, runs } of await demoDatabases(client))
      if (!runs) await dropWhenFree((text, values) => client.query(text, values), datname, 2000);
  });
}
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (cause) {
    return (cause as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The made-up models cost what a real one of the same kind costs. */
async function fillPrices(owner: string) {
  await withClient(owner, async (client) => {
    for (const [part, model] of Object.entries(MODELS))
      await client.query(
        `insert into model_price (model, valid_from, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
         select $1, valid_from, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h
           from model_price where model = $2 on conflict do nothing`,
        [model, PRICED_AS[part as keyof typeof MODELS]],
      );
  });
}

/** The invented customer, its team and its brands. */
async function fill(owner: string, access: string) {
  const customer = yaml(join(FIXTURES, "customer.yaml")) as CustomerFile;
  await withClient(owner, async (client) => {
    // Our side of the customer are people of HQ. The first one is who the browser is signed in as.
    for (const p of customer.ours)
      await client.query(
        "insert into person (id, email, name, role) values ($1, $2, $3, 'engineer') on conflict do nothing",
        [p.id, p.email, p.name],
      );
  });

  const pool = nodePool(access, say);
  try {
    const db = customers(pool, nodeClock);
    const who = `ours:${customer.ours[0]?.id}`;
    await db.load({ ...customer, people: customer.people ?? [] }, who);
    const productId = customer.products[0]?.id ?? "";
    const team = readTeam(TEAM_FOLDER);
    if (!team.ok) throw new Error("the invented team's folder has a fault: pnpm team:check");
    await db.loadTeam({ productId, ...team.value, who });
    await db.loadSites({ file: sites(), who });
    for (const brand of BRANDS) {
      const { id: caseId } = await db.openCase({
        ...{ productId, mode: "list", name: brand.name, who },
        address: `https://${brand.host}`,
      });
      if (brand.name === STOPS_FOR_MONEY.brand)
        await db.orderRun({
          ...{ caseId, goal: "file", depth: "standard", limitUsd: STOPS_FOR_MONEY.limitUsd, who },
          ...{ models: MODELS, searchPriced: readCaseRunConfig().search.validFrom },
        });
    }
  } finally {
    await pool.end();
  }
  return customer.ours[0]?.email ?? "";
}

/** The hub's invented customers, and the Brain that opens the dashboard for one of their people. */
async function fillHub(owner: string) {
  await loadHubSamples(owner);
  const { person, brain } = BOTH_SIDES;
  await withClient(owner, async (client) => {
    await client.query("begin");
    await client.query("set local hq.all_brains = 'on'");
    const { rowCount } = await client.query(
      `with b as (insert into brain (kind, slug, name, state, phase)
                  values ('company', $1, $2, 'customer', 'P3') returning id)
       insert into member (brain_id, person_id, role) select b.id, p.id, 'member' from b, person p where p.email = $3`,
      [brain.slug, brain.name, person],
    );
    if (rowCount !== 1) throw new Error(`the hub's samples have no ${person}`);
    await client.query("commit");
  });
}

/** The workspace of the agency among them. */
async function fillAgency(owner: string, access: string) {
  const pool = nodePool(access, say);
  const searchPriced = readCaseRunConfig().search.validFrom;
  try {
    await withClient(owner, (client) =>
      fillWorkspace({ client, pool, models: MODELS, searchPriced }),
    );
  } finally {
    await pool.end();
  }
}

/** The access service's own app, on this machine only, with the note on every page. */
async function web(
  access: string,
  hub: string | undefined,
  email: string,
  files: string,
): Promise<[Server, () => Promise<void>]> {
  const platform = nodePlatform({
    settings: readSettings({ HQ_ENV: "development", DEV_SIGN_IN_EMAIL: email }),
    databaseUrl: access,
    ...(hub ? { hubDatabaseUrl: hub } : {}),
    pageFolder: join(REPO_ROOT, "apps", "hq", "dist"),
    storageFolder: files,
    teams: readTeams(),
    monthZone: readMonthZone(),
    stuckMinutes: readStuckMinutes(),
    log: () => {},
  });
  // Instead of the real sender, which this program never makes: whoever signs in reads the code in the terminal.
  const codes = new Map<string, string>();
  platform.mail = {
    send: async (to, _subject, text) => {
      const code = /\b\d{6}\b/.exec(text)?.[0];
      if (code) codes.set(to, code);
      say(`Mail to ${to}: ${text.split("\n", 1)[0]}`);
    },
  };
  platform.research = readResearchConfig();
  platform.things = readThingsConfig();
  platform.houseRules = readHouseRules();
  const { search, limitUsdMost } = readCaseRunConfig();
  platform.caseRuns = {
    ...{ setups: { [SETUP]: MODELS }, searchPriced: search.validFrom, limitUsdMost },
    missing: null,
  };
  const app = buildApp(platform);
  const guests = guestsOf([
    {
      ...{ email: NEW_COMPANY.person.email, name: NEW_COMPANY.person.name, to: "/c/alan/kurulum" },
      says: "İlk gün. Kurulum açık.",
    },
    ...HUB_PEOPLE.slice(1).map((email) => ({
      ...{ email, name: nameOf(email), to: "/c" },
      says: "Yalnız İş birliğimiz açık. Örnek Üretim.",
    })),
  ]);
  const noted = async (request: Request, env: unknown) => {
    const served = async (one: Request) => app.fetch(one, env as never);
    const answer = flags.door ? withDoor(served, guests, (to) => codes.get(to) ?? null) : served;
    const response = await answer(request);
    if (!response.headers.get("content-type")?.startsWith("text/html")) return response;
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    const html = (await response.text()).replace(/<body[^>]*>/, (body) => body + NOTE);
    return new Response(html, { status: response.status, headers });
  };
  const listen = (port: number) =>
    new Promise<Server>((done, failed) => {
      // serve() is typed for HTTP/2 as well. Without its options it makes a plain HTTP server.
      const server = serve({ fetch: noted, port, hostname: "127.0.0.1" }) as Server;
      server.once("listening", () => done(server));
      server.once("error", failed);
    });
  const wanted = Number(flags.port ?? 8787);
  const server = await listen(wanted).catch((cause: NodeJS.ErrnoException) => {
    if (cause.code !== "EADDRINUSE" || flags.port !== undefined) throw cause;
    return listen(0);
  });
  return [server, async () => void (await Promise.all([platform.db.end(), platform.hubDb?.end()]))];
}

/** The pages were never built, or something they are made of was written after them. */
function pagesAreOld(): boolean {
  const app = join(REPO_ROOT, "apps", "hq");
  const built = statSync(join(app, "dist", "index.html"), { throwIfNoEntry: false })?.mtimeMs;
  if (built === undefined) return true;
  const inside = [join(app, "src"), join(REPO_ROOT, "packages", "contracts", "src")].flatMap(
    (dir) => readdirSync(dir, { recursive: true, encoding: "utf8" }).map((name) => join(dir, name)),
  );
  const pages = ["index.html", "door.html", "share.html", "vite.config.ts"].map((name) =>
    join(app, name),
  );
  return [...inside, ...pages].some((path) => statSync(path).mtimeMs > built);
}

async function demo() {
  if (!flags["no-build"] && pagesAreOld()) {
    say("demo: building the HQ page.");
    if (!(await command("pnpm", ["--filter", "@hq/app", "build"])))
      fail("The HQ page didn't build.");
  }
  const stopServer = await databaseServer();
  const name = `hq_demo_${process.pid}`;
  const owner = withDatabaseName(url, name);
  const files = mkdtempSync(join(tmpdir(), "hq-demo-"));
  let close = async () => {};
  try {
    await sweep();
    await withClient(admin, async (client) => {
      await client.query(`drop database if exists ${name} with (force)`);
      await client.query(`create database ${name}`);
    });
    await migrate(owner);
    await seed(owner);
    await seedHubTemplates(owner);
    await ensureLogins(owner, {});
    const { ACCESS_DATABASE_URL: access, HUB_DATABASE_URL: hub } = loginUrls(owner, {});
    await fillPrices(owner);
    await fillHub(owner);
    // Before the first order below: the story takes its runs from the same queue, and must find only its own there.
    await fillAgency(owner, access);
    const email = await fill(owner, access);
    const [server, endPool] = await web(access, hub, email, files);
    const { port } = server.address() as { port: number };
    close = async () => {
      server.close();
      server.closeAllConnections();
      await endPool();
    };

    say(`\nHQ with a made-up model: http://127.0.0.1:${port}/cases`);
    say(
      `Order a run for ${BRANDS[0]?.name} (ends as a call) or ${BRANDS[1]?.name} (a rule stops it).`,
    );
    say(
      `${STOPS_FOR_MONEY.brand}'s run stops for money by itself: open it, give a higher limit, such as 5.`,
    );
    say(`The customer's workspace: http://127.0.0.1:${port}/c/alan, as`);
    for (const p of WORK_PEOPLE) say(`  ${p.email} (${p.says})`);
    say(
      `A customer on its first day: http://127.0.0.1:${port}/c/alan/kurulum, as ${NEW_COMPANY.person.email}`,
    );
    say(`The customer's hub: http://127.0.0.1:${port}/c, as ${HUB_PEOPLE.join(" or ")}.`);
    say(`Our side of it: http://127.0.0.1:${port}/musteriler`);
    say(`With the dashboard beside it: ${BOTH_SIDES.person}.`);
    if (flags.door) say(`Or press a name: http://127.0.0.1:${port}/demo`);
    say("The code of a sign-in is printed here. No mail leaves.");
    say("Ctrl-C ends it.\n");

    const world = demoWorld(seconds, stop.signal);
    if (!stop.signal.aborted)
      await caseRunner(
        // Made-up keys: the runner takes no run without them, and nothing here sends them anywhere.
        {
          ACCESS_DATABASE_URL: access,
          ANTHROPIC_API_KEY: "demo-no-key",
          PARALLEL_API_KEY: "demo-no-key",
        },
        [],
        // A line for each run that ends or waits, and for a fault. Not one for each call of the model.
        (line) => {
          if (!/^(model|priced) call /.test(line)) say(line);
        },
        { provider: () => world.provider, reader: world.reader, fetch: world.fetch },
      );
  } finally {
    await close();
    await withClient(admin, async (client) => {
      await dropWhenFree((text, values) => client.query(text, values), name, 5000);
    });
    rmSync(files, { recursive: true, force: true });
    if (stopServer) await stopUnlessUsed(stopServer);
  }
}

/** Stops the server this started, unless somebody else came to it meanwhile: a second demo, or anything connected. */
async function stopUnlessUsed(stopServer: () => Promise<unknown>) {
  const used = await withClient(admin, async (client) => {
    // A second demo may sit without a connection between two looks for work. Its database shows it.
    if ((await demoDatabases(client)).some((demo) => demo.runs)) return true;
    const { rows } = await client.query<{ n: number }>(
      "select count(*)::int as n from pg_stat_activity where backend_type = 'client backend' and pid <> pg_backend_pid()",
    );
    return (rows[0]?.n ?? 0) > 0;
  });
  if (used)
    say(
      "demo: somebody else is using the database server, so it stays up (scripts/db-local.sh stop).",
    );
  else await stopServer();
}

demo().then(
  () => process.exit(0),
  (cause: unknown) => fail(cause instanceof Error ? cause.message : String(cause)),
);
