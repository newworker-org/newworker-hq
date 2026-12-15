// The left section, the Gezgin. F1 draws its frame and a plain first list (the folders, then the files of the top);
// F3 builds the tree itself (folders opened in place, the sort and Süz menus, keys, the storage foot).

import type { FilesTreeReply } from "@hq/contracts";
import { FileIcon } from "./FileIcon.js";

const KB = 1000;
/** A size in grey at the right of a row: 1,8 MB. */
export function size(bytes: number): string {
  if (bytes < KB) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let n = bytes;
  let at = -1;
  while (n >= KB && at < units.length - 1) {
    n /= KB;
    at++;
  }
  return `${n.toLocaleString("tr-TR", { maximumFractionDigits: n < 10 ? 1 : 0 })} ${units[at]}`;
}

export function Gezgin({ tree }: { tree: FilesTreeReply | undefined }) {
  return (
    <nav aria-label="Gezgin" data-part="files-gezgin" className="min-h-0 flex-1 overflow-auto py-1">
      {tree === undefined ? null : tree.folders.length + tree.files.length === 0 ? (
        <p className="px-3 py-2 text-grey-5">Henüz dosya yok.</p>
      ) : (
        <ul>
          {tree.folders.map((f) => (
            <li key={f.path} className="flex h-6 items-center gap-2 px-3 text-grey-6">
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="num flex-none text-grey-5">{f.files.toLocaleString("tr-TR")}</span>
            </li>
          ))}
          {tree.files.map((f) => (
            <li key={f.id} className="flex h-6 items-center gap-2 px-3 text-grey-6">
              <FileIcon file={f} />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="num flex-none text-grey-5">
                {f.bytes === undefined ? "" : size(f.bytes)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}
