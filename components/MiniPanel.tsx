"use client";

import { useEffect, useRef, useState } from "react";
import { bindFaceRenderer } from "@/interaction/face/bindFaceRenderer";
import { interactionEventBus } from "@/interaction/events";
import type { FaceState } from "@/lib/faceState";
import { createOrbScene, type OrbSceneApi } from "@/lib/orbScene";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import styles from "./MiniPanel.module.css";
import IslandPreview from "./design/IslandPreview";
import { islandState } from "@/lib/islandState";
import { withoutDrawings } from "../core/drawing.ts";

interface MiniMessage {
  role: "user" | "assistant";
  text: string;
}

interface PendingApproval {
  id: string;
  message: string;
  description: string;
  risk: string;
  scope: string;
  expiresAt: string;
}

interface ConversationSnapshot {
  messages: MiniMessage[];
  pending: PendingApproval | null;
}

const LABEL: Partial<Record<FaceState, string>> = {
  transcribing: "Got it",
  thinking: "Thinking",
  error: "That didn't work — try again",
  authenticating: "Checking it's you",
};

/** Voice level that counts as "you are talking" (with a lower release point). */
const TALK_ON = 0.06;
const TALK_OFF = 0.03;

/** Compact, read-mostly drop-down view. The Python host shows/hides its window without taking focus. */
export default function MiniPanel({ island = false }: { island?: boolean }) {
  const faceRef = useRef<HTMLDivElement>(null);
  const audioLevel = useRef(0);
  const [face, setFace] = useState<FaceState>("idle");
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [pending, setPending] = useState<PendingApproval | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [notice, setNotice] = useState("");
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState(false);
  const [talking, setTalking] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const dropRef = useRef<HTMLElement>(null);

  useEffect(() => interactionEventBus.on("face.state_changed", ({ payload }) => {
    setFace(payload.state);
    if (payload.state !== "listening") setTalking(false);
  }), []);
  useEffect(() => interactionEventBus.on("voice.audio_level", ({ payload }) => {
    audioLevel.current = Math.max(0, Math.min(1, payload.level));
    setTalking((was) => (was ? payload.level > TALK_OFF : payload.level > TALK_ON));
  }), []);
  // The host hides/shows this window; replay the drop-in each time it appears.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      dropRef.current?.animate(
        [
          { opacity: 0, transform: "translateY(-36px) scale(0.92)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 420, easing: "cubic-bezier(0.2, 0.9, 0.25, 1.1)" },
      );
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    const container = faceRef.current;
    if (!container) return;
    let scene: OrbSceneApi | null = null;
    let unbind: (() => void) | null = null;
    // ?overlay=1: shown by the transparent desktop overlay, so nothing but the
    // orb's own light should be drawn.
    const isOverlay = new URLSearchParams(window.location.search).get("overlay") === "1";
    if (isOverlay) {
      // The global stylesheet paints the page black; the overlay must not.
      document.documentElement.style.background = "transparent";
      document.body.style.background = "transparent";
    }
    setOverlay(isOverlay);
    try {
      // The container renders at HUD size and is shrunk with CSS, so the glow
      // keeps the HUD's proportions and the rings and cross stay visible.
      scene = createOrbScene(container, { voiceDrivenMotion: true, transparentBackground: isOverlay });
      unbind = bindFaceRenderer(scene);
    } catch {
      // The text panel still works without the 3D face.
    }
    return () => {
      unbind?.();
      scene?.dispose();
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let active: AbortController | null = null;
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
          if (response.ok && response.body) {
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            while (!disposed) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              let split = buffer.indexOf("\n\n");
              while (split >= 0) {
                const frame = buffer.slice(0, split);
                buffer = buffer.slice(split + 2);
                split = buffer.indexOf("\n\n");
                const lines = frame.split("\n");
                const event = lines.find((line) => line.startsWith("event:"))?.slice(6).trim();
                const data = lines.filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
                if (event !== "conversation" || !data) continue;
                try {
                  const snapshot = JSON.parse(data) as ConversationSnapshot;
                  const messages = Array.isArray(snapshot.messages) ? snapshot.messages : [];
                  const lastUser = [...messages].reverse().find((message) => message.role === "user");
                  const lastAssistant = [...messages].reverse().find((message) => message.role === "assistant");
                  setHeard(lastUser?.text ?? "");
                  setReply(withoutDrawings(lastAssistant?.text ?? "").replace(/\s*```[a-z]*|\s*\[pdf:[a-f0-9]{8}\]/gi, "").trim());
                  const next = snapshot.pending;
                  setPending(next && typeof next.id === "string" && typeof next.message === "string"
                    && Date.parse(next.expiresAt) > Date.now() ? next : null);
                } catch { /* ignore malformed frames */ }
              }
            }
          }
        } catch {
          // Reconnect below.
        } finally {
          if (active === controller) active = null;
        }
        if (!disposed) await new Promise((resolve) => window.setTimeout(resolve, 800));
      }
    };
    void connect();
    return () => { disposed = true; active?.abort(); };
  }, []);

  async function stop() {
    setStopping(true);
    try {
      const response = await fetch("/api/voice/interrupt", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
        body: "{}",
      });
      if (!response.ok) throw new Error("interrupt failed");
      setStopError(false);
    } catch {
      setStopError(true);
    }
    finally { setStopping(false); }
  }

  // Same requests and trust level as the full HUD's permission card: the panel
  // is the same local page origin and gains no extra authority.
  async function approve(request: PendingApproval, remember: boolean) {
    setDeciding(true);
    setNotice("");
    try {
      const response = await fetch("/api/bakshi", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
        body: JSON.stringify({
          message: request.message,
          confirmationId: request.id,
          rememberPermission: remember,
          sessionId: "local",
          source: "text",
          stream: false,
        }),
        signal: AbortSignal.timeout(90_000),
      });
      const body = await response.json().catch(() => null) as { status?: string } | null;
      if (body?.status === "confirmation_required") {
        setNotice(request.risk === "read" ? "Still waiting for approval." : "Confirm the Windows dialog first, then press Continue.");
      } else if (!response.ok || !body) {
        setNotice("Bakshi could not finish that.");
      }
    } catch {
      setNotice("Bakshi could not reach its local runtime.");
    } finally {
      setDeciding(false);
    }
  }

  async function deny() {
    setDeciding(true);
    setNotice("");
    try {
      const response = await fetch("/api/conversation", {
        method: "PATCH",
        headers: deviceAuthHeaders(),
        signal: AbortSignal.timeout(2_000),
      });
      if (!response.ok) setNotice("Could not cancel that request.");
    } catch {
      setNotice("Could not cancel that request.");
    } finally {
      setDeciding(false);
    }
  }

  const isRead = pending?.risk === "read";
  let caption: string;
  let isReply = false;
  if (face === "listening") caption = talking ? "I'm listening" : "Start speaking";
  else if (face === "speaking" || face === "idle") {
    caption = reply || "Ready";
    isReply = Boolean(reply);
  } else caption = LABEL[face] ?? "Ready";
  const displayCaption = stopError ? "Couldn't stop. Press Esc." : notice || caption;

  if (island) return <IslandPreview live={{
    state: islandState(face, Boolean(pending), Boolean(reply)), face, audioLevel,
    caption: displayCaption, heard,
    approval: pending ? {
      title: isRead ? "Permission needed" : "Windows confirmation needed",
      description: notice || (isRead ? pending.description : "Confirm the Windows dialog first, then Continue."),
      allowLabel: isRead ? "Allow once" : "Continue",
      onAllow: () => void approve(pending, false), onDeny: () => void deny(), disabled: deciding,
    } : undefined,
    onStop: () => void stop(), stopping,
  }} />;

  return (
    <main ref={dropRef} className={`${styles.drop} ${styles.arrive} ${overlay ? styles.overlay : ""}`} aria-live="polite">
      <div className={styles.orb} aria-hidden="true">
        <div className={styles.orbRender} ref={faceRef} />
      </div>
      <div className={styles.bubble}>
        {pending ? (
          <>
            <p className={styles.request} title={`${pending.description} (${pending.scope})`}>
              {notice || (isRead
                ? `Let Bakshi read: ${pending.description}`
                : "Confirm the Windows dialog, then continue")}
            </p>
            <div className={styles.actions} role="group" aria-label="Approval needed">
              <button type="button" className={styles.button} onClick={() => void approve(pending, false)} disabled={deciding}>
                {isRead ? "Allow once" : "Continue"}
              </button>
              {isRead && (
                <button type="button" className={styles.quiet} onClick={() => void approve(pending, true)} disabled={deciding}>
                  Always
                </button>
              )}
              <button type="button" className={styles.quiet} onClick={() => void deny()} disabled={deciding}>
                Deny
              </button>
            </div>
          </>
        ) : (
          <div className={styles.row}>
            <p className={`${styles.caption} ${isReply ? styles.reply : ""}`} title={heard ? `You said: ${heard}` : undefined}>
              {displayCaption}
            </p>
            {face === "speaking" && (
              <button type="button" className={styles.quiet} onClick={stop} disabled={stopping}>
                Stop
              </button>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
