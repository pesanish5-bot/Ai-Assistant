import { readFileSync } from "node:fs";
import path from "node:path";

const cache = new Map<string, string>();

/**
 * The running Bakshi version (package.json next to the server's working
 * directory), or null. Lets an open HUD page notice that `bakshi:update`
 * replaced the server and reload itself.
 */
export function bakshiVersion(root = process.cwd()): string | null {
  const cached = cache.get(root);
  if (cached) return cached;
  let version: string | null = null;
  try {
    const value = JSON.parse(readFileSync(/* turbopackIgnore: true */ path.join(root, "package.json"), "utf8")) as { version?: unknown };
    version = typeof value.version === "string" && /^\d{1,4}\.\d{1,4}\.\d{1,6}$/.test(value.version) ? value.version : null;
  } catch {
    version = null;
  }
  if (version) cache.set(root, version);
  return version;
}
