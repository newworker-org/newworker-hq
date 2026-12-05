// pnpm exec tsx scripts/staging.ts <step>  -  the steps of the staging workflow that are code.
// .github/workflows/deploy-staging.yml runs them before the steps of scripts/deploy.ts:
//
//   lint-workflow <file>  the workflow names no production environment and no secret that is not STAGING_*
//   guard-host            STAGING_DATABASE_URL is not the production database (host compared with PRODUCTION_DB_HOST)
//   neon-reset            resets the Neon branch staging from its parent (only when asked)
//
// Each step reads only the environment. None prints a secret.

import { readFileSync } from "node:fs";
import { DeployError } from "./lib/deploy.js";
import { refuseProductionHost, resetStaging, workflowFaults } from "./lib/staging.js";

const say = (line: string) => console.log(line);

function need(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new DeployError(`${name} is not set.`);
  return value;
}

async function main(step: string | undefined, file: string | undefined): Promise<number> {
  switch (step) {
    case "lint-workflow": {
      if (!file) throw new DeployError("lint-workflow needs the workflow's file.");
      const faults = workflowFaults(readFileSync(file, "utf8"));
      if (faults.length > 0) {
        for (const f of faults) console.error(f);
        throw new DeployError("The staging workflow names something of production. It stopped.");
      }
      say(
        "lint-workflow: the staging workflow names only the environment staging and STAGING_ secrets",
      );
      return 0;
    }
    case "guard-host": {
      const host = refuseProductionHost(need("STAGING_DATABASE_URL"), need("PRODUCTION_DB_HOST"));
      say(`guard-host: staging uses ${host}, which is not the production database`);
      return 0;
    }
    case "neon-reset":
      await resetStaging({
        fetcher: fetch,
        apiKey: need("STAGING_NEON_API_KEY"),
        projectId: need("STAGING_NEON_PROJECT_ID"),
        branchId: need("STAGING_NEON_BRANCH_ID"),
        say,
      });
      return 0;
    default:
      console.error("usage: tsx scripts/staging.ts lint-workflow <file>|guard-host|neon-reset");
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
