import path from "node:path";

/** Resolve the private Ultron data root (state, runtime, vault parent). */
export function resolveUltronDataDir(
  environment: Record<string, string | undefined> = process.env,
  workingDirectory = process.cwd(),
): string {
  const configured = environment.ULTRON_DATA_DIR?.trim() || ".ultron";
  return path.resolve(workingDirectory, configured);
}

export function resolveUltronRuntimeDir(
  environment: Record<string, string | undefined> = process.env,
  workingDirectory = process.cwd(),
): string {
  return path.join(resolveUltronDataDir(environment, workingDirectory), "runtime");
}
