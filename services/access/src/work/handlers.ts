// The handlers the worker loop runs, by worker name (src/work/run.ts). A worker's task waits
// until its handler is here and its card is current in worker_card (pnpm workers:sync).
// The Reader and the Matcher are here. The Checker and the Sorter are here too. So is the research round's planner.

import type { Data } from "../data/index.js";
import { answerer } from "./answerer.js";
import { reporterHandler } from "./batch-report.js";
import { changeApplyHandler } from "./change-apply.js";
import { checker } from "./checker.js";
import { type CloseConfig, readCloseConfig } from "./close-config.js";
import { duzelticiHandler } from "./duzeltici.js";
import { type DuzelticiConfig, readDuzelticiConfig } from "./duzeltici-config.js";
import { graderHandler, type Release } from "./grader.js";
import { type GraderConfig, readGraderConfig } from "./grader-config.js";
import { linkerHandler } from "./linker.js";
import { type LinksConfig, readLinksConfig } from "./links-config.js";
import { readSharedLocalParts } from "./match-config.js";
import { matcherHandler } from "./matcher.js";
import { reader } from "./reader.js";
import { researchClose } from "./research-close.js";
import { readResearchConfig } from "./research-config.js";
import { researchPlan } from "./research-plan.js";
import { resectionHandler } from "./resection.js";
import { type ReviewConfig, readReviewConfig } from "./review-config.js";
import type { Handler } from "./run.js";
import { sorterHandler } from "./sorter.js";
import { readSorterConfig, type SorterConfig } from "./sorter-config.js";
import { readThingsConfig, type ThingsConfig } from "./things-config.js";

export const HANDLERS: Record<string, Handler> = { reader, checker, answerer };

/** The handlers that need the data module. "shared" is the list in config/shared-addresses.yaml. */
export function createHandlers(
  data: Data,
  shared: ReadonlySet<string> = readSharedLocalParts(),
  sorter: SorterConfig = readSorterConfig(),
  research = readResearchConfig(),
  grader: GraderConfig = readGraderConfig(),
  release: Release = {},
  duzeltici: DuzelticiConfig = readDuzelticiConfig(),
  review: ReviewConfig = readReviewConfig(),
  close: CloseConfig = readCloseConfig(),
  links: LinksConfig = readLinksConfig(),
  things: ThingsConfig = readThingsConfig(),
): Record<string, Handler> {
  return {
    ...HANDLERS,
    matcher: matcherHandler(data, shared, things.subgroupAt),
    sorter: sorterHandler(data, sorter),
    "research-plan": researchPlan(research, close),
    grader: graderHandler(data, grader, release),
    "change-apply": changeApplyHandler(data),
    duzeltici: duzelticiHandler(data, duzeltici),
    reporter: reporterHandler(data, review),
    "research-close": researchClose(data, close),
    // T8-3: the link step, after the Reader, only for the Brains config/links.yaml names (none as shipped).
    linker: linkerHandler(links),
    // S3.1: the preview of a re-sort, queued by a founder's "Önizle" (data/resection.ts). It moves nothing live.
    resection: resectionHandler(data),
  };
}
