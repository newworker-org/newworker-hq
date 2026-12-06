// The never-load list for the Worker, which cannot read config/exam-folders.yaml. A copy of it as
// names, kept in small Turkish letters as readNeverLoad() gives them. test/never-load-list.test.ts
// fails when this differs from the file, so a change to the file must be copied here.

export const NEVER_LOAD_LIST: readonly (readonly string[])[] = [
  ["exam"],
  ["eval"],
  ["product", "proof"],
];
