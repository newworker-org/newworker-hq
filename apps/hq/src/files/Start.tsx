// The start page (decision 5, with Part 2's numbers): what the middle shows while no file is open. Four numbers with
// their labels, read from `folder` of the tree read of the whole Brain. Folders never fill the middle.

import type { FolderLine } from "@hq/contracts";

const tr = (n: number) => n.toLocaleString("tr-TR");

/** The four numbers. ARANABİLİR counts every file that reached level two or more: searchable, being read, read. */
export function startNumbers(total: FolderLine | null | undefined) {
  const levels = total?.levels;
  return [
    { label: "Dosya", n: total?.files ?? 0 },
    { label: "Aranabilir", n: levels ? levels.searchable + levels.reading + levels.read : 0 },
    { label: "Okundu", n: levels?.read ?? 0 },
    { label: "Sorunlu", n: total?.faults ?? 0 },
  ];
}

/** `total` is undefined until the tree has come: the numbers and the empty line wait for it. */
export function Start({ total }: { total: FolderLine | null | undefined }) {
  const numbers = startNumbers(total);
  return (
    <div data-part="files-start" className="grid content-start gap-gutter p-gutter">
      <h1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">Dosyalar</h1>
      {total === undefined ? null : total === null ? (
        <p className="max-w-[560px] leading-normal text-grey-6">
          Bu Beyinde henüz dosya yok. Dosya ekleyince burada görünür.
        </p>
      ) : (
        <dl className="grid max-w-[720px] grid-cols-4 gap-gutter border-t border-grey-2 pt-4">
          {numbers.map((one) => (
            <div key={one.label} className="grid gap-1">
              <dt className="lbl text-grey-5">{one.label}</dt>
              <dd className="m-0 text-figure leading-none font-medium">{tr(one.n)}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="max-w-[560px] text-grey-5">Soldan bir dosya seçin; burada açılır.</p>
    </div>
  );
}
