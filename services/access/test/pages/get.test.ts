import { type AddressInfo, createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { dialAny } from "../../src/pages/get.js";

describe("the line to a site", () => {
  it("tries the next address when the first one doesn't answer", async () => {
    const machine = createServer((c) => c.end("ok"));
    await new Promise<void>((done) => machine.listen(0, "127.0.0.1", done));
    const line = dialAny(
      [
        { address: "::1", family: 6 },
        { address: "127.0.0.1", family: 4 },
      ],
      (machine.address() as AddressInfo).port,
    );
    const heard = await new Promise((done) => {
      line.on("data", (words) => done(String(words)));
      line.on("error", (cause) => done(cause.message));
    });
    machine.close();
    expect(heard).toBe("ok");
  });
});
