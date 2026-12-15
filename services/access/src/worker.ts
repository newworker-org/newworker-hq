// The access service on a Cloudflare Worker (wrangler.jsonc next to package.json). What it
// does before its first request is in src/worker-start.ts. A Worker's entry may export only
// its handlers, so nothing else is exported here.
//
// config/teams.yaml is bundled into the Worker as text (the "rules" entry of wrangler.jsonc turns
// every .yaml import into a string), so the file stays the one source of the teams. It was checked
// against the cards of workers/ when pnpm check loaded config (scripts/lib/config.ts); the Worker
// has no folder to check against, so it checks the shape and the edges only.

import budgetsYaml from "../../../config/budgets.yaml";
import dangerYaml from "../../../config/danger.yaml";
import identityYaml from "../../../config/identity.yaml";
import packagesYaml from "../../../config/packages.yaml";
import researchYaml from "../../../config/research.yaml";
import rulesYaml from "../../../config/rules.yaml";
import sorterYaml from "../../../config/sorter.yaml";
import teamsYaml from "../../../config/teams.yaml";
import thingsYaml from "../../../config/things.yaml";
import webSearchYaml from "../../../config/web-search.yaml";
import { identityConfigFromText } from "./identity/config.js";
import { monthZoneFromText } from "./model/month-zone-text.js";
import { houseRulesFromText } from "./rules/house.js";
import { parseWebSearchConfig } from "./search/config-text.js";
import { stuckMinutesFromText, teamsFromText } from "./teams.js";
import { parseResearchConfig } from "./work/research-config-text.js";
import { riskyAreasFromText } from "./work/risky-areas-text.js";
import { parseThingsConfig } from "./work/things-config-text.js";
import { accessWorker } from "./worker-start.js";

export default accessWorker({
  teams: teamsFromText(teamsYaml),
  monthZone: monthZoneFromText(packagesYaml),
  stuckMinutes: stuckMinutesFromText(teamsYaml),
  identity: {
    config: identityConfigFromText(identityYaml),
    web: parseWebSearchConfig(webSearchYaml),
  },
  research: parseResearchConfig(researchYaml),
  houseRules: houseRulesFromText({
    rules: rulesYaml,
    budgets: budgetsYaml,
    packages: packagesYaml,
    danger: dangerYaml,
  }),
  things: parseThingsConfig(thingsYaml),
  riskyAreas: riskyAreasFromText(sorterYaml),
});
