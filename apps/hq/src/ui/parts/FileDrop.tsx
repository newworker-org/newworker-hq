// FileDrop: a field that takes files, by a press (the browser's own chooser) or dropped on it. Used by the customer's
// pages (hub/).

import { type ReactNode, useState } from "react";
import { look } from "./state.js";

export function FileDrop({
  label,
  hint,
  onFiles,
  icon,
  className = "",
}: {
  label: string;
  hint?: string;
  onFiles: (files: File[]) => void;
  icon?: ReactNode;
  className?: string;
}) {
  const [over, setOver] = useState(false);
  return (
    <label
      data-part="file-drop"
      data-over={over || undefined}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const files = [...event.dataTransfer.files];
        if (files.length > 0) onFiles(files);
      }}
      className={`flex cursor-pointer flex-wrap content-center items-center justify-center gap-x-3 gap-y-1 border border-dashed border-grey-4 bg-grey-1 px-4 text-center hov:border-paper data-[over]:border-solid data-[over]:border-paper data-[over]:bg-grey-2 has-focus-visible:outline-2 has-focus-visible:outline-solid has-focus-visible:outline-offset-2 has-focus-visible:outline-paper ${look.motion} ${className}`}
    >
      <input
        type="file"
        multiple
        aria-label={label}
        className="sr-only"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // Emptied, so that the same file can be chosen again.
          event.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
      {icon}
      <span className="font-medium">{label}</span>
      {hint && <span className="text-grey-5">{hint}</span>}
    </label>
  );
}
