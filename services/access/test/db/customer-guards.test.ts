// What the database itself refuses about a customer's cases (migration 0096), whoever asks: every statement here goes past
// the commands, as the access service's own role, with the customer and a writer named.

import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { withClient } from "../../../../scripts/lib/db.js";
import { type CustomerFile, claimsFile, customerFile } from "../../src/customer/forms.js";
import { customers } from "../../src/data/customer/index.js";
import { nodePool } from "../../src/platform/node.js";
import { FIXTURES, json, version as sampleVersion, yaml } from "../customer/sample.js";
import { ACCESS_URL, asOwner, inHq, unique } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const db = customers(pool, { now: () => new Date("2026-12-25T12:00:00Z") });

type Row = Record<string, unknown>;
type Line = { kind: string; key: string; part: string | null; said: string; answer: string } & {
  held_back: string | null;
  proven: number;
  possible: number;
};
/** Changes the lines or the score in place, or gives the lines that stay. */
type Change = (lines: Line[], score: Row) => Line[] | undefined;
type Query = (sql: string, values: unknown[]) => Promise<Row[]>;

let customer: CustomerFile;
let caseId: string;
/** The newest score as it stands, with its lines and the claims behind them. */
let last: { score: Row; lines: Line[]; claims: Row[] };

/**
 * Runs statements in one transaction as the access service, brings the rules of its end forward, and undoes it all. Says
 * how it ended: "" when the database would have taken it, or the error's code.
 */
const service = (run: (q: Query) => Promise<unknown>): Promise<string> =>
  withClient(ACCESS_URL, async (client) => {
    try {
      await client.query("begin");
      await client.query("set local role hq_app");
      await client.query(
        "select set_config('hq.customer', $1, true), set_config('hq.customer_who', 'rule:score', true)",
        [customer.id],
      );
      await run(async (sql, values) => (await client.query(sql, values)).rows);
      await client.query("set constraints all immediate");
      return "";
    } catch (cause) {
      const { code } = cause as { code?: string };
      if (!code) throw cause;
      return code;
    } finally {
      await client.query("rollback");
    }
  });
const rowsInto = (table: string) =>
  `insert into ${table} select * from json_populate_recordset(null::${table}, $1::json)`;

/**
 * Writes the newest score once more under the next number, with its lines changed. The sum is always right, and behind
 * every answer that counts stands a claim, so that only the change can be wrong.
 */
const again = (change: Change, ground: "claims" | "none" = "claims") =>
  service(async (q) => {
    const id = randomUUID();
    const lines = structuredClone(last.lines);
    const score: Row = { ...last.score, id, n: Number(last.score.n) + 1 };
    const kept = change(lines, score) ?? lines;
    score.proven = kept.reduce((n, l) => n + l.proven, 0);
    score.possible = kept.reduce((n, l) => n + l.possible, 0);
    await q(rowsInto("case_score"), [JSON.stringify([score])]);
    await q(rowsInto("case_score_answer"), [
      JSON.stringify(kept.map((l) => ({ ...l, score_id: id }))),
    ]);
    const [some] = last.claims;
    const behind = kept
      .filter((l) => l.answer !== "unknown" && ground === "claims")
      .map(({ kind, key }) => ({
        ...(last.claims.find((c) => c.key === key) ?? some),
        ...{ kind, key, score_id: id },
      }));
    await q(rowsInto("case_score_claim"), [JSON.stringify(behind)]);
  });
const line = (lines: Line[], key: string): Line => {
  const found = lines.find((l) => l.key === key);
  if (!found) throw new Error(`the sample's score has no line "${key}"`);
  return found;
};

/** The fixture's customer with ids, a short name and an e-mail of its own, loaded. */
async function sample(): Promise<{ made: CustomerFile; who: string }> {
  let text = JSON.stringify(customerFile.parse(yaml(join(FIXTURES, "customer.yaml"))));
  for (const id of new Set(text.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g)))
    text = text.replaceAll(id, randomUUID());
  const made = JSON.parse(text) as CustomerFile;
  made.short = unique();
  for (const p of made.ours) p.email = `${unique()}@example.com`;
  await inHq(made.ours);
  const who = `ours:${made.ours[0]?.id}`;
  await db.load(made, who);
  return { made, who };
}

/** The sample team as this customer's, where only the customer knows the rest of "steady". */
function ofTheirs() {
  const version = sampleVersion();
  version.profile.customer = customer.short;
  for (const s of version.team.score.flatMap((p) => p.signals))
    if (s.key === "steady") s.customer_question = "Ödemelerinde gecikme gördünüz mü?";
  return version;
}

beforeAll(async () => {
  const { made, who } = await sample();
  customer = made;
  const version = ofTheirs();
  const productId = customer.products[0]?.id ?? "";
  await db.loadTeam({ productId, folder: "2026-12-25-1", version, who });
  const opened = { productId, mode: "list", who };
  const address = "https://ornek-ambalaj.example";
  caseId = (await db.openCase({ ...opened, name: "Örnek Ambalaj", address })).id;
  const file = claimsFile.parse(json("claims.json"));
  await db.addClaims({ caseId, file, sha256: "a".repeat(64) });

  const owner = (sql: string, values: unknown[]) => asOwner(sql, values, true);
  const score = (await owner("select * from case_score where case_id = $1", [caseId]))[0] ?? {};
  last = {
    score,
    lines: (await owner("select * from case_score_answer where score_id = $1", [
      score.id,
    ])) as Line[],
    claims: await owner("select * from case_score_claim where score_id = $1", [score.id]),
  };
});

describe("a score fits the team's file", () => {
  it("is taken as the code wrote it, with claims named in the same transaction", async () => {
    expect(await again(() => undefined)).toBe("");
  });

  it("is refused without the claims behind its points", async () => {
    expect(await again(() => undefined, "none")).toBe("23514");
  });

  const said = (key: string, answer: string, proven: number, possible: number): Change => {
    const now = { said: answer, answer, held_back: null, proven, possible };
    return (lines) => {
      Object.assign(line(lines, key), now);
      return lines;
    };
  };
  const inPart =
    (part: string): Change =>
    (lines) => {
      line(lines, "steady").part = part;
      return lines;
    };
  const ends =
    (how: Row): Change =>
    (lines, score) => {
      Object.assign(score, { asks: null, ...how });
      return lines;
    };
  const without =
    (key: string): Change =>
    (lines) =>
      lines.filter((l) => l.key !== key);
  const beside =
    (key: string, like: string): Change =>
    (lines) => [...lines, { ...line(lines, like), key, proven: 0, possible: 0 }];

  it("takes an agent's half with the rest open, where the customer can still be asked", async () => {
    const half = said("steady", "half", 20, 40);
    expect(
      await again((lines, score) => {
        half(lines, score);
        return ends({ outcome: "one_answer", asks: "steady" })(lines, score);
      }),
    ).toBe("");
  });

  const wrong: [string, Change][] = [
    [
      "an agent's half that closes the customer's question",
      (lines, score) => {
        said("steady", "half", 20, 20)(lines, score);
        return ends({ outcome: "under_line" })(lines, score);
      },
    ],
    ["a part the team does not have", inPart("ornek_part")],
    ["a signal in another signal's part", inPart("urgency")],
    ["more points than the file gives", said("steady", "half", 30, 30)],
    ["a half where the file has none", said("backup_plant", "half", 10, 10)],
    ["an unknown that proves something", said("steady", "unknown", 40, 40)],
    ["an unknown that closes its points", said("steady", "unknown", 0, 0)],
    ["a none with points", said("steady", "none", 20, 20)],
    ["a signal left out", without("our_share")],
    ["a signal the file does not have", beside("ornek_signal", "steady")],
    ["a stop rule that is not active", beside("too_small", "bankrupt")],
    ["an active stop rule left out", without("bankrupt")],
    ["another pass line", ends({ line: 1, outcome: "passed" })],
    [
      "passed below the line",
      (lines, score) => {
        said("steady", "unknown", 0, 40)(lines, score);
        return ends({ outcome: "passed" })(lines, score);
      },
    ],
    ["under the line with enough points", ends({ outcome: "under_line" })],
    ["stopped although no stop rule holds", ends({ outcome: "stopped" })],
    [
      "going on although a stop rule holds",
      (lines, score) => {
        said("bankrupt", "yes", 0, 0)(lines, score);
        return ends({ outcome: "passed" })(lines, score);
      },
    ],
  ];
  it.each(wrong)("%s is refused", async (_, change) => {
    expect(await again(change)).toBe("23514");
  });
});

describe("a stop rule that only warns", () => {
  it("lets a score pass although it holds, and one that stops or asks doesn't", async () => {
    /** The same team, with another word for "bankrupt" in the case's mode. */
    const saying = async (word: "ask" | "stop" | "warn", n: number) => {
      const version = ofTheirs();
      for (const r of version.team.stop_rules)
        if (r.key === "bankrupt") r.modes = { ...r.modes, list: word };
      const productId = customer.products[0]?.id ?? "";
      const who = `ours:${customer.ours[0]?.id}`;
      const folder = `2026-12-26-${n}`;
      return (await db.loadTeam({ productId, folder, version, who })).id;
    };
    const yes =
      (outcome: string, versionId: string): Change =>
      (lines, score) => {
        Object.assign(line(lines, "bankrupt"), { said: "yes", answer: "yes", held_back: null });
        Object.assign(score, { outcome, asks: null, version_id: versionId });
        return lines;
      };
    const [warns = "", stops = "", asks = ""] = [
      await saying("warn", 1),
      await saying("stop", 2),
      await saying("ask", 3),
    ];
    expect(await again(yes("passed", warns))).toBe("");
    expect(await again(yes("stopped", warns))).toBe("23514");
    for (const id of [stops, asks]) {
      expect(await again(yes("passed", id))).toBe("23514");
      expect(await again(yes("stopped", id))).toBe("");
    }
  });
});

describe("what was written stays", () => {
  it("a finished score takes no claim and no line, and a new one does", async () => {
    const [behind] = last.claims;
    const other = await asOwner(
      "select id from case_claim where case_id = $1 and id <> $2 limit 1",
      [caseId, behind?.claim_id],
      true,
    );
    expect(
      await service((q) =>
        q(rowsInto("case_score_claim"), [JSON.stringify([{ ...behind, claim_id: other[0]?.id }])]),
      ),
    ).toBe("42501");
    const rule = { ...line(last.lines, "bankrupt"), key: "too_small", said: "yes", answer: "yes" };
    expect(
      await service((q) =>
        q(rowsInto("case_score_answer"), [
          JSON.stringify([{ ...rule, held_back: null, score_id: last.score.id }]),
        ]),
      ),
    ).toBe("42501");
  });

  it("a state ends when the next one begins, and in no other way", async () => {
    const who = `ours:${customer.ours[0]?.id}`;
    const states = () =>
      asOwner(
        "select state, at, until from case_state where case_id = $1 order by at",
        [caseId],
        true,
      );
    await db.move({ caseId, to: "later", who });
    const before = await states();
    expect(before.at(-2)?.until).toEqual(before.at(-1)?.at);
    // The past one, moved. The open one, ended by hand. The past one, opened again.
    for (const set of [
      "until = now() + interval '10 years' where until is not null",
      "until = now() where until is null",
      "until = null where until is not null",
    ])
      expect(await service((q) => q(`update case_state set ${set}`, []))).toBe("42501");
    expect(await states()).toEqual(before);
  });
});

describe("short names", () => {
  it("are seen by nobody who has named another customer", async () => {
    await sample();
    let seen: Row[] = [];
    await service(async (q) => {
      seen = await q("select distinct customer_id::text as id from customer_short_name", []);
    });
    expect(seen).toEqual([{ id: customer.id }]);
  });
});
