// One file's type icon, 16 px, in the icon's own colours (files/icons.ts). It is a picture; the name beside it says the rest.

import { ICON_URL, iconKind } from "./icons.js";

export function FileIcon({
  file,
  className = "size-4",
}: {
  file: { name: string; mime?: string | null };
  className?: string;
}) {
  const kind = iconKind(file);
  return (
    <img
      src={ICON_URL[kind]}
      alt=""
      aria-hidden="true"
      data-icon={kind}
      className={`flex-none ${className}`}
    />
  );
}
