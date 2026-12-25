// The played server's templates, the way the service keeps them: a save is the next version.

import { type HubTemplateFile, type HubTemplates, hubTemplateBody } from "@hq/contracts";
import start from "../../../config/hub-templates.json";
import sample from "../../../packages/contracts/samples/hub/screens/ornek-ajans.json";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function playSetup(day: string) {
  const me = sample.people.ours[0] as HubTemplates["templates"][number]["by"];
  let templates: HubTemplates["templates"] = start.templates.map(({ product, stages }) => ({
    ...{ product, n: 1, file: { stages } as HubTemplateFile, by: null },
    ...{ at: "2026-12-01T09:00:00+03:00", used: [] },
  }));
  const used = [{ n: 1, customers: [{ short: "ornek-uretim", name: "Örnek Üretim" }] }];
  templates = templates.map((one) => (one.product === "newengine" ? { ...one, used } : one));

  /** `path` stands under /customers. Null: not one of these calls. */
  return (path: string, body?: string): Response | null => {
    if (path !== "/templates") return null;
    if (body === undefined) return json({ templates } satisfies HubTemplates);
    const { product, from, file } = hubTemplateBody.parse(JSON.parse(body));
    const now = templates.find((one) => one.product === product);
    if (!now) return json({ error: "not_found" }, 404);
    if (now.n !== from) return json({ error: "changed" }, 409);
    const next = { ...now, n: from + 1, file, by: me, at: `${day}T09:00:00+03:00` };
    templates = templates.map((one) => (one === now ? next : one));
    return json({ ok: true, n: next.n });
  };
}
