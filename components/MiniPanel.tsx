"use client";

import { useEffect, useRef, useState } from "react";
import { bindFaceRenderer } from "@/interaction/face/bindFaceRenderer";
import { interactionEventBus } from "@/interaction/events";
import type { FaceState } from "@/lib/faceState";
import { createOrbScene, type OrbSceneApi } from "@/lib/orbScene";
import { deviceAuthHeaders } from "@/lib/deviceToken";

interface MiniMessage {
  role: "user" | "assistant";
  text: string;
}

interface ConversationSnapshot {
  messages: MiniMessage[];
  pending: { expiresAt: string } | null;
}

const LABEL: Partial<Record<FaceState, string>> = {
  listening: "Listening…",
  transcribing: "Hearing you…",
  thinking: "Thinking…",
  speaking: "Speaking",
  error: "Something went wrong",
  authenticating: "Checking…",
};

/** Compact, read-mostly drop-down view. The Python host shows/hides its window without taking focus. */
export default function MiniPanel() {
  const faceRef = useRef<HTMLDivElement>(null);
  const [face, setFace] = useState<FaceState>("idle");
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [needsApproval, setNeedsApproval] = useState(false);
  const [stopping, setStopping] = useState(false);

  useEffect(() => interactionEventBus.on("face.state_changed", ({ payload }) => setFace(payload.state)), []);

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
                  setNeedsApproval(Boolean(snapshot.pending && Date.parse(snapshot.pending.expiresAt) > Date.now()));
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

  const busy = face !== "idle" && face !== "error";
  return (
    <main className={`mini-panel mini-${face}`} aria-live="polite">
      <div className="mini-face" ref={faceRef} aria-hidden="true" />
      <section className="mini-body">
        <header className="mini-status">
          <span className="mini-dot" />
          <span>{LABEL[face] ?? "Ultron"}</span>
          {busy && (
            <button type="button" className="mini-stop" onClick={stop} disabled={stopping}>
              STOP
            </button>
          )}
        </header>
        {heard && <p className="mini-heard">“{heard}”</p>}
        {needsApproval
          ? <p className="mini-reply mini-approval">Approval needed — open the Ultron HUD to review it.</p>
          : reply && <p className="mini-reply">{reply}</p>}
      </section>
    </main>
  );
}
