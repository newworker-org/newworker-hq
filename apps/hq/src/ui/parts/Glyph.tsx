// The five small glyphs the prospect's page uses, drawn as shell/icons.tsx draws them (1.6 stroke, square ends) but
// without that file: the prospect's page loads none of the frame (share.test.tsx, T25).

import { ArrowLeft, ArrowRight, ArrowUpRight, Copy, MessageSquare } from "lucide-react";

const GLYPHS = {
  ask: MessageSquare,
  back: ArrowLeft,
  go: ArrowRight,
  copy: Copy,
  out: ArrowUpRight,
};

export function Glyph({
  name,
  size = 16,
  className = "",
}: {
  name: keyof typeof GLYPHS;
  size?: number;
  className?: string;
}) {
  const Shape = GLYPHS[name];
  return (
    <Shape
      aria-hidden="true"
      size={size}
      strokeWidth={1.6}
      strokeLinecap="square"
      strokeLinejoin="miter"
      fill="none"
      className={`flex-none ${className}`}
    />
  );
}
