// The folder that holds config/ and workers/: the repository, or /app in a container's image. Node only.
//
// It is four folders above this file, and four above a bundle in dist/cli/ (infra/work/bundle.mjs). A file at another
// depth takes it from here and never counts folders itself: in one bundle every module stands where the bundle stands.

import { join } from "node:path";

export const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
