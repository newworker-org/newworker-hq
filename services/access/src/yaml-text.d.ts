// A .yaml file imported by the Worker is its text (the "rules" entry of wrangler.jsonc).
declare module "*.yaml" {
  const text: string;
  export default text;
}
