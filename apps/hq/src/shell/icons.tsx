// The small icons of the top line: lucide's Search and MessageSquare, 16 px, a 1.6 line,
// square ends and joins as in the approved preview, one colour (the text's).

import { MessageSquare, Search } from "lucide-react";

const ICONS = { find: Search, ask: MessageSquare } as const;

export function Icon({ name }: { name: keyof typeof ICONS }) {
  const Glyph = ICONS[name];
  return (
    <Glyph
      aria-hidden="true"
      size={16}
      strokeWidth={1.6}
      strokeLinecap="square"
      strokeLinejoin="miter"
      className="flex-none"
    />
  );
}
