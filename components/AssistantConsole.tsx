"use client";

import { FormEvent, type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { faceController } from "@/interaction/face/faceController";
import type { FaceState } from "@/lib/faceState";
import {
  deviceAuthHeaders,
  isLikelyRemoteHud,
  readStoredDeviceToken,
  storeDeviceToken,
} from "@/lib/deviceToken";
import { brainPrivacy } from "@/lib/brainPrivacy";
import { STARTS_COACH } from "@/lib/codeBoard";
import { APPROVAL_EVENT, DRAFT_EVENT, GESTURE_EVENT, type HudGesture, OPEN_CODE_EVENT, OPEN_PDF_EVENT, sendGesture, WRITE_RESOLVED_EVENT } from "@/lib/hudEvents";
import { shouldHandleHudShortcut } from "@/interaction/gesture/keyboardControls";
import s from "./hud/Hud.module.css";
import StudyFiles from "./hud/StudyFiles";
import DiffView from "./hud/DiffView";
import ScreenPreview from "./hud/ScreenPreview";
import { isSafeScreenPreview } from "./hud/screenPreviewCheck";
import WindowTextPreview from "./hud/WindowTextPreview";
import { isSafeWindowTextPreview } from "./hud/windowTextPreviewCheck";
import UiActionPreview from "./hud/UiActionPreview";
import { isSafeUiActionPreview } from "./hud/uiActionPreviewCheck";
import ClipboardPreview from "./hud/ClipboardPreview";
import { isSafeClipboardPreview } from "./hud/clipboardPreviewCheck";
import Drawing from "./drawing/Drawing";
import { withoutDrawings } from "../core/drawing.ts";
import { markdown } from "../core/studyPage.ts";
import { depths } from "../lib/dive.ts";
import type { PermissionPreview } from "../core/permissions";

interface ConsoleMessage {
  id: string | number;
  role: "user" | "assistant";
  text: string;
  source?: "text" | "voice";
  timestamp?: string;
  temporary?: true;
}

interface PendingConfirmation {
  id: string;
  message: string;
  description: string;
  risk: string;
  scope: string;
  preview?: Readonly<PermissionPreview>;
}

interface StoredGrant {
  scope: string;
  grantedAt: string;
}

interface VaultListEntry {
  id: string;
  kind: string;
  title: string;
  summary: string;
  content?: string;
}

type ApiResponse =
  | { status: "ok"; human: string }
  | { status: "unsupported"; human: string }
  | { status: "error"; human: string }
  | {
      status: "confirmation_required";
      confirmation: { id: string; description: string; risk: string; scope: string; preview?: Readonly<PermissionPreview> };
    };

const STARTER =
  'Start with add task, done task, add project Name: goal, block project Name: blocker, project status, add inbox, or remember that. VAULT lists saved pages. ACCESS revokes remembered permissions.';

// Keep these examples aligned with docs/USER_GUIDE.md.
const COMMAND_EXAMPLES = [
  { title: "Talk", phrase: "Bakshi, what time is it?", note: "Turn Voice On and wait for readiness, or type the same question." },
  { title: "Learn it yourself", phrase: "Let me teach it back. / Show me my old mistakes. / Exam morning.", note: "You explain and Bakshi asks. Say “stop” to end it." },
  { title: "Everyday", phrase: "Help me decide. / Rehearse my interview. / Empty my head. / Show my path.", note: "He asks, you decide. Say “stop” to end it." },
  { title: "Kept for later", phrase: "Letter to future me. / Sleep on it. / Take the day off.", note: "Letters and kept messages stay on this PC; no AI gets them." },
  { title: "Hands", phrase: "Press G to turn the camera on.", note: "An open hand stops Bakshi, a swipe turns the page (arrow keys do too). In the chat, a pinch pulled down asks for more help (H), pushed up means you do it alone (A)." },
  { title: "Timers and reminders", phrase: "Set a timer for twenty seconds.", note: "Today shows your next reminder; Voice Off silences spoken alerts." },
  { title: "Apps and projects", phrase: "Open Notepad. / Run the tests for my project.", note: "Only configured apps, projects, and commands are available. Check any approval and the reported result." },
  { title: "Screen", phrase: "What's on my screen?", note: "Review one screenshot; approving sends it to Gemini." },
  { title: "Window text", phrase: "Read the error in my Notepad window.", note: "Review visible text from one approved window, password fields excluded." },
  { title: "Click or type", phrase: "Click Bold in Notepad. / Type hello into the search field in VS Code.", note: "Review the exact control and action. Bakshi only types into an empty field." },
  { title: "Clipboard", phrase: "Explain the text I copied.", note: "Review one clipboard excerpt before sharing; the temporary reply is not saved." },
  { title: "Voice settings", phrase: "Answer me in Hindi, in Devanagari.", note: "Use the Voice panel to change voice, speed, or how long Bakshi waits before replying." },
  { title: "Stop and Quiet Mode", phrase: "Quiet mode on.", note: "Stop or Esc interrupts speech. Quiet Mode pauses wake and claps; text and Alt+Space with Voice On still work." },
] as const;

interface ConversationSnapshot {
  messages: ConsoleMessage[];
  /** How many older messages the PC still has. */
  earlier: number;
  busy: boolean;
  brain: { configured: boolean; provider?: string };
  pending: (PendingConfirmation & { expiresAt: string }) | null;
}

/** What Bakshi writes between ``` lines is his board: shown, not read aloud. ```draw is a drawing, ```show a written part. */
function withBoard(text: string) {
  const kinds = [...text.matchAll(/```([a-z]*)/gi)].map(([, kind]) => kind);
  const parts = text.split(/\s*```[a-z]*(?:\n|$)|\s*```\s*/i);
  return parts.map((part, i) => i % 2 === 0 ? withPdf(part) : kinds[i - 1] === "draw" ? <Drawing key={i} source={part} growing={i === parts.length - 1} />
    : kinds[i - 1] === "show" ? <div key={i} className={s.shown}>{withPdf(part)}</div> : <span key={i} className={s.board}>
    {part.replace(/^\n+|\s+$/g, "").split("\n").map((line, n) => <span key={n} data-row={/\S {2,}\S/.test(line) || undefined}>{line}{"\n"}</span>)}
  </span>);
}

/** "[pdf:…]" in a message is a PDF he made. */
function withPdf(text: string) {
  return text.split(/\s*\[pdf:([a-f0-9]{8})\]/).map((part, i) => i % 2
    ? <button key={i} type="button" className={s.openPdf} onClick={() => window.dispatchEvent(new CustomEvent(OPEN_PDF_EVENT, { detail: { id: part } }))}>Open the PDF</button>
    // markdown() escapes everything in the text; only its own tags come out.
    : part.trim() && <div key={i} className={s.written} dangerouslySetInnerHTML={{ __html: markdown(part) }} />);
}

function when(timestamp: string) {
  const at = new Date(timestamp);
  const time = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === new Date().toDateString() ? time : `${at.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}

export default function AssistantConsole() {
  const [messages, setMessages] = useState<ConsoleMessage[]>([
    { id: 0, role: "assistant", text: STARTER },
  ]);
  const [total, setTotal] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [found, setFound] = useState<ConsoleMessage[] | null>(null);
  const atEnd = useRef(true);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [provider, setProvider] = useState<string>();
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState<string | number | null>(null);
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const [grantsOpen, setGrantsOpen] = useState(false);
  const [grants, setGrants] = useState<StoredGrant[]>([]);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  /** How many depths of the newest answer are open. A chat that was there before is shown whole. */
  const [dive, setDive] = useState<{ asked?: string; open: number }>({ open: Infinity });
  const [vaultEntries, setVaultEntries] = useState<VaultListEntry[]>([]);
  const [vaultDetail, setVaultDetail] = useState("");
  const [remoteGate, setRemoteGate] = useState(false);
  const [deviceTokenDraft, setDeviceTokenDraft] = useState("");
  const nextId = useRef(1);
  const errorTimer = useRef<number | null>(null);
  const messagesEnd = useRef<HTMLLIElement | null>(null);
  const depthNow = useRef<HTMLDivElement | null>(null);
  const helpButton = useRef<HTMLButtonElement | null>(null);
  const helpPanel = useRef<HTMLElement | null>(null);
  const working = busy || remoteBusy;
  const asked = messages.findLast(({ role }) => role === "user");
  if (asked && asked.text !== dive.asked) setDive({ asked: asked.text, open: dive.asked === undefined ? Infinity : 1 });
  const newest = messages[messages.length - 1];
  // A spoken question is answered aloud while the page is read: that page stays whole.
  const parts = newest?.role === "assistant" && asked && asked.source !== "voice" ? depths(newest.text, !working) : [];
  const deeper = parts.length > dive.open;
  const diving = parts.length > 1 && dive.open !== Infinity;

  useEffect(() => {
    if (dive.open > 1) depthNow.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [dive.open]);

  function surface() {
    setDive({ ...dive, open: Infinity });
    if (asked) document.getElementById(`message-${asked.id}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  useEffect(() => {
    if (helpOpen) helpPanel.current?.focus();
  }, [helpOpen]);

  function closeHelp() {
    setHelpOpen(false);
    helpButton.current?.focus();
  }

  function handleHelpEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape" && helpOpen && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      event.stopPropagation();
      closeHelp();
    }
  }

  const applySnapshot = useCallback((snapshot: ConversationSnapshot) => {
    // The PC sends the newest part; what was already on screen above it stays there.
    setMessages((current) => {
      const start = current.findIndex((item) => item.id === snapshot.messages[0]?.id);
      return [{ id: 0, role: "assistant", text: STARTER }, ...current.slice(1, Math.max(start, 1)).filter(({ id }) => typeof id === "string"), ...snapshot.messages];
    });
    setTotal(snapshot.earlier + snapshot.messages.length);
    setRemoteBusy(snapshot.busy);
    setConfigured(snapshot.brain.configured);
    setProvider(snapshot.brain.provider);
    setPending(snapshot.pending && Date.parse(snapshot.pending.expiresAt) > Date.now() ? snapshot.pending : null);
  }, []);

  const loadGrants = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch("/api/permissions", {
      cache: "no-store",
      signal,
      headers: deviceAuthHeaders(),
    });
    if (!response.ok) throw new Error("Permissions unavailable");
    const body = await response.json() as { grants?: StoredGrant[] };
    setGrants(Array.isArray(body.grants) ? body.grants : []);
  }, []);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch("/api/conversation", {
      cache: "no-store",
      signal,
      headers: deviceAuthHeaders(),
    });
    if (!response.ok) throw new Error("Conversation unavailable");
    const snapshot = await response.json() as ConversationSnapshot;
    applySnapshot(snapshot);
  }, [applySnapshot]);

  useEffect(() => {
    setRemoteGate(isLikelyRemoteHud() && !readStoredDeviceToken());
  }, []);

  useEffect(() => {
    faceController.setState("idle");
    if (remoteGate) return;
    let disposed = false;
    let active: AbortController | null = null;
    let buffer = "";

    const connect = async () => {
      while (!disposed) {
        const controller = new AbortController();
        active = controller;
        try {
          const response = await fetch("/api/hud-stream?sessionId=local", {
            cache: "no-store",
            headers: { ...deviceAuthHeaders(), Accept: "text/event-stream" },
            signal: controller.signal,
          });
          if (!response.ok || !response.body) {
            if (!disposed) {
              try { await refresh(AbortSignal.timeout(2_000)); } catch { /* retry via stream */ }
              await new Promise((resolve) => window.setTimeout(resolve, 1_000));
            }
            continue;
          }
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          buffer = "";
          while (!disposed) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let split = buffer.indexOf("\n\n");
            while (split >= 0) {
              const raw = buffer.slice(0, split);
              buffer = buffer.slice(split + 2);
              const lines = raw.split("\n");
              let eventName = "message";
              const dataLines: string[] = [];
              for (const line of lines) {
                if (line.startsWith("event:")) eventName = line.slice(6).trim();
                if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
              }
              if (eventName === "conversation" && dataLines.length) {
                try {
                  const snapshot = JSON.parse(dataLines.join("\n")) as ConversationSnapshot;
                  if (!disposed) applySnapshot(snapshot);
                } catch { /* ignore malformed frames */ }
              }
              split = buffer.indexOf("\n\n");
            }
          }
        } catch {
          // Reconnect after transient HUD stream failures.
        } finally {
          if (active === controller) active = null;
        }
        if (!disposed) await new Promise((resolve) => window.setTimeout(resolve, 800));
      }
    };

    void connect();
    return () => {
      disposed = true;
      active?.abort();
      if (errorTimer.current !== null) window.clearTimeout(errorTimer.current);
    };
  }, [applySnapshot, refresh, remoteGate]);

  // Tell the stage under the orb when an approval is waiting.
  const hasPending = pending !== null;
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(APPROVAL_EVENT, { detail: { pending: hasPending } }));
  }, [hasPending]);

  // "Coach me while I code", typed or spoken, opens the editor; an old one in the history does not.
  const lastSaid = messages.findLast(({ role }) => role === "user");
  const coach = lastSaid && STARTS_COACH.test(lastSaid.text) && Date.now() - Date.parse(lastSaid.timestamp ?? "") < 60_000 ? lastSaid.timestamp : "";
  useEffect(() => { if (coach) window.dispatchEvent(new Event(OPEN_CODE_EVENT)); }, [coach]);

  const lastId = messages[messages.length - 1]?.id;
  // Whoever scrolled up to read is left there; a new message does not pull them down.
  useEffect(() => {
    const draft = (event: Event) => { setInput((event as CustomEvent<{ text: string }>).detail.text); document.getElementById("bakshi-command")?.focus(); };
    window.addEventListener(DRAFT_EVENT, draft);
    return () => window.removeEventListener(DRAFT_EVENT, draft);
  }, []);
  // In the chat the newest question stands at the top like a title; elsewhere the end of the answer shows.
  const placed = useRef<string | undefined>(undefined);
  const place = useRef(() => {});
  place.current = () => {
    if (!atEnd.current) return;
    const title = messagesEnd.current?.closest('[data-view="chat"]') && asked && document.getElementById(`message-${asked.id}`);
    if (!title) {
      placed.current = undefined;
      messagesEnd.current?.scrollIntoView({ block: "nearest" });
    } else if (placed.current !== asked.text || title.getBoundingClientRect().top >= title.parentElement!.getBoundingClientRect().top) { // Once read past, it is never pulled back.
      placed.current = asked.text;
      title.scrollIntoView({ block: "start" });
    }
  };
  useEffect(() => { place.current(); }, [lastId]);
  useEffect(() => {
    const list = messagesEnd.current?.parentElement;
    if (!list) return;
    const sized = new ResizeObserver(() => place.current()); // The chat was opened, or buttons came under it.
    sized.observe(list);
    return () => sized.disconnect();
  }, [remoteGate]);
  const kept = messages.filter(({ id }) => typeof id === "string");
  const hidden = kept.length ? Math.max(total - kept.length, 0) : 0;

  async function loadEarlier(first: string | number): Promise<ConsoleMessage[]> {
    const response = await fetch(`/api/conversation?before=${encodeURIComponent(first)}`, { cache: "no-store", headers: deviceAuthHeaders() }).catch(() => null);
    if (!response?.ok) { setNotice("The earlier messages could not be loaded."); return []; }
    const { messages: older } = await response.json() as { messages: ConsoleMessage[] };
    const list = messagesEnd.current?.parentElement;
    const height = list?.scrollHeight ?? 0;
    setMessages((current) => current[1]?.id === first ? [current[0], ...older, ...current.slice(1)] : current);
    // Keep the line that was being read where it is.
    requestAnimationFrame(() => { if (list) list.scrollTop += list.scrollHeight - height; });
    return older;
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    if (!searchText.trim()) return;
    const response = await fetch("/api/conversation", { method: "POST", headers: { "Content-Type": "application/json", ...deviceAuthHeaders() }, body: JSON.stringify({ find: searchText.trim() }) }).catch(() => null);
    if (!response?.ok) { setNotice("The search did not work. Please try again."); return; }
    setFound((await response.json() as { messages: ConsoleMessage[] }).messages);
  }

  /** Goes back in the conversation until the message is there. */
  async function showMessage(id: string | number) {
    setSearchOpen(false);
    setDive({ ...dive, open: Infinity }); // What was found may lie deeper.
    atEnd.current = false;
    let first = kept[0]?.id;
    for (let there = kept.some((item) => item.id === id); !there && first !== undefined;) {
      const older = await loadEarlier(first);
      there = older.some((item) => item.id === id);
      first = older[0]?.id;
    }
    // After the list was drawn and its place was kept.
    setTimeout(() => document.getElementById(`message-${id}`)?.scrollIntoView({ block: "center" }), 80);
  }

  // After Yes/No in the Windows dialog, continue or cancel this approval without
  // a second click. The server still requires its own trusted stamp.
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const runRef = useRef<(message: string, confirmationId?: string) => Promise<void>>(async () => undefined);
  const clearRef = useRef<(cancelOnly?: boolean) => Promise<void>>(async () => undefined);
  const handledApprovals = useRef(new Set<string>());
  useEffect(() => {
    const onResolved = (event: Event) => {
      const detail = (event as CustomEvent<{ challengeId?: unknown; approved?: unknown }>).detail;
      if (!detail || typeof detail.challengeId !== "string") return;
      const current = pendingRef.current;
      if (!current || current.id !== detail.challengeId || current.risk === "read") return;
      if (handledApprovals.current.has(detail.challengeId)) return;
      handledApprovals.current.add(detail.challengeId);
      if (detail.approved) void runRef.current(current.message, current.id);
      else void clearRef.current(true);
    };
    window.addEventListener(WRITE_RESOLVED_EVENT, onResolved);
    return () => window.removeEventListener(WRITE_RESOLVED_EVENT, onResolved);
  }, []);

  function append(role: ConsoleMessage["role"], text: string) {
    setMessages((current) => [...current, { id: nextId.current++, role, text }]);
  }

  async function run(message: string, confirmationId?: string, rememberPermission = false) {
    if (errorTimer.current !== null) {
      window.clearTimeout(errorTimer.current);
      errorTimer.current = null;
    }
    setBusy(true);
    setNotice("");
    faceController.setState("thinking");
    let completedState: FaceState = "idle";
    let streamId: number | null = null;
    /** What stands there is a draft: the answer takes its place, or it goes. */
    let draft = false;
    const ensureStreamMessage = () => {
      if (streamId !== null) return streamId;
      streamId = nextId.current++;
      setMessages((current) => [...current, { id: streamId!, role: "assistant", text: "" }]);
      return streamId;
    };
    const applyFinal = (body: ApiResponse | { error?: string }) => {
      if (draft) setMessages((current) => current.filter((item) => item.id !== streamId));
      if (!("status" in body)) {
        setNotice(body.error ?? "Something went wrong with that answer. Ask again.");
        completedState = "error";
        return;
      }
      if (body.status === "confirmation_required") {
        setPending({
          id: body.confirmation.id,
          message,
          description: body.confirmation.description,
          risk: body.confirmation.risk,
          scope: body.confirmation.scope,
          preview: body.confirmation.preview,
        });
        return;
      }
      setPending(null);
      if (body.status === "error") completedState = "error";
    };
    try {
      const response = await fetch("/api/bakshi", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/x-ndjson",
          ...deviceAuthHeaders(),
        },
        body: JSON.stringify({
          message,
          confirmationId,
          rememberPermission,
          sessionId: "local",
          source: "text",
          stream: true,
        }),
        signal: AbortSignal.timeout(90_000),
      });
      if (!response.ok || !response.body) {
        const fallback = await response.json().catch(() => null) as ApiResponse | { error?: string } | null;
        if (fallback) applyFinal(fallback);
        else {
          setNotice("Something went wrong with that answer. Ask again.");
          completedState = "error";
        }
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let sawFinal = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let split = buffer.indexOf("\n");
        while (split >= 0) {
          const line = buffer.slice(0, split).trim();
          buffer = buffer.slice(split + 1);
          if (line) {
            let frame: { type?: string; status?: string; text?: string; response?: ApiResponse } | null = null;
            try { frame = JSON.parse(line) as { type?: string; status?: string; text?: string; response?: ApiResponse }; }
            catch {
              setNotice("Bakshi returned an invalid stream frame.");
              completedState = "error";
              return;
            }
            if (frame?.type === "status" && frame.status === "working") {
              // Voice-only signal; the HUD already shows thinking.
            } else if (frame?.type === "delta" && typeof frame.text === "string" && frame.text) {
              const id = ensureStreamMessage();
              const { text } = frame;
              const anew = draft;
              draft = false;
              setMessages((current) => current.map((item) => (
                item.id === id ? { ...item, text: anew ? text : item.text + text } : item
              )));
            } else if (frame?.type === "draft" && typeof frame.text === "string") {
              const id = ensureStreamMessage();
              const { text } = frame;
              draft = true;
              setMessages((current) => current.map((item) => (item.id === id ? { ...item, text } : item)));
            } else if (frame?.type === "done" || frame?.type === "error") {
              sawFinal = true;
              if (frame.response) applyFinal(frame.response);
              else {
                setNotice("Bakshi returned an invalid stream frame.");
                completedState = "error";
              }
            } else {
              setNotice("Bakshi returned an unknown stream frame.");
              completedState = "error";
              return;
            }
          }
          split = buffer.indexOf("\n");
        }
      }
      if (!sawFinal) {
        setNotice("Bakshi stream ended before a final reply.");
        completedState = "error";
      }
    } catch {
      setNotice("Bakshi could not reach its local runtime.");
      completedState = "error";
    } finally {
      setBusy(false);
      try { await refresh(AbortSignal.timeout(2_000)); } catch { }
      if (grantsOpen) { try { await loadGrants(AbortSignal.timeout(2_000)); } catch { } }
      faceController.setState(completedState);
      if (completedState === "error") {
        errorTimer.current = window.setTimeout(() => {
          if (faceController.getState() === "error") faceController.setState("idle");
          errorTimer.current = null;
        }, 1_800);
      }
    }
  }

  // Hands and keys in the open chat: the next depth of an answer, and more or less help. Never while an approval waits.
  const hand = useRef<(event: Event) => void>(undefined);
  useEffect(() => {
    hand.current = event => {
      const gesture = (event as CustomEvent<HudGesture>).detail;
      if (gesture.kind === "turn" || !messagesEnd.current?.closest('[data-view="chat"]')) return;
      if (gesture.kind === "swipe") {
        if (!(gesture.to === "next" ? deeper : diving && dive.open > 1)) return;
        event.preventDefault();
        setDive({ ...dive, open: dive.open + (gesture.to === "next" ? 1 : -1) });
      } else if (!working && !pending && newest?.role === "assistant") {
        event.preventDefault();
        send(gesture.to === "more" ? "One more step of help, please." : "I'll do it alone from here.");
      }
    };
  });
  useEffect(() => {
    const wave = (event: Event) => hand.current?.(event);
    const press = (event: globalThis.KeyboardEvent) => {
      if (event.repeat || event.defaultPrevented || !shouldHandleHudShortcut(event) || !messagesEnd.current?.closest('[data-view="chat"]')) return;
      const gesture = ({ ArrowRight: { kind: "swipe", to: "next" }, ArrowLeft: { kind: "swipe", to: "previous" }, h: { kind: "help", to: "more" }, a: { kind: "help", to: "less" } } as Record<string, HudGesture>)[event.key];
      if (gesture) sendGesture(gesture);
    };
    window.addEventListener(GESTURE_EVENT, wave);
    window.addEventListener("keydown", press);
    return () => { window.removeEventListener(GESTURE_EVENT, wave); window.removeEventListener("keydown", press); };
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = input.trim();
    if (!message || working) return;
    setInput("");
    send(message);
  }

  function send(message: string) {
    atEnd.current = true;
    append("user", message);
    setDive({ asked: message, open: 1 });
    setPending(null);
    void run(message);
  }

  async function clearConversation(cancelOnly = false) {
    const response = await fetch("/api/conversation", {
      method: cancelOnly ? "PATCH" : "DELETE",
      signal: AbortSignal.timeout(2_000),
      headers: deviceAuthHeaders(),
    }).catch(() => null);
    if (!response?.ok) { setNotice("Could not update the conversation. Finish the current request and try again."); return; }
    setPending(null);
    setNotice("");
    setCopied(null);
    try { await refresh(AbortSignal.timeout(2_000)); } catch { setNotice("Bakshi is not answering. Check that it is running on this PC."); }
  }
  runRef.current = run;
  clearRef.current = clearConversation;

  async function loadVault() {
    const response = await fetch("/api/vault", {
      cache: "no-store",
      signal: AbortSignal.timeout(4_000),
      headers: deviceAuthHeaders(),
    }).catch(() => null);
    if (!response?.ok) { setNotice("Could not load the Vault."); return; }
    const body = await response.json() as { entries?: VaultListEntry[] };
    setVaultEntries(Array.isArray(body.entries) ? body.entries : []);
    setVaultDetail("");
    setNotice("");
  }

  async function openVaultEntry(id: string) {
    const response = await fetch(`/api/vault?id=${encodeURIComponent(id)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(4_000),
      headers: deviceAuthHeaders(),
    }).catch(() => null);
    if (!response?.ok) { setNotice("Could not open that Vault page."); return; }
    const body = await response.json() as { entry?: VaultListEntry };
    setVaultDetail(body.entry?.content ?? body.entry?.summary ?? "");
  }

  async function toggleVault() {
    const next = !vaultOpen;
    setVaultOpen(next);
    if (next) await loadVault();
  }

  async function toggleGrants() {
    const next = !grantsOpen;
    setGrantsOpen(next);
    if (!next) return;
    try { await loadGrants(AbortSignal.timeout(5_000)); setNotice(""); }
    catch { setNotice("Could not load remembered permissions. Try Access again."); }
  }

  async function revokeGrant(scope: string) {
    const response = await fetch(`/api/permissions?scope=${encodeURIComponent(scope)}`, {
      method: "DELETE",
      signal: AbortSignal.timeout(2_000),
      headers: deviceAuthHeaders(),
    }).catch(() => null);
    if (!response?.ok) { setNotice("Could not revoke that permission."); return; }
    setNotice("");
    try { await loadGrants(AbortSignal.timeout(2_000)); }
    catch { setNotice("The permission was revoked, but the list could not be refreshed."); }
  }

  async function copyMessage(message: ConsoleMessage) {
    try { await navigator.clipboard.writeText(withoutDrawings(message.text)); setCopied(message.id); }
    catch { setNotice("Select the text and copy it manually; clipboard access is unavailable."); }
  }

  if (remoteGate) {
    return (
      <aside className={s.console} aria-label="Bakshi remote unlock">
        <header className={s.consoleHead}>
          <h1 className={s.wordmark}>Bakshi</h1>
          <span className={s.wordmarkSmall}>Remote HUD</span>
        </header>
        <div className={s.messages}>
          <p className={s.body}>
            Tailscale access needs the one-time device token made on the PC. Paste it once; it stays in this browser session only.
          </p>
        </div>
        {notice && <p className={s.notice} role="status">{notice}</p>}
        <form
          className={s.remoteForm}
          onSubmit={(event) => {
            event.preventDefault();
            const token = deviceTokenDraft.trim();
            if (token.length < 32) {
              setNotice("That device token looks too short. Copy the whole token from the PC.");
              return;
            }
            storeDeviceToken(token);
            setRemoteGate(false);
            setNotice("");
          }}
        >
          <input
            value={deviceTokenDraft}
            onChange={(event) => setDeviceTokenDraft(event.target.value)}
            placeholder="Paste device token"
            aria-label="Device token"
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit">Unlock</button>
        </form>
      </aside>
    );
  }

  const statusTone = pending ? "warn" : working ? "live" : configured ? "ok" : "warn";
  const statusWord = pending ? "Needs approval" : working ? "Working" : configured ? "Ready" : "Local only";

  return (
    <aside className={s.console} aria-label="Bakshi console" data-dive={diving ? dive.open - 1 : undefined}>
      <header className={s.consoleHead}>
        <h1 className={s.wordmark}>Bakshi</h1>
        <span className={s.status} data-tone={statusTone}>
          <span className={s.dot} />
          {statusWord}
        </span>
        <button type="button" className={s.toolsBtn} aria-expanded={toolsOpen} aria-controls="console-tools" onClick={() => setToolsOpen(!toolsOpen)}>Tools</button>
        <nav id="console-tools" className={s.consoleTools} aria-label="Console tools" data-open={toolsOpen || undefined}>
          <button type="button" onClick={() => setSearchOpen(!searchOpen)} aria-expanded={searchOpen} title="Search everything you two said">
            Search
          </button>
          <button type="button" onClick={() => { setHelpOpen(false); void toggleVault(); }} aria-pressed={vaultOpen} title="List saved Vault pages">
            Vault
          </button>
          <button type="button" onClick={() => { setHelpOpen(false); void toggleGrants(); }} aria-pressed={grantsOpen} title="Show and revoke remembered permissions">
            Access
          </button>
          <button
            ref={helpButton}
            type="button"
            aria-expanded={helpOpen}
            aria-controls="console-command-help"
            onKeyDown={handleHelpEscape}
            onClick={() => {
              if (helpOpen) closeHelp();
              else {
                setVaultOpen(false);
                setGrantsOpen(false);
                setHelpOpen(true);
              }
            }}
          >
            What can I say?
          </button>
          <button
            type="button"
            onClick={() => { if (window.confirm("Delete the whole conversation, also the older messages? Your PDFs, course files and saved notes stay.")) void clearConversation(); }}
            disabled={working}
            title="Delete this conversation; saved Vault notes stay"
          >
            Clear
          </button>
        </nav>
      </header>

      {searchOpen && (
        <section className={s.card} aria-label="Search the conversation">
          <form className={s.searchForm} onSubmit={(event) => void search(event)}>
            <input type="search" value={searchText} onChange={(event) => setSearchText(event.target.value)} aria-label="Words to look for" placeholder="Words from a question or answer" autoFocus maxLength={200} />
            <button type="submit" className={s.smallBtn}>Search</button>
          </form>
          {found && (found.length === 0 ? <p role="status">Nothing was found.</p> : (
            <ul className={s.list}>
              {found.map((item) => (
                <li key={item.id}>
                  <span>{item.role === "user" ? "You" : "Bakshi"}{item.timestamp && `, ${when(item.timestamp)}`}: {withoutDrawings(item.text).replace(/```[a-z]*|\[pdf:\w+\]/gi, "").replace(/\s+/g, " ").slice(0, 160)}</span>
                  <button type="button" className={s.smallBtn} onClick={() => void showMessage(item.id)}>Show</button>
                </li>
              ))}
            </ul>
          ))}
        </section>
      )}

      <ol className={s.messages} aria-live="polite" onScroll={(event) => { const list = event.currentTarget; atEnd.current = list.scrollHeight - list.scrollTop - list.clientHeight < 160; }}>
        {hidden > 0 && (
          <li className={s.earlier}>
            <button type="button" className={s.smallBtn} onClick={() => { atEnd.current = false; void loadEarlier(kept[0].id); }}>Show earlier messages ({hidden})</button>
          </li>
        )}
        {messages.map((message) => (
          <li key={message.id} id={`message-${message.id}`} className={s.message} data-role={message.role === "user" ? "user" : "bakshi"} data-starter={message.id === 0 || undefined} data-temporary={message.temporary}>
            <p className={s.meta}>
              <span>{message.role === "user" ? "You" : "Bakshi"}</span>
              {message.timestamp && <time dateTime={message.timestamp}>{when(message.timestamp)}</time>}
              {message.temporary && <span>Temporary · not saved</span>}
              {message.role === "user" && message.source === "voice" && (
                <svg className={s.micIcon} viewBox="0 0 16 16" aria-label="by voice" role="img">
                  <rect x="5.5" y="1.5" width="5" height="8.5" rx="2.5" />
                  <path d="M3 8a5 5 0 0 0 10 0M8 13v2" />
                </svg>
              )}
            </p>
            <div className={s.body} data-long={message.text.length > (message.role === "user" ? 90 : 180) || undefined}>
              {message.role === "user" ? message.text : message !== newest || parts.length < 2 ? withBoard(message.text) : parts.map((part, i) => (
                <div key={i} ref={i && i === dive.open - 1 ? depthNow : undefined} className={s.depth} data-now={(i > 0 && i === dive.open - 1) || undefined} data-deeper={i < dive.open ? undefined : i === dive.open ? "next" : "far"}>{withBoard(part)}</div>
              ))}
            </div>
            {message.id !== 0 && !message.temporary && (
              <button type="button" className={s.copy} onClick={() => void copyMessage(message)}>
                {copied === message.id ? "Copied" : "Copy"}
              </button>
            )}
          </li>
        ))}
        {busy && messages[messages.length - 1]?.role === "user" && (
          <li className={s.message} data-role="bakshi">
            <p className={s.meta}>
              <span>Bakshi</span>
            </p>
            <p className={s.body}>
              <span className={s.typing} aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className={s.srOnly}>Bakshi is thinking…</span>
            </p>
          </li>
        )}
        <li ref={messagesEnd} aria-hidden="true" />
      </ol>

      <div>
        {diving && (
          <div className={s.diveActions}>
            {deeper ? (
              <>
                <button type="button" className={s.primary} onClick={() => setDive({ ...dive, open: dive.open + 1 })}>Go deeper</button>
                <button type="button" onClick={() => setDive({ ...dive, open: Infinity })}>Show it all</button>
              </>
            ) : <button type="button" onClick={surface}>Back to the top</button>}
          </div>
        )}

        {notice && <p className={s.notice} role="status">{notice}</p>}

        <section
          id="console-command-help"
          className={s.card}
          hidden={!helpOpen}
          aria-labelledby="console-command-help-title"
          ref={helpPanel} tabIndex={-1}
          onKeyDown={handleHelpEscape}
        >
          <h2 id="console-command-help-title">What can I say?</h2>
          <button type="button" className={s.smallBtn} onClick={closeHelp}>Close help</button>
          <p>For screen, window text, click or type, and clipboard actions, check the preview and approve in the Windows dialog each time.</p>
          <dl className={s.commandExamples}>
            {COMMAND_EXAMPLES.map(({ title, phrase, note }) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd><p><q>{phrase}</q></p><p>{note}</p></dd>
              </div>
            ))}
          </dl>
        </section>

        {vaultOpen && (
          <section className={s.card} aria-label="Vault">
            <h2>Vault</h2>
            {vaultEntries.length === 0 ? <p>No saved pages yet.</p> : (
              <ul className={s.list}>
                {vaultEntries.map((entry) => (
                  <li key={entry.id}>
                    <span>{entry.kind}: {entry.title}</span>
                    <button type="button" className={s.smallBtn} onClick={() => void openVaultEntry(entry.id)}>Open</button>
                  </li>
                ))}
              </ul>
            )}
            {vaultDetail && <p>{vaultDetail}</p>}
          </section>
        )}

        {grantsOpen && (
          <section className={s.card} aria-label="Remembered permissions">
            <h2>Remembered permissions</h2>
            {grants.length === 0 ? <p>None. One-time approvals are never stored.</p> : (
              <ul className={s.list}>
                {grants.map((grant) => (
                  <li key={grant.scope}>
                    <span>{grant.scope}</span>
                    <button type="button" className={s.smallBtn} onClick={() => void revokeGrant(grant.scope)}>Revoke</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {pending && (
          <section className={s.approval} aria-label="Approval needed">
            <h2>
              {pending.risk === "read" ? "Allow Bakshi to read this?"
                : pending.scope === "computer:screen:share" ? "Share this screenshot?"
                  : pending.scope === "computer:screen:watch" ? "Let Bakshi see this window?"
                  : pending.scope.startsWith("computer:window:read:") ? "Share this window text?"
                    : pending.scope === "computer:clipboard:read" ? "Share your clipboard text?"
                    : pending.scope.startsWith("computer:ui:") ? "Let Bakshi do this?" : "Approve this change?"}
            </h2>
            <p>{pending.description}</p>
            {pending.preview && "diff" in pending.preview && (pending.scope === "dev:patch:apply" || /^(?:documents|files):/.test(pending.scope)) && pending.risk === "consequential_write" && (
              <>
                <DiffView preview={pending.preview} />
                <p>Approve in the Windows dialog after checking this diff</p>
              </>
            )}
            {pending.scope.startsWith("pc:job:") && pending.preview && "kind" in pending.preview && pending.preview.kind === "pc_job" && (
              <ol className={s.pcPlanSteps}>{pending.preview.steps.map((step, index) => <li key={index}><p>{step}</p></li>)}</ol>
            )}
            {(pending.scope === "computer:screen:share" || pending.scope === "computer:screen:watch") && pending.risk === "consequential_write" && isSafeScreenPreview(pending.preview) && (
              <ScreenPreview preview={pending.preview} />
            )}
            {pending.scope.startsWith("computer:window:read:") && pending.risk === "consequential_write" && isSafeWindowTextPreview(pending.preview) && (
              <WindowTextPreview preview={pending.preview} />
            )}
            {pending.scope.startsWith("computer:ui:") && pending.risk === "consequential_write" && isSafeUiActionPreview(pending.preview) && (
              <UiActionPreview preview={pending.preview} />
            )}
            {pending.scope === "computer:clipboard:read" && pending.risk === "consequential_write" && isSafeClipboardPreview(pending.preview) && (
              <ClipboardPreview preview={pending.preview} />
            )}
            {pending.risk === "read" ? (
              <>
                <div className={s.approvalActions}>
                  <button type="button" className={s.primary} onClick={() => void run(pending.message, pending.id)} disabled={working}>
                    Allow once
                  </button>
                  <button type="button" onClick={() => void run(pending.message, pending.id, true)} disabled={working}>
                    Always allow
                  </button>
                  <button type="button" onClick={() => void clearConversation(true)} disabled={working}>
                    Deny
                  </button>
                </div>
                <p className={s.fine}>Scope: {pending.scope}. &ldquo;Always allow&rdquo; can be undone under Access.</p>
              </>
            ) : (
              <>
                <p className={s.approvalStep}>
                  <strong>Approve in the white Windows box</strong> (Yes = allow once, No = cancel).
                  This card only shows you what will happen; Bakshi continues by itself after Yes.
                </p>
                <p className={s.fine}>
                  Why two places? This window is a web page, so a click here could be faked by a website or
                  another program. The Windows box cannot be, so it is the real approval.
                  {pending.risk === "reversible_write"
                    ? " You can also say \"yes, do it\" after the voice check."
                    : " A spoken yes can't approve this."}
                  {" "}Scope: {pending.scope}.
                </p>
                <div className={s.approvalActions}>
                  <button type="button" onClick={() => void clearConversation(true)} disabled={working}>
                    Cancel
                  </button>
                  <button type="button" onClick={() => void run(pending.message, pending.id)} disabled={working}>
                    Continue after approving
                  </button>
                </div>
              </>
            )}
          </section>
        )}
      </div>

      <form
        className={s.composer}
        onSubmit={submit}
      >
        <label htmlFor="bakshi-command" className={s.srOnly}>
          Message Bakshi
        </label>
        <textarea
          id="bakshi-command"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Ask, draft, translate or dictate…"
          maxLength={4000}
          disabled={working}
          autoComplete="off"
          rows={2}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <StudyFiles onPractise={question => { setInput(`I want to practise this old exam question. Give me a hint first and let me try: ${question}`); document.getElementById("bakshi-command")?.focus(); }} />
        <button type="submit" className={s.send} disabled={working || !input.trim()} aria-label="Send">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2 8h11M9 4l4 4-4 4" />
          </svg>
        </button>
        <p className={s.composerHint}>
          <kbd className={s.key}>Enter</kbd> send <kbd className={s.key}>Shift</kbd>+<kbd className={s.key}>Enter</kbd> new line
        </p>
      </form>
      {configured && <p className={s.fairNote}>{brainPrivacy(provider)?.short} Bakshi can make mistakes.</p>}
    </aside>
  );
}
