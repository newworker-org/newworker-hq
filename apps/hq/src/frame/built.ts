/** A place is drawn only once its page ships. Turning one on is one line. */
export const BUILT = {
  teams: true,
  /**
   * The left rail's team squares, from the fixed copy in shell/teams.ts. Off: the teams live on the bottom strip
   * and in Ekipler (designs/work-area.md part 9); the rail keeps Sor and the pins.
   */
  railTeams: false,
  rules: true,
  brainHistory: true,
  settings: true,
  /** Dosyalar, at the HQ and in a Brain: no page yet. */
  files: false,
  /** Raporlar at the HQ: no page yet (a Brain has its own). */
  hqReports: false,
};
