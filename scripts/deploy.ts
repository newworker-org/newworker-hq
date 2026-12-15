// pnpm exec tsx scripts/deploy.ts <step>  -  the steps of the deploy workflow that are code.
// .github/workflows/deploy.yml runs them in this order, around the migrations and the logins:
//
//   address     DATABASE_URL is a direct address of a database that is not on this machine
//   cloudflare  makes or puts right the Hyperdrive configs "hq-access" (as hq_access) and
//               "hq-guest" (as hq_guest, for the share link's two calls), both caching off,
//               checks the Worker's settings the way the Worker does, and writes
//               services/access/wrangler.deploy.jsonc for "wrangler deploy"
//   seen-drift  after the logins: the drift check of migration 0012 (pnpm db:seen-drift) in every Brain,
//               signed in as hq_access. Anything that differs stops the deploy
//   person      adds one person who may sign in (pnpm people:add), from PERSON_EMAIL and
//               PERSON_NAME, signed in as hq_access. Nothing to do when PERSON_EMAIL is empty
//   robot-person adds the live-look robot's person (HQ_ROBOT_PERSON_EMAIL, role engineer), signed in as
//               hq_access. Safe to repeat: adding a person who exists only writes the same row again
//   record-secrets <file>
//               writes the four secrets of the Worker hq-record (the file reader's container)
//               to <file>, readable by this user only, for "wrangler deploy --secrets-file"
//   work-secrets <file>
//               writes the secrets of the Worker hq-work (the worker loop's container) to <file>,
//               readable by this user only. HQ_SERPER_KEY is in it only when GitHub gives one
//   worker-secrets <file>
//               writes the secrets of the Worker hq-access (HQ_SERPER_KEY, MAIL_API_KEY, MAIL_FROM) to <file>,
//               only the ones GitHub gives, and writes no file when it gives none. Never prints a value
//   front       after the deploy: a request without a sign-in goes to Cloudflare Access
//   status      the worker loop and the queues, as counts and times (pnpm loop:status), signed in as hq_access
//   cards       writes the worker cards of workers/ into the database (pnpm workers:sync), signed in
//               as hq_access. Without a current card the loop never takes a worker's tasks
//   model-try   one real model call (pnpm model:try), signed in as hq_access
//   things-count
//               our own Brain's count of things and the size of its merge list, numbers only (pnpm engine:things
//               newworker --numbers), signed in as hq_access. Read only: it merges nothing and prints no name, because
//               the repository and so its run logs are public
//   things-cards
//               our own Brain's merge list as "Aynı mı?" cards in Bekleyen (pnpm engine:things newworker --suggest),
//               signed in as hq_access: at most 20 open, never a card twice, numbers only in the log. It merges
//               nothing: a person's yes on a card does
//   proof read|run|empty [<out file>]
//               pnpm proof, numbers only: the reading of files on the live HQ (the workflow proof)
//   release dry|apply
//               pnpm engine:release --all, signed in as hq_access, numbers only: "dry" counts the waiting facts the
//               new Sorter rule no longer holds and writes nothing; "apply" releases them, one change set a file
//               (no model call, no cost). A person undoes a file from Geçmiş
//   relink plan|run <cap>
//               our own Brain's sources the link step never read (pnpm engine:relink newworker), signed in as
//               hq_access, numbers only: "plan" counts them, their pieces and the expected cost and queues nothing;
//               "run" queues one link task for each, refused when the expected cost is over <cap> USD
//
// DEPLOY_TARGET=staging (set by .github/workflows/deploy-staging.yml) points the cloudflare and
// front steps at the staging copy: the Hyperdrive configs hq-staging and hq-guest-staging, the
// section "env.staging" of the Worker's settings file, and hq-staging.newworker.site. Empty
// means production.
//
// Each step reads only the environment. None prints a secret.

import { readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { engineReleaseAll } from "../services/access/src/cli/engine-release.js";
import { engineRelink } from "../services/access/src/cli/engine-relink.js";
import { engineThings } from "../services/access/src/cli/engine-things.js";
import { loopStatusCommand } from "../services/access/src/cli/loop-status.js";
import { modelTry } from "../services/access/src/cli/model-try.js";
import { people } from "../services/access/src/cli/people.js";
import { proofCommand } from "../services/access/src/cli/proof.js";
import { seenDriftCommand } from "../services/access/src/cli/seen-drift.js";
import { workersSync } from "../services/access/src/cli/workers-sync.js";
import { REPO_ROOT } from "./lib/config.js";
import {
  checkAccessInFront,
  checkWorkerSettings,
  DeployError,
  deployConfig,
  directOrigin,
  ensureGuestHyperdrive,
  ensureHyperdrive,
  recordSecrets,
  targetOf,
  workerSecrets,
  workSecrets,
} from "./lib/deploy.js";
import { loginUrl } from "./lib/logins.js";

const say = (line: string) => console.log(line);

/** Our own Brain (config/links.yaml names it too). */
const OUR_BRAIN = "newworker";

function need(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new DeployError(`${name} is not set.`);
  return value;
}

/** The environment with ACCESS_DATABASE_URL: the direct address, signed in as hq_access. */
function asAccess(): NodeJS.ProcessEnv {
  const owner = need("DATABASE_URL");
  directOrigin(owner);
  return {
    ...process.env,
    ACCESS_DATABASE_URL: loginUrl(owner, "hq_access", need("HQ_ACCESS_DB_PASSWORD")),
  };
}

async function main(step: string | undefined, file: string | undefined): Promise<number> {
  const target = targetOf(process.env);
  switch (step) {
    case "address": {
      const origin = directOrigin(need("DATABASE_URL"));
      say(`address: the direct address of ${origin.host}, database ${origin.database}`);
      return 0;
    }
    case "cloudflare": {
      const access = checkWorkerSettings(process.env);
      const cloudflare = {
        fetcher: fetch,
        token: need("CLOUDFLARE_API_TOKEN"),
        accountId: need("CLOUDFLARE_ACCOUNT_ID"),
        origin: directOrigin(need("DATABASE_URL")),
        say,
        target,
      };
      const id = await ensureHyperdrive({
        ...cloudflare,
        accessPassword: need("HQ_ACCESS_DB_PASSWORD"),
      });
      const guestId = await ensureGuestHyperdrive({
        ...cloudflare,
        guestPassword: need("HQ_GUEST_DB_PASSWORD"),
      });
      const folder = join(REPO_ROOT, "services", "access");
      const text = deployConfig(
        readFileSync(join(folder, "wrangler.jsonc"), "utf8"),
        {
          hyperdriveId: id,
          guestHyperdriveId: guestId,
          ...access,
        },
        target,
      );
      writeFileSync(join(folder, "wrangler.deploy.jsonc"), text);
      say(
        `cloudflare: wrote services/access/wrangler.deploy.jsonc (Access team ${access.teamDomain})`,
      );
      return 0;
    }
    case "record-secrets": {
      if (!file || !isAbsolute(file))
        throw new DeployError("record-secrets needs a full file path.");
      // "wx": a new file only, never one that is there already, and 0600 from the start.
      writeFileSync(file, JSON.stringify(recordSecrets(process.env)), { mode: 0o600, flag: "wx" });
      say("record-secrets: the file reader's 4 secrets are ready for the deploy");
      return 0;
    }
    case "work-secrets": {
      if (!file || !isAbsolute(file)) throw new DeployError("work-secrets needs a full file path.");
      const secrets = workSecrets(process.env);
      writeFileSync(file, JSON.stringify(secrets), { mode: 0o600, flag: "wx" });
      say(
        `work-secrets: the worker loop's ${Object.keys(secrets).length} secrets are ready for the deploy`,
      );
      if (!("HQ_SERPER_KEY" in secrets))
        say(
          "work-secrets: no HQ_SERPER_KEY from GitHub; the one set in Cloudflare on hq-work stays",
        );
      return 0;
    }
    case "worker-secrets": {
      if (!file || !isAbsolute(file))
        throw new DeployError("worker-secrets needs a full file path.");
      const secrets = workerSecrets(process.env);
      const count = Object.keys(secrets).length;
      if (count > 0) writeFileSync(file, JSON.stringify(secrets), { mode: 0o600, flag: "wx" });
      say(`worker-secrets: ${count} secret${count === 1 ? "" : "s"} for the Worker`);
      return 0;
    }
    case "front": {
      const { teamDomain } = checkWorkerSettings(process.env);
      await checkAccessInFront({ fetcher: fetch, teamDomain, say, target });
      return 0;
    }
    case "person": {
      const email = process.env.PERSON_EMAIL?.trim() ?? "";
      const name = process.env.PERSON_NAME?.trim() ?? "";
      if (!email && !name) {
        say("person: nobody to add this time");
        return 0;
      }
      if (!email || !name)
        throw new DeployError("Give both the person's e-mail and name, or neither.");
      return people(["add", email, name, "founder"], asAccess(), say);
    }
    case "robot-person": {
      const email = process.env.HQ_ROBOT_PERSON_EMAIL?.trim() ?? "";
      if (!email)
        throw new DeployError("HQ_ROBOT_PERSON_EMAIL is empty: there is no robot to add.");
      return people(["robot", email], asAccess(), say);
    }
    case "seen-drift":
      return seenDriftCommand(asAccess(), [], say);
    case "status":
      return loopStatusCommand(asAccess(), say);
    case "cards":
      return workersSync(asAccess(), say);
    case "model-try":
      return modelTry(asAccess(), say);
    case "things-count":
      // Only --numbers: read only, and no name in a public log. Merging needs a person's yes, never this step.
      return engineThings(asAccess(), [OUR_BRAIN, "--numbers"], say);
    case "things-cards":
      // Only --suggest: cards a person answers, never a merge. Numbers only in the log.
      return engineThings(asAccess(), [OUR_BRAIN, "--suggest"], say);
    case "relink":
      // Our own Brain only. "plan" reads; "run" queues within the cap engine:relink checks. Numbers only in the log.
      if (file === "plan") return engineRelink(asAccess(), [OUR_BRAIN, "--plan"], say);
      if (file === "run") {
        const cap = process.argv[4]?.trim() ?? "";
        if (cap === "") {
          say("relink run needs a cap in USD (the input relink_cap_usd). Nothing was queued.");
          return 2;
        }
        return engineRelink(asAccess(), [OUR_BRAIN, "--run", "--cap", cap], say);
      }
      console.error("usage: tsx scripts/deploy.ts relink plan|run <cap>");
      return 2;
    case "release":
      if (file === "dry") return engineReleaseAll(asAccess(), false, say);
      if (file === "apply") return engineReleaseAll(asAccess(), true, say);
      console.error("usage: tsx scripts/deploy.ts release dry|apply");
      return 2;
    case "proof": {
      // pnpm proof, numbers only. The inputs come through the environment, never pasted into a command.
      const out = process.argv[4]?.trim();
      const outArgs = out ? ["--out", out] : [];
      if (file === "read") return proofCommand(asAccess(), ["read", ...outArgs], say);
      if (file === "empty") return proofCommand(asAccess(), ["empty"], say);
      if (file === "run") {
        const args = [
          "run",
          "--cap",
          process.env.PROOF_CAP_USD?.trim() ?? "",
          "--wait",
          process.env.PROOF_WAIT_MINUTES?.trim() || "40",
        ];
        if (process.env.PROOF_ASK === "yes") args.push("--ask");
        if (process.env.PROOF_KEEP === "yes") args.push("--keep");
        return proofCommand(asAccess(), [...args, ...outArgs], say);
      }
      return 2;
    }
    default:
      console.error(
        "usage: tsx scripts/deploy.ts address|cloudflare|seen-drift|cards|status|person|robot-person|record-secrets <file>|work-secrets <file>|front|model-try|things-count|things-cards|relink plan|run <cap>|release dry|apply|proof read|run|empty",
      );
      return 2;
  }
}

main(process.argv[2], process.argv[3]).then(
  (status) => process.exit(status),
  (cause: unknown) => {
    console.error(cause instanceof DeployError ? cause.message : String(cause));
    process.exit(1);
  },
);
