/** A place is drawn only once its page ships. Turning one on is one line. */
export const BUILT = {
  teams: true,
  /** Ekipler at the HQ: /teams still redirects into our own Brain, so the tab waits for a page of its own. */
  hqTeams: false,
  /**
   * The left rail's team squares, from the fixed copy in shell/teams.ts. Off: the teams live on the bottom strip
   * and in Ekipler (designs/work-area.md part 9); the rail keeps Sor and the pins.
   */
  railTeams: false,
  rules: true,
  brainHistory: true,
  settings: true,
  /** Dosyalar in a Brain (sheet 13, F1): the page is built, against the sample tree until the server's tree read is merged. */
  files: true,
  /** Dosyalar at the HQ (every Brain a root, F8): no page yet. */
  hqFiles: false,
  /** Raporlar at the HQ: no page yet (a Brain has its own). */
  hqReports: false,
};
