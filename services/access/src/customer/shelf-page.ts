// The plain pages around a case, for us alone until group 3 gives the panel its own screens: every case there is, with
// the two ways in under each product, and what became of what was sent. No script: forms and links.

import type { Shelf } from "../data/customer/look.js";
import { type Html, html, type Part, raw, write } from "./html.js";
import { CSS, FORMS } from "./page-look.js";

const LIST = `
.cases li{display:flex;flex-wrap:wrap;justify-content:space-between;gap:0 16px;padding-block:8px;border-block-end:var(--nw-line) solid var(--nw-grey-2)}
.cases span{color:var(--nw-grey-5);font-size:14px}
pre{font:inherit;white-space:pre-wrap;margin-block:24px}
`;

const day = (d: string) => d.split("-").toReversed().join(".");

const page = (title: string, style: string, inside: Part) =>
  write(html`<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>${raw(style + CSS + FORMS + LIST)}</style></head><body><main><h1>${title}</h1>
${inside}
</main></body></html>
`);

const field = (label: string, control: Html) =>
  html`<label><span>${label}</span>${control}</label>`;

export function shelfPage(all: Shelf[], style: string): string {
  const places = all.flatMap((c) =>
    c.products.flatMap((p) => [
      html`<option value="${p.id}">${c.name}: ${p.team?.words.team ?? p.product}, yeni sürüm</option>`,
      p.cases.map((k) => html`<option value="${k.id}">${c.name}: ${k.name}</option>`),
    ]),
  );
  const start = (p: Shelf["products"][number]) =>
    p.team &&
    html`<details><summary><span>Yeni ${p.team.words.case.toLocaleLowerCase("tr")} aç</span></summary><div class="in">
<form method="post" action="/api/cases/start" enctype="multipart/form-data"><input type="hidden" name="product" value="${p.id}">
${field("Adı", html`<input name="name" required maxlength="200">`)}
${field("Web adresi", html`<input name="address" type="url" placeholder="https://">`)}
${field("İş türü", html`<select name="mode">${p.team.modes.map((m) => html`<option value="${m.key}">${m.name}</option>`)}</select>`)}
${p.team.fields.map((f) => field(f.name, html`<input name="field.${f.key}">`))}
<button>Aç</button></form></div></details>`;
  return page("Müşteri dosyaları", style, [
    all.length === 0 && html`<p class="under">Henüz müşteri yok. Önce customer.yaml yüklenir.</p>`,
    all.map((c) =>
      c.products.map(
        (p) => html`<section class="file"><h2>${c.name}, ${p.team?.words.team ?? p.product}</h2>
<p class="label">${p.team ? `Ekibin ayarı ${p.team.folder}, sürüm ${p.team.n}` : "Ekibin ayarı henüz yüklenmedi"}</p>
<ul class="cases">${p.cases.map(
          (k) =>
            html`<li><a href="/cases/${k.id}">${k.name}</a><span>${[
              p.team?.states.find((s) => s.key === k.state)?.name ?? k.state,
              k.proven !== null && `, ${k.proven} puan kanıtlı, sınır ${k.line}`,
              k.next_on !== null && `, ${day(k.next_on)}`,
            ]}</span></li>`,
        )}</ul>
${start(p)}</section>`,
      ),
    ),
    html`<section class="file"><h2>Dosya yükle</h2>
<form method="post" action="/api/cases/files" enctype="multipart/form-data">
${field("Nereye", html`<select name="to"><option value="">Müşterinin kendisi (customer.yaml)</option>${places}</select>`)}
${field("Klasörün adı", html`<input name="folder" placeholder="yalnız yeni sürüm için: 2026-12-25-1">`)}
${field("Dosyalar", html`<input name="file" type="file" multiple required>`)}
<button>Yükle</button></form></section>`,
  ]);
}

/** What became of what was sent: the lines a command would print, and where to look next. */
export const answerPage = (
  title: string,
  lines: string[],
  to: { case: string | null; run?: string },
  style: string,
) =>
  page(title, style, [
    html`<pre>${lines.join("\n")}</pre>`,
    html`<p>${to.run !== undefined && html`<a href="/cases/runs/${to.run}">Çalışmayı aç</a>, `}${to.case !== null && html`<a href="/cases/${to.case}">Dosyayı aç</a>, `}<a href="/cases">Bütün dosyalar</a></p>`,
  ]);
