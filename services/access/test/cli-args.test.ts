import { describe, expect, it } from "vitest";
import { readArgs as checkArgs } from "../src/cli/engine-check.js";
import { readArgs as sortArgs } from "../src/cli/engine-sort.js";

const ID = "11111111-1111-4111-8111-111111111111";

describe.each([
  ["engine:sort", sortArgs],
  ["engine:check", checkArgs],
])("%s reads its arguments", (_name, read) => {
  it("takes the record id with no --brain (our own Brain)", () => {
    expect(read([ID])).toMatchObject({ recordId: ID, slug: undefined, at: -1 });
  });
  it("takes the record id with --no-run only", () => {
    expect(read([ID, "--no-run"]).recordId).toBe(ID);
    expect(read(["--no-run", ID]).recordId).toBe(ID);
  });
  it("takes the record id with --brain before or after it", () => {
    expect(read([ID, "--brain", "ornek"])).toMatchObject({ recordId: ID, slug: "ornek" });
    expect(read(["--brain", "ornek", ID])).toMatchObject({ recordId: ID, slug: "ornek" });
  });
  it("gives no record id when there is none", () => {
    expect(read(["--brain", "ornek"]).recordId).toBeUndefined();
    expect(read([]).recordId).toBeUndefined();
  });
});
