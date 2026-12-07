// The never-load list, matched by names only. A copy of services/access/src/never-load.ts (the function) and of
// config/exam-folders.yaml (the list): the app never imports from a service. preflight.test.ts holds the list to the
// file and runs the cases of services/access/test/never-load-list.test.ts.

export const NEVER_LOAD: readonly (readonly string[])[] = [
  ["exam"],
  ["eval"],
  ["product", "proof"],
];

/** The listed folder that these names are in or are, as its names, or null. Compared in small Turkish letters. */
export function underNeverLoadNames(
  names: readonly string[],
  list: readonly (readonly string[])[] = NEVER_LOAD,
): string | null {
  const small = names.filter((n) => n !== "").map((n) => n.toLocaleLowerCase("tr"));
  // An office program's lock file (".~lock.Teklif.docx#" from LibreOffice, "~$Teklif.docx" from Word) holds the
  // name of the open file and nothing else. It is never a record.
  const last = small[small.length - 1];
  if (last !== undefined && (last.startsWith(".~lock.") || last.startsWith("~$")))
    return "lock-file";
  for (const folder of list) {
    if (folder.length === 0) continue;
    for (let i = 0; i + folder.length <= small.length; i++) {
      if (folder.every((part, j) => small[i + j] === part)) return folder.join("/");
    }
  }
  return null;
}
