// The never-load list, matched by names only (config/exam-folders.yaml). No Node module here, so
// the app (src/app.ts) can use it on a Worker. exam/folders.ts adds the real path on a laptop.

/** The listed folder that these names are in or are, as its names, or null. Compared in small Turkish letters. */
export function underNeverLoadNames(
  names: readonly string[],
  list: readonly (readonly string[])[],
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
