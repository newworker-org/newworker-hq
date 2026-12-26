// The one thing entry.ts takes from Cloudflare's own module. Its whole types would change what fetch and Request are for
// every file here.
declare module "cloudflare:workers" {
  export class WorkerEntrypoint<Env> {
    protected readonly env: Env;
    fetch(request: Request): Promise<Response>;
  }
}
