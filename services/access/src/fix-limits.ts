// The bounds of one Brain's fixes for the Worker, which cannot read config/duzeltici.yaml (job B10B, ruling 7). A copy of
// the two numbers, kept the way never-load-list.ts keeps its list: test/duzeltici.test.ts fails when this differs
// from the file, so a change to the file must be copied here.

export const FIX_LIMITS = { preparingMax: 2, aDayMax: 20 } as const;
