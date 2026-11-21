"use client";

import { useEffect, useRef, useState } from "react";
import { bindFaceRenderer } from "@/interaction/face/bindFaceRenderer";
import { interactionEventBus } from "@/interaction/events";
import type { FaceState } from "@/lib/faceState";
import { createOrbScene, type OrbSceneApi } from "@/lib/orbScene";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import MoltenSeam from "./MoltenSeam";
import styles from "./MiniPanel.module.css";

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
  listening: "Listening",
  transcribing: "Catching that",
  thinking: "Thinking",
  speaking: "Speaking",
  error: "That didn't work — try again",
  authenticating: "Checking it's you",
};

/** Compact, read-mostly drop-down view. The Python host shows/hides its window without taking focus. */
export default function MiniPanel() {
  const faceRef = useRef<HTMLDivElement>(null);
  const [face, setFace] = useState<FaceState>("idle");
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [pending, setPending] = useState<PendingApproval | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [notice, setNotice] = useState("");
  const [stopping, setStopping] = useState(false);
  const level = useRef(0);

  useEffect(() => interactionEventBus.on("face.state_changed", ({ payload }) => setFace(payload.state)), []);
  useEffect(() => interactionEventBus.on("voice.audio_level", ({ payload }) => {
    level.current = Math.max(0, Math.min(1, payload.level));
  }), []);

  useEffect(() => {
    const container = faceRef.current;
    if (!container) return;
    let scene: OrbSceneApi | null = null;
    let unbind: (() => void) | null = null;
    try {
      scene = createOrbScene(container);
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
                  setReply(lastAssistant?.text ?? "");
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
      await fetch("/api/voice/interrupt", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
        body: "{}",
      });
    } catch { /* the full HUD and Esc still work */ }
    finally { setStopping(false); }
  }

  // Same requests and trust level as the full HUD's permission card: the panel
  // is the same local page origin and gains no extra authority.
  async function approve(request: PendingApproval, remember: boolean) {
    setDeciding(true);
    setNotice("");
    try {
      const response = await fetch("/api/ultron", {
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
        setNotice("Ultron could not finish that.");
      }
    } catch {
      setNotice("Ultron could not reach its local runtime.");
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

  const busy = face !== "idle" && face !== "error";
  const isRead = pending?.risk === "read";
  return (
    <main className={`${styles.panel} ${styles[face] ?? ""}`} aria-live="polite">
      <div className={styles.lens} aria-hidden="true">
        <div className={styles.face} ref={faceRef} />
      </div>
      <section className={styles.body}>
        <div className={styles.statusRow}>
          <span className={styles.status}>{LABEL[face] ?? "Ready"}</span>
          {busy && !pending && (
            <button type="button" className={`${styles.quiet} ${styles.stop}`} onClick={stop} disabled={stopping}>
              Stop
            </button>
          )}
        </div>
        {pending ? (
          <div role="group" aria-label="Approval needed">
            <p className={styles.question}>{isRead ? "Let Ultron read this?" : "Let Ultron do this?"}</p>
            <p className={styles.request} title={pending.scope}>{pending.description}</p>
            {!isRead && <p className={styles.hint}>Confirm the Windows dialog first, then continue.</p>}
            <div className={styles.actions}>
              <button type="button" className={styles.button} onClick={() => void approve(pending, false)} disabled={deciding}>
                {isRead ? "Allow once" : "Continue"}
              </button>
              {isRead && (
                <button type="button" className={styles.quiet} onClick={() => void approve(pending, true)} disabled={deciding}>
                  Always allow
                </button>
              )}
              <button type="button" className={styles.quiet} onClick={() => void deny()} disabled={deciding}>
                Deny
              </button>
            </div>
            {notice && <p className={styles.hint}>{notice}</p>}
          </div>
        ) : (
          <>
            {heard && <p className={styles.heard}>“{heard}”</p>}
            {reply && <p className={styles.reply}>{reply}</p>}
            {notice && <p className={styles.hint}>{notice}</p>}
          </>
        )}
      </section>
      <MoltenSeam state={face} level={level} className={styles.seam} />
    </main>
  );
}
