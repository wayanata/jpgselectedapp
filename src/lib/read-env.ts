/**
 * Read `process.env` at call time. Next/Webpack can inline `process.env.KEY` from the **build**
 * host's environment, which breaks Cloudflare when compile has secrets but page-data workers do not.
 * A computed key on `globalThis.process.env` is never inlined. No `new Function` here: Cloudflare
 * Workers reject runtime code generation ("EvalError: Code generation from strings disallowed").
 */
export function readProcessEnv(name: string): string | undefined {
  const env = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env;
  const v = env?.[name];
  return typeof v === "string" ? v : undefined;
}
