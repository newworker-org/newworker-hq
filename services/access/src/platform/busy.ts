// Whether a job runs or waits, for the Worker that owns the test copy's container (infra/test/keep.ts): it asks before it
// lets the container sleep. On a port of its own, which that Worker never hands a visitor to, so it needs no sign-in, and
// it says one word: {"busy": true}. Node only.

import { createServer, type Server } from "node:http";

export function busyServer(
  port: number,
  due: () => Promise<{ loop: boolean }>,
  log: (line: string) => void,
): Server {
  const server = createServer((_request, response) => {
    due().then(
      ({ loop }) => {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ busy: loop }));
      },
      (cause: unknown) => {
        // No answer is better than a wrong one: the Worker counts it, and stops a container that stays silent.
        log(`busy: the database did not answer (${cause instanceof Error ? cause.name : "error"})`);
        response.statusCode = 503;
        response.end();
      },
    );
  });
  return server.listen(port);
}
