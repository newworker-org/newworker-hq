// A few ways to look at one list, as buttons in a row: one is on, and it stands in the address. Also the pager of a
// long list.

import { Button } from "../../ui/parts/Button.js";
import { useGo, useSearch } from "../go.js";

export function Choices({
  ask,
  label,
  choices,
}: {
  /** Its word in the address. */
  ask: string;
  /** Read out: what is being chosen. */
  label: string;
  choices: { key: string | undefined; name: string }[];
}) {
  const search = useSearch();
  const go = useGo();
  return (
    <fieldset className="flex min-w-0 flex-wrap gap-2">
      <legend className="sr-only">{label}</legend>
      {choices.map((one) => (
        <Button
          key={one.name}
          label={one.name}
          pressed={search[ask] === one.key}
          onPress={() => go.ask({ [ask]: one.key, sayfa: undefined })}
        />
      ))}
    </fieldset>
  );
}

export function Pager({ page, size, total }: { page: number; size: number; total: number }) {
  const go = useGo();
  if (total <= size) return null;
  return (
    <div className="flex items-center justify-end gap-3">
      <span className="lbl-plain text-grey-5">
        {(page - 1) * size + 1} ile {Math.min(page * size, total)} arası
      </span>
      <Button
        label="Önceki"
        closed={page <= 1}
        onPress={() => go.ask({ sayfa: String(page - 1) })}
      />
      <Button
        label="Sonraki"
        closed={page * size >= total}
        onPress={() => go.ask({ sayfa: String(page + 1) })}
      />
    </div>
  );
}
