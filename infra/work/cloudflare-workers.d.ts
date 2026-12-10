// The one part of the Workers runtime module that host.ts uses. The repository carries no
// Workers types package; wrangler supplies the real module when it builds the Worker.
declare module "cloudflare:workers" {
  export abstract class WorkerEntrypoint<Env = unknown> {
    protected readonly ctx: unknown;
    protected readonly env: Env;
    constructor(ctx: unknown, env: Env);
    fetch?(request: Request): Response | Promise<Response>;
  }
}
