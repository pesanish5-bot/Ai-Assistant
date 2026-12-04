import path from "node:path";

/** Resolve the private Bakshi data root (state, runtime, vault parent). */
export function resolveBakshiDataDir(
  environment: Record<string, string | undefined> = process.env,
  workingDirectory = process.cwd(),
): string {
  const configured = environment.BAKSHI_DATA_DIR?.trim() || ".bakshi";
  return path.resolve(workingDirectory, configured);
}

export function resolveBakshiRuntimeDir(
  environment: Record<string, string | undefined> = process.env,
  workingDirectory = process.cwd(),
): string {
  return path.join(resolveBakshiDataDir(environment, workingDirectory), "runtime");
}
