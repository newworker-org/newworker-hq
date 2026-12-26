// The address of a share link holds its token, which is a key. A log line, an error text or an
// audit line never holds it (S4 rule 13): every place that writes a path writes it through here.

/** A token as the service makes it: 32 random bytes in base64url, without padding. */
export const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * C2.2: an invitation's link holds its token too (/c/davet/<token>, /api/c/invitations/<token>): left out the same way, and so is a
 * private calendar address (/api/c/calendar/<secret>.ics).
 *
 * The path with the token left out: "/p/<token>" becomes "/p/…" and "/api/p/<token>/page"
 * becomes "/api/p/…/page". Whatever stands where a token would stand is left out, whether it has
 * the right shape or not, so a mistyped token is not written either. Other paths are unchanged.
 */
export function redactPath(path: string): string {
  return path
    .replace(/^(\/api)?\/p\/[^/]*/, (_, api: string | undefined) => `${api ?? ""}/p/…`)
    .replace(
      /^(\/c\/davet|\/api\/c\/invitations|\/api\/c\/calendar)\/[^/]+/,
      (_, at: string) => `${at}/…`,
    );
}
