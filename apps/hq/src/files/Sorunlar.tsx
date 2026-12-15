// The Sorunlar panel at the foot: folded to one line. The line says how many files have a fault; the button opens the
// list under it. F11 puts the reading's progress in this line later.

import type { FilesTreeReply } from "@hq/contracts";
import { FILE_FAULTS } from "@hq/contracts";
import { useState } from "react";
import { Button } from "../ui/parts/Button.js";
import { FileIcon } from "./FileIcon.js";

const FAULT_WORD: Record<string, string> = {
  failed: "Okunamadı",
  needs_ocr: "Okunamadı · taranmış sayfa",
  partial: "Kısmen okundu",
};

export function Sorunlar({ tree, count }: { tree: FilesTreeReply | undefined; count: number }) {
  const [open, setOpen] = useState(false);
  const bad = (tree?.files ?? []).flatMap((f) => {
    const fault = f.health?.find((h) => (FILE_FAULTS as readonly string[]).includes(h.code));
    return fault ? [{ file: f, word: FAULT_WORD[fault.code] ?? "Sorun" }] : [];
  });
  return (
    <section aria-label="Sorunlar" data-part="files-sorunlar" className="border-t border-grey-2">
      <div className="flex h-8 items-center gap-3 px-3">
        <span className="font-medium">Sorunlar</span>
        <span className="num text-grey-5">{count.toLocaleString("tr-TR")}</span>
        <span className="flex-1" />
        <Button
          kind="icon"
          size="S"
          icon={open ? "shrink" : "grow"}
          label={open ? "Sorunlar'ı kapat" : "Sorunlar'ı aç"}
          expanded={open}
          onPress={() => setOpen(!open)}
        />
      </div>
      {open && (
        <ul className="max-h-40 overflow-auto pb-1">
          {bad.length === 0 ? (
            <li className="px-3 py-1 text-grey-5">Sorun yok.</li>
          ) : (
            bad.map(({ file, word }) => (
              <li key={file.id} className="flex h-6 items-center gap-2 px-3 text-grey-6">
                <FileIcon file={file} />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <span className="flex-none text-grey-5">{word}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </section>
  );
}
