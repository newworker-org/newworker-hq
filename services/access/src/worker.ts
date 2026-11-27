// The access service on a Cloudflare Worker (wrangler.jsonc next to package.json). What it
// does before its first request is in src/worker-start.ts. A Worker's entry may export only
// its handlers, so nothing else is exported here.

import { accessWorker } from "./worker-start.js";

export default accessWorker();
