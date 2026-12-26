// A few ways to look at one list, as one group of joined words: one is on, and it stands in the address. Where the row
// has no room the same ways are a list to pick from. Also the pager of a long list.

import { Button } from "../../ui/parts/Button.js";
import { Choice } from "../../ui/parts/Choice.js";
import { Select } from "../../ui/parts/Select.js";
import { useGo, useSearch } from "../go.js";

/** The word of "everything": an address says nothing for it. */
const ALL = "*";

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
  const options = choices.map((one) => ({ key: one.key ?? ALL, name: one.name }));
  const value = search[ask] ?? ALL;
  const pick = (key: string) => go.ask({ [ask]: key === ALL ? undefined : key, sayfa: undefined });
  return (
    <>
      <Choice
        shape="strip"
        label={label}
        options={options}
        value={value}
        onChange={pick}
        className="max-bar:hidden"
      />
      <div className="hidden w-60 max-w-full max-bar:block">
        <Select wide label={label} options={options} value={value} onChange={pick} />
      </div>
    </>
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
