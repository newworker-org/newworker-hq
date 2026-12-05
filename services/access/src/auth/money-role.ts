// Who may see money (docs/contracts/api.md, "Money (C10)"): newworker's own people, the roles founder and
// engineer. Any other role, and every share link, gets null in a money field.

import type { PersonRole } from "@hq/contracts";

export const seesMoney = (role: PersonRole): boolean => role === "founder" || role === "engineer";
