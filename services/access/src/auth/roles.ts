// Who may do which action: the one table every write route that needs a role reads (ROLES1).
// A refusal is 403 {error: "not_allowed"}, given before the data module is touched, so a refused call changes
// nothing and writes no audit line. Guests and customers are in no row: they may do none of these.
// To change who may do something, change the row here and the matching line in docs/contracts/api.md.

import type { PersonRole } from "@hq/contracts";

const FOUNDER: readonly PersonRole[] = ["founder"];
const FOUNDER_OR_ENGINEER: readonly PersonRole[] = ["founder", "engineer"];

/** The roles that may do each action. */
export const mayDo = {
  // Moves of a Brain's life (routes/archive.ts).
  archive: FOUNDER,
  unarchive: FOUNDER,
  pause: FOUNDER_OR_ENGINEER,
  resume: FOUNDER_OR_ENGINEER,
  // Acts beyond one Brain, or toward outsiders, or that spend money: founders only.
  makeBrain: FOUNDER, // POST /brains
  startResearch: FOUNDER, // POST /brains/:slug/research
  makeLink: FOUNDER, // POST /brains/:slug/links
  extendLink: FOUNDER, // POST /links/:id/extend
  setGuestCaps: FOUNDER, // PUT /brains/:slug/guest-caps (task F5.7: what a prospect's questions may spend)
  invite: FOUNDER, // POST /brains/:slug/invitations (C2.2; a Brain's Sahip invites an Üye from their own door)
  pauseWorker: FOUNDER, // POST /workers/:worker/pause
  // The danger zone's Kopyala and Yok et levels (plan 3 U2.1, plan 6 S4): founders only. Never in FACE.
  readCopies: FOUNDER, // GET /brains/:slug/copies
  makeCopy: FOUNDER, // POST /brains/:slug/copies
  readDanger: FOUNDER, // GET /brains/:slug/danger
  askDanger: FOUNDER, // POST /brains/:slug/danger
  confirmDanger: FOUNDER, // POST /brains/:slug/danger/:id/confirm (never the asker: own_request)
  cancelDanger: FOUNDER, // POST /brains/:slug/danger/:id/cancel
  resumeWorker: FOUNDER, // POST /workers/:worker/resume
  // A re-sort's preview (plan 6, S3.1): it spends money on the whole Brain. Founders only. Never in FACE.
  readResection: FOUNDER, // GET /brains/:slug/resections, GET /brains/:slug/resections/:id
  draftResection: FOUNDER, // POST /brains/:slug/resections
  previewResection: FOUNDER, // POST /brains/:slug/resections/:id/preview
  applyResection: FOUNDER, // POST /brains/:slug/resections/:id/apply (S3.2: moves facts, a copy first)
  undoResection: FOUNDER, // POST /brains/:slug/resections/:id/undo (S3.2: 30 days)
  // Everyday corrections inside one Brain: founders and engineers.
  movePhase: FOUNDER_OR_ENGINEER, // POST /brains/:slug/phase/move
  endJob: FOUNDER_OR_ENGINEER, // POST /jobs/:id/end
  retryJob: FOUNDER_OR_ENGINEER, // POST /jobs/:id/retry
  removeFile: FOUNDER_OR_ENGINEER, // POST /brains/:slug/files/:id/remove
  editCard: FOUNDER_OR_ENGINEER, // PUT /brains/:slug/card/field (contract line F5.8: Şirket kartı by hand)
  pauseTeam: FOUNDER_OR_ENGINEER, // POST /brains/:slug/teams/:team/pause (one Brain, as a Brain's pause)
  resumeTeam: FOUNDER_OR_ENGINEER, // POST /brains/:slug/teams/:team/resume
  workOnHub: FOUNDER_OR_ENGINEER, // GET /customers, GET and POST /customers/:short/hub/… (our side of a customer's hub)
  workOnCases: FOUNDER_OR_ENGINEER, // GET /cases, POST /cases/… (a customer's cases, and the runs on them)
} as const satisfies Record<string, readonly PersonRole[]>;

export type Action = keyof typeof mayDo;

export const mayMake = (role: PersonRole, action: Action): boolean => mayDo[action].includes(role);
