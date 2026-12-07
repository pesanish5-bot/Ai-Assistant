"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  acceptsPhotoType,
  MAX_MESSAGE_LENGTH,
  MAX_PHOTO_BYTES,
  MAX_TURNS,
  PHOTO_TYPES,
  type Message,
  type PhotoType,
} from "../lib/chat.ts";
import MathText from "./math-text.tsx";

type Attachment = { file: File; mimeType: PhotoType };
type ChatEntry = Message & { hasPhoto?: boolean };

function encodePhoto({ file, mimeType }: Attachment): Promise<NonNullable<Message["photo"]>> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const data = typeof reader.result === "string" ? reader.result.split(",")[1] : undefined;
      if (data) resolve({ mimeType, data });
      else reject(new Error("The photo could not be read. Choose it again."));
    };
    reader.onerror = () => reject(new Error("The photo could not be read. Choose it again."));
    reader.readAsDataURL(file);
  });
}

export default function TutorChat() {
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState<Attachment>();
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const threadEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (messages.length || pending) threadEnd.current?.scrollIntoView({ block: "end" });
  }, [messages, pending]);

  function attachPhoto(file: File) {
    if (!acceptsPhotoType(file.type) || file.size === 0 || file.size > MAX_PHOTO_BYTES) {
      setError("Choose a JPEG, PNG or WebP photo up to 2 MB.");
      return;
    }
    setError("");
    setAttachment({ file, mimeType: file.type });
    if (!draft.trim()) setDraft("CHECK ANSWER");
  }

  async function send(text: string) {
    const trimmed = text.trim();
    const prefix = attachment && !/^CHECK ANSWER\b/i.test(trimmed) ? "CHECK ANSWER\n" : "";
    const message = prefix + trimmed;
    if (pending || !message) return;
    if (message.length > MAX_MESSAGE_LENGTH) {
      setError("Shorten the message before sending your photo.");
      return;
    }
    setDraft(text);
    setPending(message);
    setError("");

    try {
      const photo = attachment ? await encodePhoto(attachment) : undefined;
      const userTurn: ChatEntry = { role: "user", text: message, photo, hasPhoto: Boolean(photo) };
      // Keep just the latest work photo in context so subsequent requests stay small.
      const history = photo ? messages.map((entry) => ({ ...entry, photo: undefined })) : messages;
      const turns = [...history, userTurn];
      const context = turns.slice(-MAX_TURNS).map(({ role, text, photo }) => ({ role, text, photo }));
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: context }),
      });
      if (response.status === 401) throw new Error("Reload the page to enter the owner preview password.");
      const result: { reply?: string; error?: string } = await response.json().catch(() => ({}));
      if (!response.ok || !result.reply) throw new Error(result.error || "The tutor could not reply. Try again.");
      setMessages([...turns, { role: "assistant", text: result.reply }]);
      setDraft("");
      setAttachment(undefined);
    } catch (error) {
      setError(error instanceof Error ? error.message : "The tutor could not reply. Try again.");
    } finally {
      setPending("");
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(draft);
  }

  return (
    <main className="tutor">
      <header className="tutor-header">
        <h1>Bakshi Student Mode</h1>
        <p>CBSE Class 10 Maths · Standard (041)</p>
      </header>

      <section className="thread" role="log" aria-label="Tutor conversation">
        {!messages.length && !pending && (
          <div className="starter">
            <h2>What would you like to work on?</h2>
            <p>Start a lesson, ask a Maths question, or attach a photo to check your working.</p>
            {!attachment && (
              <button className="lesson" type="button" onClick={() => void send("TEACH Probability")}>
                Teach Probability <span aria-hidden="true">→</span>
              </button>
            )}
          </div>
        )}
        {messages.map((message, index) => (
          <article key={index} className={`message ${message.role}`}>
            <h2>{message.role === "user" ? "You" : "Bakshi"}</h2>
            <div className="message-text">
              {message.role === "assistant" ? <MathText text={message.text} /> : message.text}
            </div>
            {message.hasPhoto && <p className="sent-photo">Work photo attached</p>}
          </article>
        ))}
        {pending && (
          <>
            <article className="message user">
              <h2>You</h2>
              <div className="message-text">{pending}</div>
              {attachment && <p className="sent-photo">Work photo attached</p>}
            </article>
            <p className="thinking">Bakshi is thinking…</p>
          </>
        )}
        <div ref={threadEnd} />
      </section>

      <form className="composer" onSubmit={submit}>
        {error && <p className="error" role="alert">{error}</p>}
        {attachment && (
          <div className="attachment">
            <span>{attachment.file.name}</span>
            <button type="button" disabled={Boolean(pending)} onClick={() => setAttachment(undefined)}>Remove</button>
          </div>
        )}
        <label className="sr-only" htmlFor="message">Message Bakshi</label>
        <textarea
          id="message"
          placeholder="Ask a Maths question…"
          rows={2}
          maxLength={MAX_MESSAGE_LENGTH}
          value={draft}
          disabled={Boolean(pending)}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className="composer-actions">
          <input
            ref={fileInput}
            type="file"
            accept={PHOTO_TYPES.join(",")}
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) attachPhoto(file);
              event.currentTarget.value = "";
            }}
          />
          <button className="photo" type="button" disabled={Boolean(pending)} onClick={() => fileInput.current?.click()}>
            {attachment ? "Change photo" : "Attach work photo"}
          </button>
          <button className="send" type="submit" disabled={Boolean(pending) || (!draft.trim() && !attachment)}>
            {pending ? "Sending…" : "Send"}
          </button>
        </div>
        <p className="preview-note">Owner preview. Use sample work without personal details.</p>
      </form>
    </main>
  );
}
