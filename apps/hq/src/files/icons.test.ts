import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RAW_MIMES } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { FILE_ICONS, ICON_URL, iconKind } from "./icons.js";

describe("file type icons", () => {
  it("chooses by the extension first", () => {
    const kind = (name: string, mime?: string) => iconKind({ name, mime: mime ?? null });
    expect(kind("Örnek sözleşme.PDF")).toBe("pdf");
    expect(kind("a.docx")).toBe("word");
    expect(kind("a.doc")).toBe("word");
    expect(kind("a.xlsx")).toBe("excel");
    expect(kind("a.pptx")).toBe("powerpoint");
    expect(kind("a.csv")).toBe("csv");
    expect(kind("a.png")).toBe("image");
    expect(kind("a.htm")).toBe("html");
    expect(kind("a.zip")).toBe("archive");
    expect(kind("a.txt")).toBe("text");
    // The name wins over a wrong mime.
    expect(kind("a.pdf", "application/octet-stream")).toBe("pdf");
  });

  it("falls back to the mime, then to the plain page", () => {
    const kind = (mime: string | null) => iconKind({ name: "dosya", mime });
    expect(kind("application/pdf")).toBe("pdf");
    expect(kind("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe("excel");
    expect(kind("image/webp")).toBe("image");
    expect(kind("text/html; charset=utf-8")).toBe("html");
    expect(kind("text/markdown")).toBe("text");
    expect(kind("application/octet-stream")).toBe("unknown");
    expect(kind(null)).toBe("unknown");
    expect(iconKind({ name: ".gitignore" })).toBe("unknown");
  });

  it("gives every mime the raw door serves an icon, and every kind its SVG file", () => {
    for (const mime of RAW_MIMES) expect(FILE_ICONS).toContain(iconKind({ name: "x", mime }));
    // Vite gives a small file as a data address, a larger one as a path: either way it is the theme's SVG.
    const svg = (url: string) =>
      url.startsWith("data:image/svg+xml,")
        ? decodeURIComponent(url.slice("data:image/svg+xml,".length))
        : readFileSync(join(import.meta.dirname, "icons", url.split("/").at(-1) as string), "utf8");
    for (const kind of FILE_ICONS) expect(svg(ICON_URL[kind])).toMatch(/^<svg\b/);
  });
});
