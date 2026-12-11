// Tehlike bölgesi, the last block of Ayarlar (designs/3-brain-settings.md, "The danger zone"; build plan 6, task
// S1.3), first level only: Duraklat and Arşivle on the Brain's life (api.md, "Archive a Brain (C12)"; 0037).
// Closed until opened, far from the daily blocks. Founders and engineers may pause and resume; only a founder
// archives and takes a Brain out of the archive. Our own Brain is never archived. A guest sees no zone.
//
// The moves the database allows: active and paused both ways, active or paused to archived, archived to active.
// A Brain to be deleted shows its state and no move: the acts of the later levels (Kopyala, Yok et) are not drawn
// until they are built.

import type { BrainCard, BrainLife, PersonRole } from "@hq/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, failureCode } from "../../api/client.js";
import { brainQuery, brainsQuery } from "../../api/queries.js";
import { Button } from "../../ui/parts/Button.js";
import { Dialog } from "../../ui/parts/Dialog.js";

export type Move = "pause" | "resume" | "archive" | "unarchive";

export const LIFE_WORD: Record<BrainLife, string> = {
  active: "Beyin çalışıyor.",
  paused:
    "Beyin duraklatıldı. Okunur ve sorulur; ekipler, araştırma ve yeni dosyaların okunması bekler.",
  archived: "Beyin arşivde. Yalnız okunur; bağlantılar kapalı, iş durdu.",
  to_be_deleted: "Beyin silinmeyi bekliyor.",
};

const MOVE_WORD: Record<Move, string> = {
  pause: "Duraklat",
  resume: "Sürdür",
  archive: "Arşivle",
  unarchive: "Arşivden çıkar",
};

/** The moves a person in this role may make on this Brain now, in screen order. */
export function movesFor(
  brain: Pick<BrainCard, "kind" | "life">,
  role: PersonRole | undefined,
): Move[] {
  const founder = role === "founder";
  if (!founder && role !== "engineer") return [];
  const own = brain.kind === "own";
  switch (brain.life) {
    case "active":
      return ["pause", ...(founder && !own ? (["archive"] as const) : [])];
    case "paused":
      return ["resume", ...(founder && !own ? (["archive"] as const) : [])];
    case "archived":
      return founder ? ["unarchive"] : [];
    default:
      return [];
  }
}

/** Who may see the zone at all: our own people. */
export const seesZone = (role: PersonRole | undefined) => role === "founder" || role === "engineer";

export function DangerBlock({ brain, role }: { brain: BrainCard; role: PersonRole | undefined }) {
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<Move | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [asking, setAsking] = useState(false);
  const moves = movesFor(brain, role);

  const run = async (move: Move) => {
    if (busy) return;
    setBusy(move);
    setError(undefined);
    try {
      const reply = await api.life(brain.slug, move);
      queries.setQueryData(brainQuery(brain.slug).queryKey, (now) =>
        now ? { ...now, brain: { ...now.brain, ...reply.brain } } : now,
      );
      void queries.invalidateQueries({ queryKey: brainsQuery.queryKey, exact: true });
      setAsking(false);
    } catch (e) {
      const code = failureCode(e);
      setError(
        code === "not_allowed"
          ? "Beyin şu an bu adıma geçemez. Sayfayı yenileyip durumuna bakın."
          : "Yapılamadı. Yeniden deneyin.",
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-grey-6">{LIFE_WORD[brain.life]}</p>
        <Button label={open ? "Kapat" : "Aç"} expanded={open} onPress={() => setOpen(!open)} />
      </div>
      {open && (
        <div className="rise-in grid gap-3 border border-grey-3 p-4">
          {moves.length === 0 ? (
            <p className="text-grey-5">Bu Beyinde sizin yapabileceğiniz bir adım yok.</p>
          ) : (
            <div className="flex flex-wrap gap-3">
              {moves.map((move) => (
                <Button
                  key={move}
                  kind={move === "archive" ? "danger" : "quiet"}
                  label={MOVE_WORD[move]}
                  loading={busy === move}
                  onPress={() => (move === "archive" ? setAsking(true) : void run(move))}
                />
              ))}
            </div>
          )}
          {error && !asking && (
            <p role="alert" className="text-grey-6">
              {error}
            </p>
          )}
        </div>
      )}
      <Dialog
        open={asking}
        onOpenChange={(next) => {
          setAsking(next);
          if (!next) setError(undefined);
        }}
        title={`${brain.name} arşivlensin mi?`}
        lines={[
          `Bekleyen ve sıradaki işleri durur. Paylaşılan bağlantıları hemen kapanır.`,
          "Beyin yalnız okunur. Bir kurucu arşivden geri çıkarabilir.",
        ]}
        act="Arşivle"
        danger
        loading={busy === "archive"}
        error={asking ? error : undefined}
        onAct={() => void run("archive")}
      />
    </div>
  );
}
