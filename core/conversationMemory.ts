import { randomUUID } from "node:crypto";
import type { LanguageModelRequest } from "./llm.ts";
import type { PermissionChallenge } from "./permissions.ts";

export interface ConversationMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  source: "text" | "voice";
  timestamp: string;
  cloudEligible: boolean;
  /** Set on the answer to an approved request, so the voice speaks that answer and no other. */
  confirmationId?: string;
}

interface Session {
  messages: ConversationMessage[];
  temporaryReply?: { message: Omit<ConversationMessage, "cloudEligible"> & { temporary: true }; expiresAt: number };
  updatedAt: number;
  busy: boolean;
  pending?: { message: string; challenge: PermissionChallenge };
}

const WORD = /[\p{L}\p{M}\p{N}']+/gu;
export const INTERRUPTED_NOTE = "… [the user interrupted here and did not hear the rest]";
export const NOT_HEARD_NOTE = "[the user interrupted before hearing this reply]";

export function validateSessionId(id: string): void {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) throw new Error("Invalid conversation session id.");
}

/** Bounded working memory. The runtime stores it under local state, never in the Vault. */
export class ConversationMemory {
  private readonly sessions = new Map<string, Session>();

  private readonly clock: () => number;
  private readonly ttlMs: number;
  private readonly persist?: (sessions: Record<string, { updatedAt: number; messages: ConversationMessage[] }>) => void;

  constructor(
    clock = Date.now,
    ttlMs = 24 * 60 * 60_000,
    restored: Record<string, { updatedAt: number; messages: ConversationMessage[] }> = {},
    persist?: (sessions: Record<string, { updatedAt: number; messages: ConversationMessage[] }>) => void,
  ) {
    this.clock = clock;
    this.ttlMs = ttlMs;
    this.persist = persist;
    for (const [id, session] of Object.entries(restored)) {
      if (this.clock() - session.updatedAt > ttlMs) {
        continue;
      }
      this.sessions.set(id, { messages: session.messages, updatedAt: session.updatedAt, busy: false });
    }
  }

  private save(): void {
    if (!this.persist) return;
    const sessions: Record<string, { updatedAt: number; messages: ConversationMessage[] }> = {};
    for (const [id, session] of this.sessions) {
      if (this.clock() - session.updatedAt <= this.ttlMs) sessions[id] = { updatedAt: session.updatedAt, messages: session.messages };
    }
    this.persist(sessions);
  }

  private session(id: string): Session {
    validateSessionId(id);
    for (const [key, session] of this.sessions) {
      if (!session.busy && this.clock() - session.updatedAt > this.ttlMs) {
        this.sessions.delete(key);
      }
    }
    let session = this.sessions.get(id);
    if (!session) {
      if (this.sessions.size >= 32) {
        const oldest = [...this.sessions].filter(([, item]) => !item.busy).sort((a, b) => a[1].updatedAt - b[1].updatedAt)[0];
        if (!oldest) throw new Error("Conversation capacity reached.");
        this.sessions.delete(oldest[0]);
      }
      session = { messages: [], updatedAt: this.clock(), busy: false };
      this.sessions.set(id, session);
    }
    return session;
  }

  begin(id: string): boolean {
    const session = this.session(id);
    if (session.busy) return false;
    session.temporaryReply = undefined;
    session.busy = true;
    session.updatedAt = this.clock();
    return true;
  }

  finish(id: string): void { const session = this.session(id); session.busy = false; session.updatedAt = this.clock(); this.save(); }

  add(id: string, role: ConversationMessage["role"], text: string, source: ConversationMessage["source"], cloudEligible = false, confirmationId?: string): void {
    const session = this.session(id);
    session.messages.push({
      id: randomUUID(), role, text: text.slice(0, 12_000), source, cloudEligible, timestamp: new Date(this.clock()).toISOString(),
      ...(confirmationId ? { confirmationId } : {}),
    });
    while (session.messages.length > 24 || session.messages.reduce((total, item) => total + item.text.length, 0) > 32_000) session.messages.shift();
    session.updatedAt = this.clock();
    this.save();
  }

  /**
   * The user talked over the last spoken reply. Keep only the part they heard
   * (about as many words as `spoken` holds, cut from Bakshi's own text, so
   * nothing new can be written into the history) and mark where it stopped.
   */
  markInterrupted(id: string, spoken: string): boolean {
    const session = this.session(id);
    const last = session.messages[session.messages.length - 1];
    if (!last || last.role !== "assistant" || last.source !== "voice" || last.text.endsWith(INTERRUPTED_NOTE) || last.text.endsWith(NOT_HEARD_NOTE)) return false;
    const heardWords = spoken.match(WORD)?.length ?? 0;
    // What stands between ``` lines is shown, not read: it is not counted, and it stays.
    const boards = [...last.text.matchAll(/```[\s\S]*?(?:```|$)/g)].map(match => ({ from: match.index, to: match.index + match[0].length, text: match[0] }));
    const words = [...last.text.matchAll(WORD)].filter(match => !boards.some(board => match.index >= board.from && match.index < board.to));
    if (heardWords >= words.length) return false; // Everything was heard.
    const lastHeard = words[heardWords - 1];
    const cut = lastHeard ? lastHeard.index + lastHeard[0].length : 0;
    const shown = boards.filter(board => board.from >= cut).map(board => `${/^```[\s\S]*```$/.test(board.text) ? board.text : `${board.text}\n\`\`\``}\n`).join("");
    const heard = last.text.slice(0, cut).trim();
    last.text = `${heard}${shown ? `${heard && "\n"}${shown}` : heard && " "}${heard ? INTERRUPTED_NOTE : NOT_HEARD_NOTE}`;
    session.updatedAt = this.clock();
    this.save();
    return true;
  }

  history(id: string): LanguageModelRequest["messages"] {
    return this.session(id).messages.filter((item) => item.cloudEligible).map(({ role, text }) => ({ role, content: text }));
  }

  /** The question just answered; a call-back or a reminder may have come in after it. */
  approveForCloud(id: string, question?: string): void {
    const messages = this.session(id).messages;
    const last = messages.findLast((item) => item.role === "user");
    if (last && (last === messages.at(-1) || last.text === question?.slice(0, 12_000))) last.cloudEligible = true;
    this.save();
  }

  /** Visible to the HUD only, never added to the history that is saved or sent. */
  showTemporaryReply(id: string, text: string, source: ConversationMessage["source"], confirmationId?: string): void {
    const now = this.clock();
    this.session(id).temporaryReply = {
      message: {
        id: randomUUID(), role: "assistant", text: text.slice(0, 12_000), source, timestamp: new Date(now).toISOString(), temporary: true,
        ...(confirmationId ? { confirmationId } : {}),
      },
      expiresAt: now + 60_000,
    };
  }

  pending(id: string, value?: Session["pending"]): void { this.session(id).pending = value; }

  snapshot(id: string) {
    const session = this.session(id);
    if (session.temporaryReply && session.temporaryReply.expiresAt <= this.clock()) session.temporaryReply = undefined;
    return {
      messages: [
        ...session.messages.map(({ cloudEligible: _private, ...message }) => message),
        ...(session.temporaryReply ? [session.temporaryReply.message] : []),
      ],
      busy: session.busy,
      pending: session.pending ? { message: session.pending.message, ...session.pending.challenge } : null,
    };
  }

  clear(id: string): boolean {
    if (this.session(id).busy) return false;
    this.sessions.delete(id);
    this.save();
    return true;
  }
}
