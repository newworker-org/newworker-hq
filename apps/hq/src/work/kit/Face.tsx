// A company has a face: its logo wherever its name stands. The logo keeps its own colours on a white square. Without
// one the first letter of its name stands in. We never draw a logo.

import type { WorkFace } from "@hq/contracts";
import { useState } from "react";

const SIZE = { row: "size-6", list: "size-8", head: "size-10", report: "size-12" } as const;

export function Logo({
  face: { name, logo },
  size = "row",
}: {
  face: Pick<WorkFace, "name" | "logo">;
  size?: keyof typeof SIZE;
}) {
  const [gone, setGone] = useState(false);
  const letter = name.replace(/^Örnek\s+/, "")[0] ?? name[0];
  if (logo === null || gone)
    return (
      <span
        aria-hidden="true"
        className={`num grid flex-none place-items-center bg-grey-2 font-medium text-grey-6 ${SIZE[size]}`}
      >
        {letter}
      </span>
    );
  return (
    <img
      src={logo}
      alt=""
      onError={() => setGone(true)}
      className={`logo-ground flex-none object-contain ${SIZE[size]}`}
    />
  );
}

/** The logo and the name. `under`: a second, quiet line. */
export function Named({
  face,
  size = "row",
  under,
}: {
  face: WorkFace;
  size?: keyof typeof SIZE;
  under?: string | null;
}) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <Logo face={face} size={size} />
      <span className="grid min-w-0">
        <span className="truncate font-medium text-paper">{face.name}</span>
        {under && <span className="lbl-plain truncate font-normal text-grey-5">{under}</span>}
      </span>
    </span>
  );
}
