// The one way work starts: a button that opens the team's start page, where everything it will do can be read first.

import { Button } from "../../ui/parts/Button.js";
import { at, useGo } from "../go.js";
import { useFrame } from "../Shell.js";
import { W } from "../words.js";

export function StartButton({
  team,
  about,
  label = W.start,
}: {
  team: string;
  about?: number;
  label?: string;
}) {
  const { can } = useFrame();
  const go = useGo();
  if (!can.start) return null;
  const search = about === undefined ? undefined : { dosya: String(about) };
  return <Button kind="main" label={label} onPress={() => go.to(at.start(team), search)} />;
}
