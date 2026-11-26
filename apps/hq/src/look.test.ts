// Rules of the look that are easy to break, checked against the source.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

const src = import.meta.dirname;
const files = readdirSync(src, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(css|tsx?|html)$/.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name))
  .filter((file) => file !== import.meta.filename);

function linesWith(pattern: RegExp): string[] {
  return files.flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line, i) => (pattern.test(line) ? [`${relative(src, file)}:${i + 1}`] : [])),
  );
}

it("never changes the case of text with CSS", () => {
  // Turkish "i" must not become "I". Labels in capitals are typed as capitals in the source.
  expect(files.length).toBeGreaterThan(10);
  expect(linesWith(/text-transform|textTransform/)).toEqual([]);
  expect(linesWith(/(?<![\w-])(uppercase|lowercase|capitalize|normal-case)(?![\w-])/)).toEqual([]);
});

it("has no radius, no shadow, no gradient and no motion", () => {
  expect(
    linesWith(
      /border-radius|box-shadow|gradient|@keyframes|(?<![\w-])(rounded|shadow|animate|transition|duration|blur)(-[\w[\]./]+)?(?![\w-])/,
    ),
  ).toEqual([]);
});

it("uses no colour outside the tokens in index.css", () => {
  const colour = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(/i;
  const outside = linesWith(colour).filter(
    (at) => !at.startsWith("index.css:") && !at.startsWith(join("test", "fixtures.ts")),
  );
  expect(outside).toEqual([]);
});
