// The access service on a Cloudflare Worker (wrangler.jsonc next to package.json). What it
// does before its first request is in src/worker-start.ts. A Worker's entry may export only
// its handlers, so nothing else is exported here.
//
// config/teams.yaml is bundled into the Worker as text (the "rules" entry of wrangler.jsonc turns
// every .yaml import into a string), so the file stays the one source of the teams. It was checked
// against the cards of workers/ when pnpm check loaded config (scripts/lib/config.ts); the Worker
// has no folder to check against, so it checks the shape and the edges only.

import packagesYaml from "../../../config/packages.yaml";
import teamsYaml from "../../../config/teams.yaml";
import { monthZoneFromText } from "./model/month-zone-text.js";
import { stuckMinutesFromText, teamsFromText } from "./teams.js";
import { accessWorker } from "./worker-start.js";

export default accessWorker({
  teams: teamsFromText(teamsYaml),
  monthZone: monthZoneFromText(packagesYaml),
  stuckMinutes: stuckMinutesFromText(teamsYaml),
});
