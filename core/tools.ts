import type { Logger } from "./observability.ts";
import type { ToolActionOutcome } from "./actionLog.ts";
import {
  digestPermissionInput,
  fingerprintPermissionMessage,
  type PermissionRequest,
  type PermissionRisk,
  type PermissionService,
} from "./permissions.ts";

export interface ToolExecutionContext {
  requestId: string;
  logger: Logger;
}

export interface ToolInvocationRequest {
  requestId: string;
  message: string;
  confirmationId?: string;
  rememberPermission?: boolean;
}

export interface ToolDefinition<TInput, TOutput> {
  name: string;
  description: string;
  risk: PermissionRisk;
  permissionScope: string | ((input: TInput) => string);
  approvalSummary?: (input: TInput) => string;
  /** Overrides the registry default for tools that legitimately run long (builds, tests). */
  timeoutMs?: number;
  execute(input: TInput, context: ToolExecutionContext): Promise<TOutput>;
}

type UnknownToolDefinition = ToolDefinition<unknown, unknown>;

/** One tool execution that actually ran (permission was granted). */
export interface ToolTraceEntry {
  tool: string;
  ok: boolean;
  durationMs: number;
  projectCommand?: { project: string; command: string; exitCode: number | null; timedOut: boolean };
}

export class ToolTimeoutError extends Error {
  constructor(tool: string, timeoutMs: number) {
    super(`Tool ${tool} did not finish within ${Math.round(timeoutMs / 1000)} seconds.`);
    this.name = "ToolTimeoutError";
  }
}

const MAX_TRACED_REQUESTS = 64;

export class ToolRegistry {
  private readonly definitions = new Map<string, UnknownToolDefinition>();
  private readonly permissions: PermissionService;
  private readonly logger: Logger;
  private readonly defaultTimeoutMs: number;
  private readonly traces = new Map<string, ToolTraceEntry[]>();

  constructor(permissions: PermissionService, logger: Logger, options: { defaultTimeoutMs?: number } = {}) {
    this.permissions = permissions;
    this.logger = logger;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000;
  }

  private trace(requestId: string, entry: ToolTraceEntry): void {
    const existing = this.traces.get(requestId);
    if (existing) {
      existing.push(entry);
      return;
    }
    if (this.traces.size >= MAX_TRACED_REQUESTS) this.traces.delete(this.traces.keys().next().value!);
    this.traces.set(requestId, [entry]);
  }

  /** Tools that executed for a request, removed once read. Used for the activity journal and HUD trace. */
  takeTrace(requestId: string): ToolTraceEntry[] {
    const entries = this.traces.get(requestId) ?? [];
    this.traces.delete(requestId);
    return entries;
  }

  register<TInput, TOutput>(definition: ToolDefinition<TInput, TOutput>): void {
    if (!/^[a-z][a-z0-9_.-]*$/.test(definition.name)) {
      throw new Error(`Malformed tool name: ${definition.name}`);
    }
    if (this.definitions.has(definition.name)) {
      throw new Error(`Tool already registered: ${definition.name}`);
    }
    this.definitions.set(definition.name, definition as UnknownToolDefinition);
  }

  list(): Array<Pick<UnknownToolDefinition, "name" | "description" | "risk">> {
    return [...this.definitions.values()].map(({ name, description, risk }) => ({
      name,
      description,
      risk,
    }));
  }

  async invoke<TInput, TOutput>(
    name: string,
    input: TInput,
    invocation: ToolInvocationRequest,
  ): Promise<TOutput> {
    const definition = this.definitions.get(name) as ToolDefinition<TInput, TOutput> | undefined;
    if (!definition) throw new Error(`Unknown tool: ${name}`);

    const scope =
      typeof definition.permissionScope === "function"
        ? definition.permissionScope(input)
        : definition.permissionScope;
    const permission: PermissionRequest = {
      scope,
      toolName: definition.name,
      description: definition.description,
      risk: definition.risk,
      inputDigest: digestPermissionInput(input),
      requestFingerprint: fingerprintPermissionMessage(invocation.message),
      ...(definition.approvalSummary ? { approvalSummary: definition.approvalSummary(input) } : {}),
    };

    const recordOutcome = await this.permissions.require(
      permission,
      invocation.confirmationId
        ? { id: invocation.confirmationId, remember: invocation.rememberPermission === true }
        : undefined,
    );

    const startedAt = performance.now();
    this.logger.log("info", "tool.started", {
      requestId: invocation.requestId,
      tool: name,
      risk: definition.risk,
    });
    const timeoutMs = definition.timeoutMs ?? this.defaultTimeoutMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let outcome: ToolActionOutcome = { outcome: "failed", reason: "tool_failed" };
    try {
      // A hung tool must not hold the conversation open forever. Tools that
      // start subprocesses also enforce their own tighter limits and clean up.
      const output = await Promise.race([
        definition.execute(input, { requestId: invocation.requestId, logger: this.logger }),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new ToolTimeoutError(name, timeoutMs)), timeoutMs);
        }),
      ]);
      const durationMs = Math.round(performance.now() - startedAt);
      const ok = !(output && typeof output === "object" && "succeeded" in output && output.succeeded === false);
      outcome = ok ? { outcome: "done", reason: "completed" } : { outcome: "failed", reason: "tool_failed" };
      const trace: ToolTraceEntry = { tool: name, ok, durationMs };
      if (name === "dev.project.run" && output && typeof output === "object"
        && "projectId" in output && typeof output.projectId === "string" && /^[a-z][a-z0-9_-]{0,39}$/.test(output.projectId)
        && "command" in output && typeof output.command === "string" && /^[a-z][a-z0-9_-]{0,23}$/.test(output.command)
        && "exitCode" in output && (output.exitCode === null || (typeof output.exitCode === "number" && Number.isInteger(output.exitCode)))
        && "timedOut" in output && typeof output.timedOut === "boolean") {
        trace.projectCommand = { project: output.projectId, command: output.command, exitCode: output.exitCode, timedOut: output.timedOut };
      }
      this.trace(invocation.requestId, trace);
      this.logger.log(ok ? "info" : "warn", ok ? "tool.completed" : "tool.failed", { requestId: invocation.requestId, tool: name, durationMs });
      return output;
    } catch (error) {
      outcome = error instanceof Error && error.name === "AbortError"
        ? { outcome: "cancelled", reason: "tool_aborted" }
        : { outcome: "failed", reason: error instanceof ToolTimeoutError ? "tool_timeout" : "tool_failed" };
      const durationMs = Math.round(performance.now() - startedAt);
      this.trace(invocation.requestId, { tool: name, ok: false, durationMs });
      this.logger.log("error", "tool.failed", {
        requestId: invocation.requestId,
        tool: name,
        durationMs,
        timedOut: error instanceof ToolTimeoutError,
        error: error instanceof Error ? error.message : "Unknown tool failure",
      });
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      try {
        await recordOutcome?.(outcome);
      } catch {
        this.logger.log("error", "action_log.append_failed", { tool: name });
      }
    }
  }
}
