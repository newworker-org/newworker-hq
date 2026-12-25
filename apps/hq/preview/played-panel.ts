// The Panel in the preview: what the service answers a person whose company's Brain has read nothing yet, as `pnpm demo`
// gives it (panel.json). It only reads. A question or another act has no answer here.

import panel from "./panel.json" with { type: "json" };

const NAME = "Örnek Ajans";
const answer = (text: string, status = 200) =>
  new Response(text, { status, headers: { "content-type": "application/json" } });

/** Answers the Panel's calls for this company. `path`: under /api/c. */
export function playPanel(company: string) {
  const all = panel as Record<string, unknown>;
  return async (path: string, body?: string) => {
    await new Promise((resolve) => setTimeout(resolve, 120));
    const found = body === undefined ? all[path.split("?")[0] ?? ""] : undefined;
    return found === undefined
      ? answer(JSON.stringify({ error: "not_found" }), 404)
      : answer(JSON.stringify(found).replaceAll(NAME, company));
  };
}
