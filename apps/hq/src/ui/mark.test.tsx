// The logo (design/README.md, "Logo"): the Frame mark of brand book 1.0, always with its yellow square.
// The old filled mark and the plain mark without the square are gone (his word, 3 Dec 3:48 PM).

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Mark } from "./bits.js";

const src = join(import.meta.dirname, "..");
const root = join(src, "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe("the mark", () => {
  it("is the Frame mark with its yellow square at 20 px and over", () => {
    const { container } = render(<Mark className="size-[22px]" />);
    expect(container.querySelector("path")?.getAttribute("d")).toBe("M14 1.25H1.25V22.75H22.75V10");
    expect(container.querySelector("path")?.getAttribute("stroke-width")).toBe("2.5");
    const square = container.querySelector("rect");
    expect(square?.getAttribute("class")).toBe("fill-yellow");
    expect([square?.getAttribute("x"), square?.getAttribute("width")]).toEqual(["16", "8"]);
  });

  it("is the brand's small mark under 20 px, still with its yellow square", () => {
    const { container } = render(<Mark className="size-[9px]" />);
    expect(container.querySelector("path")?.getAttribute("d")).toBe("M12 1.75H1.75V22.25H22.25V12");
    expect(container.querySelector("path")?.getAttribute("stroke-width")).toBe("3.5");
    const square = container.querySelector("rect");
    expect(square?.getAttribute("class")).toBe("fill-yellow");
    expect([square?.getAttribute("x"), square?.getAttribute("width")]).toEqual(["14", "10"]);
  });

  it("the old filled mark and the plain mark are gone from the app's source and its favicon", () => {
    // Tests may name the old path to prove it is gone; the source that ships may not.
    const all = [...files(src), join(root, "index.html"), ...files(join(root, "public"))].filter(
      (path) => !/\.test\.tsx?$/.test(path),
    );
    for (const path of all) {
      const text = readFileSync(path, "utf8");
      expect(text, relative(root, path)).not.toContain("M0 0H9V6H15V15H0Z");
      expect(text, relative(root, path)).not.toMatch(/<Mark\b[^>]*\bplain\b/);
    }
  });

  it("the favicon is the Frame mark with its yellow square on night", () => {
    expect(readFileSync(join(root, "index.html"), "utf8")).toContain('href="/favicon.svg"');
    const icon = readFileSync(join(root, "public", "favicon.svg"), "utf8");
    expect(icon).toContain('fill="#131312"');
    expect(icon).toContain('d="M12 1.75H1.75V22.25H22.25V12"');
    expect(icon).toContain('fill="#FFD400"');
  });
});
