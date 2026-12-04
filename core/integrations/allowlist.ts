import { readFile } from "node:fs/promises";
import path from "node:path";

export interface AllowlistedApp {
  id: string;
  label: string;
  path: string;
  processName: string;
  /** When true, the app may be launched with an allowlisted project folder as its only argument. */
  acceptsProjectPath?: boolean;
}

/**
 * A project folder Bakshi may inspect, plus the exact commands it may run
 * there. Commands are fixed argument vectors written by the user; the model can
 * only choose a project id and a command name, never the command text.
 */
export interface AllowlistedProject {
  id: string;
  label: string;
  path: string;
  commands: Record<string, string[]>;
}

export interface AllowlistedAndroidPackage {
  id: string;
  label: string;
  package: string;
}

export type MediaProvider = "youtube" | "spotify";

export interface ComputerAllowlist {
  apps: AllowlistedApp[];
  mediaProviders: MediaProvider[];
  androidPackages: AllowlistedAndroidPackage[];
  projects: AllowlistedProject[];
}

const EMPTY: ComputerAllowlist = { apps: [], mediaProviders: ["youtube", "spotify"], androidPackages: [], projects: [] };

const APP_ID = /^[a-z][a-z0-9_-]{0,39}$/;
const PROCESS_NAME = /^[A-Za-z0-9._-]{1,80}$/;
const PACKAGE_NAME = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
const COMMAND_NAME = /^[a-z][a-z0-9_-]{0,23}$/;

/** Build and test launchers only. Shells and interpreters with inline code are deliberately absent. */
export const PROJECT_COMMAND_EXECUTABLES: ReadonlySet<string> = new Set([
  "npm", "npx", "pnpm", "yarn", "bun", "node", "tsc",
  "python", "py", "pytest", "uv", "poetry",
  "cargo", "go", "dotnet", "mvn", "gradle", "make", "git",
]);

/**
 * Arguments are passed through `cmd.exe` on Windows (required to start `.cmd`
 * launchers such as npm), so anything the shell could interpret is rejected.
 */
const SAFE_COMMAND_ARGUMENT = /^[A-Za-z0-9_@.:=\/\\+,-]{1,200}$/;

/** Flags that turn a build tool into an arbitrary code runner. */
const INLINE_CODE_FLAGS = new Set(["-c", "-e", "--eval", "-p", "--print", "-m", "exec", "dlx", "x"]);

function isAbsoluteWindowsExe(filePath: string): boolean {
  return /^[A-Za-z]:\\/.test(filePath) && /\.(exe|bat|cmd)$/i.test(filePath) && !filePath.includes("..");
}

function isAbsoluteWindowsDirectory(directory: string): boolean {
  return /^[A-Za-z]:\\[^<>"|?*\r\n]{1,240}$/.test(directory) && !directory.split(/[\\/]/).includes("..");
}

/** Validate one fixed command vector from the allowlist. Returns null when it is not acceptable. */
export function parseProjectCommand(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 12) return null;
  if (!value.every((item): item is string => typeof item === "string")) return null;
  const [executable, ...args] = value;
  if (!PROJECT_COMMAND_EXECUTABLES.has(executable)) return null;
  if (!args.every((arg) => SAFE_COMMAND_ARGUMENT.test(arg))) return null;
  // `python -m pytest` is the one module form needed for tests; other inline-code flags stay blocked.
  const pythonModule = (executable === "python" || executable === "py") && args[0] === "-m" && args[1] === "pytest";
  if (!pythonModule && args.some((arg) => INLINE_CODE_FLAGS.has(arg))) return null;
  return [executable, ...args];
}

/** Parse and validate the user-edited allowlist document. Fail closed on malformed entries. */
export function parseComputerAllowlist(value: unknown): ComputerAllowlist {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...EMPTY };
  const record = value as Record<string, unknown>;
  const apps: AllowlistedApp[] = [];
  if (Array.isArray(record.apps)) {
    for (const item of record.apps.slice(0, 40)) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const app = item as Record<string, unknown>;
      const id = typeof app.id === "string" ? app.id.trim() : "";
      const label = typeof app.label === "string" ? app.label.trim().slice(0, 80) : "";
      const exePath = typeof app.path === "string" ? app.path.trim() : "";
      const processName = typeof app.processName === "string" ? app.processName.trim() : "";
      if (!APP_ID.test(id) || !label || !isAbsoluteWindowsExe(exePath) || !PROCESS_NAME.test(processName)) continue;
      apps.push({ id, label, path: exePath, processName, ...(app.acceptsProjectPath === true ? { acceptsProjectPath: true } : {}) });
    }
  }

  const projects: AllowlistedProject[] = [];
  if (Array.isArray(record.projects)) {
    for (const item of record.projects.slice(0, 20)) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const project = item as Record<string, unknown>;
      const id = typeof project.id === "string" ? project.id.trim() : "";
      const label = typeof project.label === "string" ? project.label.trim().slice(0, 80) : "";
      const directory = typeof project.path === "string" ? project.path.trim().replace(/[\\/]+$/, "") : "";
      if (!APP_ID.test(id) || !label || !isAbsoluteWindowsDirectory(directory)) continue;
      const commands: Record<string, string[]> = {};
      if (project.commands && typeof project.commands === "object" && !Array.isArray(project.commands)) {
        for (const [name, value] of Object.entries(project.commands as Record<string, unknown>).slice(0, 12)) {
          const command = parseProjectCommand(value);
          if (COMMAND_NAME.test(name) && command) commands[name] = command;
        }
      }
      projects.push({ id, label, path: directory, commands });
    }
  }

  const mediaProviders: MediaProvider[] = [];
  if (Array.isArray(record.mediaProviders)) {
    for (const item of record.mediaProviders) {
      if (item === "youtube" || item === "spotify") mediaProviders.push(item);
    }
  }
  const uniqueProviders = [...new Set(mediaProviders.length ? mediaProviders : EMPTY.mediaProviders)];

  const androidPackages: AllowlistedAndroidPackage[] = [];
  if (Array.isArray(record.androidPackages)) {
    for (const item of record.androidPackages.slice(0, 40)) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const pkg = item as Record<string, unknown>;
      const id = typeof pkg.id === "string" ? pkg.id.trim() : "";
      const label = typeof pkg.label === "string" ? pkg.label.trim().slice(0, 80) : "";
      const packageName = typeof pkg.package === "string" ? pkg.package.trim() : "";
      if (!APP_ID.test(id) || !label || !PACKAGE_NAME.test(packageName)) continue;
      androidPackages.push({ id, label, package: packageName });
    }
  }

  return { apps, mediaProviders: uniqueProviders, androidPackages, projects };
}

export async function loadComputerAllowlist(dataDir: string): Promise<ComputerAllowlist> {
  const filePath = path.join(dataDir, "config", "computer-allowlist.json");
  try {
    // PowerShell and Notepad commonly save JSON with a byte-order mark.
    const raw = (await readFile(filePath, "utf8")).replace(/^\uFEFF/, "");
    return parseComputerAllowlist(JSON.parse(raw) as unknown);
  } catch {
    return { ...EMPTY, mediaProviders: [...EMPTY.mediaProviders], projects: [] };
  }
}

export function resolveAllowlistedProject(allowlist: ComputerAllowlist, projectId: string): AllowlistedProject {
  const project = allowlist.projects.find((item) => item.id === projectId);
  if (!project) {
    throw new Error(`Project "${projectId}" is not on the computer allowlist. Edit .bakshi/config/computer-allowlist.json.`);
  }
  return project;
}

export function resolveAllowlistedApp(allowlist: ComputerAllowlist, appId: string): AllowlistedApp {
  const app = allowlist.apps.find((item) => item.id === appId);
  if (!app) throw new Error(`App "${appId}" is not on the computer allowlist. Edit .bakshi/config/computer-allowlist.json.`);
  return app;
}

export function resolveAndroidPackage(
  allowlist: ComputerAllowlist,
  packageId: string,
): AllowlistedAndroidPackage {
  const entry = allowlist.androidPackages.find((item) => item.id === packageId);
  if (!entry) {
    throw new Error(`Android package "${packageId}" is not on the allowlist. Edit .bakshi/config/computer-allowlist.json.`);
  }
  return entry;
}
