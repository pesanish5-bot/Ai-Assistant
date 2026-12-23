/** The live picture of Bakshi's own browser, taken from agent-browser's loopback stream. */
export interface ViewFrame { seq: number; jpeg: Buffer; host: string; width: number; height: number }
export type ViewInput = { action: "click"; x: number; y: number } | { action: "scroll"; x: number; y: number; deltaY: number };
export type ViewSocket = Pick<WebSocket, "send" | "close" | "readyState" | "onopen" | "onmessage" | "onclose" | "onerror">;

const MAX_FRAME_CHARS = 8_000_000;

/** Positions are fractions of the picture, so the HUD never needs the browser's real size. */
export function parseViewInput(value: unknown): ViewInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { action, x, y, deltaY, ...rest } = value as Record<string, unknown>;
  const fraction = (n: unknown): n is number => typeof n === "number" && n >= 0 && n <= 1;
  if (Object.keys(rest).length || !fraction(x) || !fraction(y)) return null;
  if (action === "click" && deltaY === undefined) return { action, x, y };
  if (action === "scroll" && typeof deltaY === "number" && Math.abs(deltaY) <= 5_000) return { action, x, y, deltaY };
  return null;
}

export class BrowserView {
  private readonly socket: ViewSocket;
  private seq: number;
  private frame?: ViewFrame;
  private host = "";
  private unacked?: number;
  private readonly waiting = new Set<() => void>();
  closed = false;

  constructor(port: number, seq = 0, connect: (url: string) => ViewSocket = url => new WebSocket(url)) {
    this.seq = seq;
    // With "ack" the browser sends the next picture only after next() asks for it: no viewer, no work.
    this.socket = connect(`ws://127.0.0.1:${port}/?pacing=ack&maxFps=10`);
    this.socket.onmessage = event => this.receive(event.data);
    this.socket.onclose = this.socket.onerror = () => { this.closed = true; this.wake(); };
  }

  get lastSeq(): number { return this.seq; }
  get hasPicture(): boolean { return this.frame !== undefined; }

  private wake(): void {
    for (const resume of [...this.waiting]) resume();
  }

  private receive(raw: unknown): void {
    if (typeof raw !== "string" || raw.length > MAX_FRAME_CHARS) return;
    let message: { type?: unknown; seq?: unknown; data?: unknown; metadata?: { deviceWidth?: unknown; deviceHeight?: unknown }; tabs?: unknown };
    try { message = JSON.parse(raw) as typeof message; } catch { return; }
    if (message.type === "tabs" && Array.isArray(message.tabs)) {
      const active = (message.tabs as { active?: unknown; url?: unknown }[]).find(tab => tab?.active === true);
      try { this.host = new URL(String(active?.url)).hostname; } catch { this.host = ""; }
      if (this.frame) this.frame = { ...this.frame, host: this.host };
    }
    const { deviceWidth: width, deviceHeight: height } = message.metadata ?? {};
    if (message.type !== "frame" || typeof message.seq !== "number" || typeof message.data !== "string"
      || typeof width !== "number" || typeof height !== "number") return;
    this.unacked = message.seq;
    this.frame = { seq: ++this.seq, jpeg: Buffer.from(message.data, "base64"), host: this.host, width, height };
    this.wake();
  }

  /** The first picture newer than `after`, or null when nothing changed in time. */
  async next(after: number, signal: AbortSignal, waitMs = 8_000): Promise<ViewFrame | null> {
    if (this.frame && this.frame.seq > after) return this.frame;
    if (this.unacked !== undefined && this.socket.readyState === 1) {
      this.socket.send(JSON.stringify({ type: "ack", seq: this.unacked }));
      this.unacked = undefined;
    }
    if (!this.closed && !signal.aborted) {
      await new Promise<void>(resolve => {
        const done = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", done);
          this.waiting.delete(done);
          resolve();
        };
        const timer = setTimeout(done, waitMs);
        signal.addEventListener("abort", done, { once: true });
        this.waiting.add(done);
      });
    }
    return this.frame && this.frame.seq > after ? this.frame : null;
  }

  send(input: ViewInput): boolean {
    if (!this.frame || this.closed || this.socket.readyState !== 1) return false;
    const at = { x: Math.round(input.x * this.frame.width), y: Math.round(input.y * this.frame.height) };
    const mouse = (eventType: string, more: object = {}) => this.socket.send(JSON.stringify({ type: "input_mouse", eventType, ...at, ...more }));
    if (input.action === "scroll") mouse("mouseWheel", { deltaX: 0, deltaY: input.deltaY });
    else {
      mouse("mouseMoved");
      mouse("mousePressed", { button: "left", clickCount: 1 });
      mouse("mouseReleased", { button: "left", clickCount: 1 });
    }
    return true;
  }

  close(): void {
    this.closed = true;
    this.wake();
    try { this.socket.close(); } catch { /* Already gone. */ }
  }
}
