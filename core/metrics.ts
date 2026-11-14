import type { ToolTraceEntry } from "./tools.ts";

/** Timing and outcome of one handled request. Contains no message text. */
export interface TurnMetric {
  requestId: string;
  at: string;
  source: "text" | "voice";
  /** Skill or workflow that handled the turn. */
  route: string;
  status: "ok" | "error" | "confirmation_required" | "unsupported";
  totalMs: number;
  /** Request received → first streamed text, for streamed conversation turns. */
  firstTokenMs?: number;
  streamed: boolean;
  /** Provider and model that actually answered, after any fallback. */
  provider?: string;
  model?: string;
  tools: ToolTraceEntry[];
}

export interface MetricsSummary {
  turns: number;
  errors: number;
  medianTotalMs: number | null;
  p95TotalMs: number | null;
  medianFirstTokenMs: number | null;
  toolCalls: number;
  toolFailures: number;
}

function percentile(values: number[], fraction: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))];
}

/** Bounded in-memory record of recent turns for the HUD and diagnostics. */
export class TurnMetrics {
  private readonly capacity: number;
  private readonly ring: TurnMetric[] = [];

  constructor(capacity = 100) {
    this.capacity = Math.max(1, capacity);
  }

  record(metric: TurnMetric): void {
    this.ring.push(metric);
    if (this.ring.length > this.capacity) this.ring.shift();
  }

  recent(limit = 20): TurnMetric[] {
    return this.ring.slice(-Math.max(1, limit)).reverse();
  }

  latest(): TurnMetric | null {
    return this.ring.at(-1) ?? null;
  }

  summary(): MetricsSummary {
    const conversational = this.ring.filter((metric) => metric.route === "conversation");
    const firstTokens = conversational.flatMap((metric) => metric.firstTokenMs === undefined ? [] : [metric.firstTokenMs]);
    const tools = this.ring.flatMap((metric) => metric.tools);
    return {
      turns: this.ring.length,
      errors: this.ring.filter((metric) => metric.status === "error").length,
      medianTotalMs: percentile(conversational.map((metric) => metric.totalMs), 0.5),
      p95TotalMs: percentile(conversational.map((metric) => metric.totalMs), 0.95),
      medianFirstTokenMs: percentile(firstTokens, 0.5),
      toolCalls: tools.length,
      toolFailures: tools.filter((tool) => !tool.ok).length,
    };
  }
}
