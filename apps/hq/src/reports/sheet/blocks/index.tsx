// The six blocks of v1, and the least data each one needs. A block under its minimum is left out,
// never padded with words.

import type { ReportBlock } from "../types.js";
import { Areas } from "./Areas.js";
import { Links } from "./Links.js";
import { Quote } from "./Quote.js";
import { Ranked } from "./Ranked.js";
import { Share } from "./Share.js";
import { Timeline } from "./Timeline.js";

export function blockFits(block: ReportBlock): boolean {
  switch (block.kind) {
    case "timeline":
      return block.data.events.length >= 3;
    case "share":
      return (
        block.data.parts.length >= 2 && block.data.parts.reduce((all, p) => all + p.pct, 0) <= 100
      );
    case "ranked":
      return block.data.rows.length >= 3;
    case "links":
      return block.data.around.length >= 3;
    case "quote":
      return block.data.text.trim() !== "";
    case "areas":
      return true;
  }
}

export function BlockView({ block }: { block: ReportBlock }) {
  switch (block.kind) {
    case "timeline":
      return <Timeline title={block.title} data={block.data} />;
    case "share":
      return <Share title={block.title} data={block.data} />;
    case "ranked":
      return <Ranked title={block.title} data={block.data} />;
    case "links":
      return <Links title={block.title} data={block.data} />;
    case "quote":
      return <Quote title={block.title} data={block.data} />;
    case "areas":
      return <Areas title={block.title} data={block.data} />;
  }
}
