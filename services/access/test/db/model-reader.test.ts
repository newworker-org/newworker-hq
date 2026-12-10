// Split out of model.test.ts (task 3.3): that file took about 5 minutes alone, and vitest runs
// one file's tests one after the other. Each group below writes priced steps and changes the
// month's cap, so this file runs in a database of its own (OWN_DATABASE in vitest.config.ts),
// beside the others, with its own cap and routes. Nothing in the tests changed.

import { readerTests } from "./reader.js";
import { readerFailTests } from "./reader-fails.js";

// Task R2 comes right after the Reader's own tests, which set up the same card and route.
readerTests();
readerFailTests();
