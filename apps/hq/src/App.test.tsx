import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { App } from "./App.js";

it("shows the word HQ", () => {
  expect(renderToString(<App />)).toContain("HQ");
});
