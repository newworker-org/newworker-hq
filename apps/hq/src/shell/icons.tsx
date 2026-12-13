// The small icons of the frame and of Ask: lucide's, 16 px, a 1.6 line, square ends and joins as
// in the approved preview, one colour (the text's). Icon by icon, nothing else (ask.md, C24).

import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bookmark,
  CalendarDays,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Flag,
  Info,
  Link2,
  Lock,
  Maximize2,
  Menu,
  MessageSquare,
  Minimize2,
  Pin,
  Plus,
  QuestionMark,
  Search,
  Share2,
  SquareExclamationPoint,
  SquareSquare,
  X,
} from "lucide-react";

const ICONS = {
  find: Search,
  ask: MessageSquare,
  history: Clock,
  plus: Plus,
  grow: Maximize2,
  shrink: Minimize2,
  close: X,
  search: Search,
  keep: Bookmark,
  copy: Copy,
  flag: Flag,
  info: Info,
  lock: Lock,
  check: Check,
  chevron: ChevronRight,
  back: ArrowLeft,
  go: ArrowRight,
  up: ArrowUp,
  down: ChevronDown,
  menu: Menu,
  pin: Pin,
  /** Something is stuck (the bottom strip's "takıldı"), in the risk colour. */
  warn: SquareExclamationPoint,
  /** The key map. */
  help: QuestionMark,
  link: Link2,
  share: Share2,
  today: CalendarDays,
  brains: SquareSquare,
  measure: ChartColumn,
} as const;

export function Icon({
  name,
  size = 16,
  filled = false,
  className = "",
}: {
  name: keyof typeof ICONS;
  size?: number;
  /** The on-state of "Kaydet" and "Yanlış işaretle": the shape is filled. */
  filled?: boolean;
  className?: string;
}) {
  const Glyph = ICONS[name];
  return (
    <Glyph
      aria-hidden="true"
      size={size}
      strokeWidth={1.6}
      strokeLinecap="square"
      strokeLinejoin="miter"
      fill={filled ? "currentColor" : "none"}
      className={`flex-none ${className}`}
    />
  );
}
