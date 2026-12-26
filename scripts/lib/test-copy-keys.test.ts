// The look at the five keys of the test copy (scripts/lib/test-copy-keys.ts), against providers that answer as the real
// ones do. Its log is public, so every case also checks that no value and no word of an answer is printed.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./config.js";
import { checkKeys, checkPlace, type DatabaseFacts, KEYS, START } from "./test-copy-keys.js";

const ACCOUNT = "0123456789abcdef0123456789abcdef";
const GOOD = {
  TEST_CLOUDFLARE_API_TOKEN: "cfat_ornek-token",
  TEST_DATABASE_URL:
    "postgresql://ornek_owner:ornek-parola@ep-ornek-1.eu-central-1.aws.neon.tech/ornekdb",
  TEST_ANTHROPIC_API_KEY: "sk-ant-api03-ornek",
  TEST_PARALLEL_API_KEY: "ornek-parallel-key",
  TEST_PERSON_EMAIL: "kisi@ornek.example",
};
const EMPTY: DatabaseFacts = { version: 180_004, tables: 0, mark: null, refused: [] };
const MODELS = ["claude-one", "claude-two"];

type Reply = [status: number, body: unknown];
const cf = (result: unknown): Reply => [200, { success: true, errors: [], result }];
const no = (status: number, code: number): Reply => [
  status,
  { success: false, errors: [{ code, message: `gizli ${ACCOUNT}` }], result: null },
];
const A = `/client/v4/accounts/${ACCOUNT}`;
/** Everything set up right: the four rights answer, and nothing stands in the account. */
const REPLIES: Record<string, Reply> = {
  "GET /client/v4/accounts": cf([{ id: ACCOUNT, name: "Örnek Hesap" }]),
  [`GET ${A}/workers/scripts`]: cf([]),
  [`DELETE ${A}/workers/scripts/hq-test-key-look`]: no(404, 10007),
  [`GET ${A}/containers/me`]: cf({ limits: {} }),
  [`DELETE ${A}/containers/applications/00000000-0000-4000-8000-000000000000`]: [
    404,
    { error: "x" },
  ],
  "GET /client/v4/zones": cf([{ id: "zone" }]),
  "GET /client/v4/zones/zone/dns_records": cf([]),
  "GET /client/v4/zones/zone/email/sending/subdomains": cf([]),
  [`GET ${A}/access/organizations`]: cf({ auth_domain: "ornek.cloudflareaccess.com" }),
  [`DELETE ${A}/access/apps/00000000-0000-4000-8000-000000000000`]: no(404, 11021),
  "GET /v1/models": [200, { data: MODELS.map((id) => ({ id })) }],
  "GET /v1/tasks/runs/trun_00000000000000000000000000000000": [404, { error: { message: "x" } }],
};

async function look(
  change: {
    env?: Partial<Record<keyof typeof GOOD, string | undefined>>;
    replies?: Record<string, Reply>;
    database?: DatabaseFacts | Error;
    ourSide?: "closed" | "open";
    container?: boolean;
  } = {},
) {
  const asked: string[] = [];
  const { ok, lines } = await checkKeys(
    { ...GOOD, ...change.env },
    {
      models: MODELS,
      place: {
        zone: "app.example",
        container: change.container ?? true,
        ourSide: change.ourSide ?? "open",
      },
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const what = `${init?.method ?? "GET"} ${url.pathname}`;
        asked.push(what);
        const reply = { ...REPLIES, ...change.replies }[what];
        if (!reply) throw new TypeError(`fetch failed ${url}`);
        return new Response(JSON.stringify(reply[1]), { status: reply[0] });
      },
      database: async () => {
        const facts = change.database ?? EMPTY;
        if (facts instanceof Error) throw facts;
        return facts;
      },
    },
  );
  const text = lines.join("\n");
  for (const secret of [...Object.values({ ...GOOD, ...change.env }), ACCOUNT, "neon.tech"])
    if (secret) expect(text).not.toContain(secret);
  expect(text).not.toMatch(/gizli|Örnek|ornek|fetch failed/);
  return { ok, text, asked };
}
/** The lines about one key. */
const about = (text: string, key: string) =>
  text
    .split("\n")
    .filter((l) => l.includes(key))
    .join("\n");

describe("the five keys", () => {
  it("all right: five times ok, and it says that it did not create anything", async () => {
    const { ok, text } = await look();
    expect(ok, text).toBe(true);
    for (const key of KEYS) expect(about(text, key)).toMatch(/^ok /);
    expect(text).toMatch(/Nothing is created/);
    expect(text).toMatch(/Nothing is wrong/);
  });

  it("names every one that is missing, and still tries the others", async () => {
    const { ok, text } = await look({
      env: { TEST_DATABASE_URL: "", TEST_PERSON_EMAIL: undefined },
    });
    expect(ok).toBe(false);
    expect(about(text, "TEST_DATABASE_URL")).toMatch(/not there/);
    expect(about(text, "TEST_PERSON_EMAIL")).toMatch(/not there/);
    expect(about(text, "TEST_ANTHROPIC_API_KEY")).toMatch(/^ok /);
  });

  it("the two of the research may come later: the app goes online without them", async () => {
    const { ok, text, asked } = await look({
      env: { TEST_ANTHROPIC_API_KEY: "", TEST_PARALLEL_API_KEY: undefined },
    });
    expect(ok).toBe(true);
    expect(about(text, "TEST_ANTHROPIC_API_KEY")).toMatch(/^later .*no new run starts/);
    expect(about(text, "TEST_PARALLEL_API_KEY")).toMatch(/^later /);
    expect(asked.join()).not.toContain("/v1/");
  });

  it("a space or a line break that came along with the paste is named, and nobody is asked", async () => {
    const { ok, text, asked } = await look({
      env: { TEST_PARALLEL_API_KEY: "ornek-parallel-key\n" },
    });
    expect(ok).toBe(false);
    expect(about(text, "TEST_PARALLEL_API_KEY")).toMatch(/space or a line break/);
    expect(asked.join()).not.toContain("/v1/tasks");
  });

  it("an e-mail that is none", async () => {
    const { text } = await look({ env: { TEST_PERSON_EMAIL: "kisi" } });
    expect(about(text, "TEST_PERSON_EMAIL")).toMatch(/not an e-mail address/);
  });

  it("a provider that does not answer is not called a wrong key", async () => {
    const { ok, text } = await look({ replies: { "GET /v1/models": undefined as never } });
    expect(ok).toBe(false);
    expect(about(text, "TEST_ANTHROPIC_API_KEY")).toMatch(/did not answer/);
  });
});

describe("the Cloudflare token", () => {
  const token = async (replies: Record<string, Reply>) => {
    const { ok, text, asked } = await look({ replies });
    return { ok, asked, said: about(text, "TEST_CLOUDFLARE_API_TOKEN") };
  };

  it("the small version needs no containers: a free account is right, and is not asked about them", async () => {
    const closed = { [`GET ${A}/containers/me`]: no(403, 1000) };
    const { ok, asked } = await look({ replies: closed, container: false });
    expect(ok).toBe(true);
    expect(asked.join()).not.toContain("/containers");
    expect((await look({ replies: closed })).ok).toBe(false);
  });

  it("a wrong one", async () => {
    const { ok, said } = await token({ "GET /client/v4/accounts": no(403, 9109) });
    expect(ok).toBe(false);
    expect(said).toMatch(/Cloudflare does not accept it/);
  });

  it("names each right that is missing, all of them at once", async () => {
    const { ok, said } = await token({
      [`DELETE ${A}/workers/scripts/hq-test-key-look`]: no(403, 10000),
      [`DELETE ${A}/containers/applications/00000000-0000-4000-8000-000000000000`]: no(403, 10000),
      [`DELETE ${A}/access/apps/00000000-0000-4000-8000-000000000000`]: no(403, 10000),
      [`GET ${A}/access/organizations`]: no(403, 10000),
    });
    expect(ok).toBe(false);
    expect(said).toContain('the right "Workers Scripts, Edit" is missing');
    expect(said).toContain('the right "Containers, Edit" is missing');
    expect(said).toContain('the right "Access: Apps and Policies, Edit" is missing');
    expect(said).toContain(
      'the right "Access: Organizations, Identity Providers, and Groups, Read" is missing',
    );
  });

  it("while our own side is closed no right for a sign-in is asked for", async () => {
    const { ok, text, asked } = await look({ ourSide: "closed" });
    expect(ok, text).toBe(true);
    expect(asked.join()).not.toContain("/access/");
  });

  it("a domain it does not see, and a right on it that is missing", async () => {
    const none = await token({ "GET /client/v4/zones": cf([]) });
    expect(none.said).toMatch(/does not see the domain/);
    const less = await token({
      "GET /client/v4/zones/zone/dns_records": no(403, 10000),
      "GET /client/v4/zones/zone/email/sending/subdomains": no(403, 10000),
    });
    expect(less.said).toContain('the right "DNS, Read" is missing');
    expect(less.said).toContain('the right "Email Sending, Edit" is missing');
    expect([none.ok, less.ok]).toEqual([false, false]);
  });

  it("the live account is refused before anything else is asked", async () => {
    for (const name of ["hq-access", "hq-work"]) {
      const { ok, said, asked } = await token({ [`GET ${A}/workers/scripts`]: cf([{ id: name }]) });
      expect(ok).toBe(false);
      expect(said).toMatch(/account of the live HQ/);
      expect(asked.filter((a) => a.startsWith("DELETE"))).toEqual([]);
    }
  });

  it("nothing is deleted while it is not known what stands in the account", async () => {
    const { ok, asked } = await token({ [`GET ${A}/workers/scripts`]: no(403, 10000) });
    expect(ok).toBe(false);
    expect(asked.filter((a) => a.startsWith("DELETE"))).toEqual([]);
  });

  it("a token that opens two accounts is refused, and one that names none too", async () => {
    const two = await token({ "GET /client/v4/accounts": cf([{ id: ACCOUNT }, { id: "other" }]) });
    expect(two.said).toMatch(/2 accounts/);
    const none = await token({ "GET /client/v4/accounts": cf([]) });
    expect(none.said).toMatch(/no account/);
    expect([two.ok, none.ok]).toEqual([false, false]);
  });

  it("Workers Paid and Zero Trust that are not switched on are said as that", async () => {
    const { said } = await token({
      [`GET ${A}/containers/me`]: [402, { error: "x" }],
      [`GET ${A}/access/organizations`]: no(404, 9999),
    });
    expect(said).toMatch(/Workers Paid/);
    expect(said).toMatch(/Zero Trust/);
  });

  it("an answer nobody expected gives its number, never its words", async () => {
    const { ok, said } = await token({
      [`DELETE ${A}/workers/scripts/hq-test-key-look`]: no(418, 4242),
    });
    expect(ok).toBe(false);
    expect(said).toMatch(/could not tell.*418.*4242/);
  });
});

describe("the database", () => {
  const db = async (database: DatabaseFacts | Error, url = GOOD.TEST_DATABASE_URL) => {
    const { ok, text } = await look({ database, env: { TEST_DATABASE_URL: url } });
    return { ok, said: about(text, "TEST_DATABASE_URL") };
  };

  it("one with tables is refused, unless they are the test copy's own", async () => {
    const live = await db({ ...EMPTY, tables: 120 });
    expect(live.ok).toBe(false);
    expect(live.said).toMatch(/not empty, and its tables are not the test copy's/);
    expect((await db({ ...EMPTY, tables: 120, mark: "hq-test" })).ok).toBe(true);
  });

  it("the pooled address, another address, and another place", async () => {
    const pooled = GOOD.TEST_DATABASE_URL.replace("ep-ornek-1.", "ep-ornek-1-pooler.");
    expect((await db(EMPTY, pooled)).said).toMatch(/Connection pooling/);
    expect((await db(EMPTY, `psql '${GOOD.TEST_DATABASE_URL}'`)).said).toMatch(/postgresql:\/\//);
    const far = GOOD.TEST_DATABASE_URL.replace("eu-central-1", "us-east-2");
    expect((await db(EMPTY, far)).said).toMatch(/not in Frankfurt/);
  });

  it("a wrong password, a wrong address and a missing right", async () => {
    const failed = (code: string) => Object.assign(new Error("ornek_owner at neon.tech"), { code });
    expect((await db(failed("28P01"))).said).toMatch(/password/);
    expect((await db(failed("ENOTFOUND"))).said).toMatch(/could not be reached/);
    const less = await db({ ...EMPTY, refused: ["make a login"] });
    expect(less).toMatchObject({ ok: false });
    expect(less.said).toMatch(/may not make a login/);
    expect((await db({ ...EMPTY, version: 170_002 })).said).toMatch(/Postgres 17.*Postgres 18/);
    expect((await db({ ...EMPTY, version: 180_007 })).ok).toBe(true);
  });
});

describe("the two keys of the research", () => {
  it("a wrong one, a key for the console, and a model the key does not see", async () => {
    const wrong = await look({
      replies: {
        "GET /v1/models": [401, {}],
        "GET /v1/tasks/runs/trun_00000000000000000000000000000000": [401, {}],
      },
    });
    expect(about(wrong.text, "TEST_ANTHROPIC_API_KEY")).toMatch(/Claude does not accept it/);
    expect(about(wrong.text, "TEST_PARALLEL_API_KEY")).toMatch(/Parallel does not accept it/);
    const admin = await look({ env: { TEST_ANTHROPIC_API_KEY: "sk-ant-admin01-x" } });
    expect(about(admin.text, "TEST_ANTHROPIC_API_KEY")).toMatch(/admin key/);
    const fewer = await look({
      replies: { "GET /v1/models": [200, { data: [{ id: MODELS[0] }] }] },
    });
    expect(about(fewer.text, "TEST_ANTHROPIC_API_KEY")).toContain(`does not see ${MODELS[1]}`);
  });

  it("says that whether money stands behind them shows only at the first paid call", async () => {
    expect((await look()).text).toMatch(/money.*first paid/);
  });
});

describe("the environment in GitHub", () => {
  const BRANCH = "claude/project-thread-1xk1os";
  const E = "/repos/ornek/hq/environments/test";
  const custom = { protected_branches: false, custom_branch_policies: true };
  const place = async (environment: Reply, branches: string[] = [], type = "branch") => {
    const { there, lines } = await checkPlace("ornek/hq", "token", async (input) => {
      const { pathname } = new URL(String(input));
      const [status, body] =
        { [E]: environment, [`${E}/deployment-branch-policies`]: policies(branches, type) }[
          pathname
        ] ?? no(500, 1);
      return new Response(JSON.stringify(body), { status });
    });
    return { there, text: lines.join("\n") };
  };
  const policies = (names: string[], type: string): Reply => [
    200,
    { total_count: names.length, branch_policies: names.map((name) => ({ name, type })) },
  ];

  it("limited to our one branch: all right", async () => {
    const { there, text } = await place([200, { deployment_branch_policy: custom }], [BRANCH]);
    expect(there).toBe(true);
    expect(text).toMatch(/^ok .*only the branch claude\/project-thread-1xk1os/);
  });

  it("not there yet: says so, and the keys are not looked at, so nothing makes it by accident", async () => {
    const { there, text } = await place([404, { message: "Not Found" }]);
    expect(there).toBe(false);
    expect(text).toMatch(/^wrong .*not there yet/);
  });

  it.each<[string, unknown, string[], string?]>([
    ["no limit at all", null, []],
    ["protected branches", { protected_branches: true, custom_branch_policies: false }, []],
    ["one more branch", custom, [BRANCH, "main"]],
    ["another branch", custom, ["main"]],
    ["a pattern that lets others in", custom, ["claude/*"]],
    ["a tag of that name", custom, [BRANCH], "tag"],
  ])("%s: says how to set it", async (_, policy, names, type) => {
    const { there, text } = await place([200, { deployment_branch_policy: policy }], names, type);
    expect(there).toBe(true);
    expect(text).toMatch(/^wrong .*not limited to our branch/);
    expect(text).toContain("Selected branches and tags");
  });

  it("no answer from GitHub is not called a mistake of the person", async () => {
    const { there, text } = await place([503, {}]);
    expect(there).toBe(false);
    expect(text).toMatch(/could not tell.*503/);
  });
});

describe("the job", () => {
  const file = readFileSync(join(REPO_ROOT, ".github", "workflows", "test-copy-keys.yml"), "utf8");
  type Job = { if?: string; needs?: string; environment?: string };
  const job = load(file) as {
    on: Record<string, { branches: string[]; paths: string[] }>;
    permissions: unknown;
    jobs: { place: Job; keys: Job };
  };
  const branch = "claude/project-thread-1xk1os";

  it("starts only when we ask: one small file on our branch changes, and that file is not here yet", () => {
    expect(job.on).toEqual({ push: { branches: [branch], paths: [START] } });
    expect(file).not.toMatch(/vars\.|pull_request|workflow_dispatch/);
  });

  it("looks at the environment first, from a job that is not in it and sees no key", () => {
    expect(Object.keys(job.jobs)).toEqual(["place", "keys"]);
    expect(job.jobs.place.environment).toBeUndefined();
    expect(JSON.stringify(job.jobs.place)).not.toContain("secrets.");
    expect(job.jobs.place.if).toBe(`github.ref == 'refs/heads/${branch}'`);
    expect(job.jobs.keys).toMatchObject({ needs: "place", environment: "test" });
    expect(job.jobs.keys.if).toBe("!cancelled() && needs.place.outputs.there == 'true'");
  });

  it("names only the five keys, may only read, and pins every action", () => {
    const secrets = [...file.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]);
    expect(secrets.toSorted()).toEqual([...KEYS].toSorted());
    expect(job.permissions).toEqual({ contents: "read", actions: "read" });
    const actions = [...file.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) expect(action).toMatch(/@[0-9a-f]{40}$/);
  });
});
