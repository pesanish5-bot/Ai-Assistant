"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  acceptsPhotoType,
  MAX_MESSAGE_LENGTH,
  MAX_TURNS,
  PHOTO_TYPES,
  type Message,
} from "../lib/chat.ts";
import { MAX_ORIGINAL_PHOTO_BYTES, preparePhoto } from "../lib/photo.ts";
import MathText from "./math-text.tsx";

type Photo = NonNullable<Message["photo"]>;
type Attachment = { name: string; photo?: Photo };
type ChatEntry = Message & { hasPhoto?: boolean };

function SubmissionForm({ reply }: { reply?: string }) {
  const formId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const isReport = reply !== undefined;
  const choices = isReport
    ? ["Wrong answer", "Upsetting reply", "Something else"]
    : ["Helpful", "Not helpful"];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "sending") return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const choice = fields.get("choice");
    const submission = isReport
      ? { kind: "report", choice, reply }
      : { kind: "feedback", choice, comment: fields.get("comment") };

    setStatus("sending");
    try {
      const response = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submission),
      });
      if (!response.ok) {
        setStatus("error");
        return;
      }
      form.reset();
      setOpen(false);
      setStatus("sent");
      toggle.current?.focus();
    } catch {
      setStatus("error");
    }
  }

  return (
    <div>
      <button
        className="photo preview-note"
        type="button"
        ref={toggle}
        aria-expanded={open}
        aria-controls={formId}
        onClick={() => setOpen(!open)}
      >
        {isReport ? "Report a problem" : "Feedback"}
      </button>
      <div id={formId} hidden={!open}>
        <form className="composer" onSubmit={submit}>
          <label>
            <span className="sr-only">{isReport ? "Problem with the reply" : "How was the tutor?"}</span>
            <select name="choice" required defaultValue="" disabled={status === "sending"}>
              <option value="" disabled>Choose an option</option>
              {choices.map((choice) => <option key={choice}>{choice}</option>)}
            </select>
          </label>
          {!isReport && (
            <label>
              Comment (optional)
              <textarea
                name="comment"
                rows={2}
                maxLength={300}
                aria-describedby={`${formId}-hint`}
                disabled={status === "sending"}
              />
              <span id={`${formId}-hint`} className="preview-note">Please don't write your name or personal details.</span>
            </label>
          )}
          <button className="send" type="submit" disabled={status === "sending"}>
            {status === "sending" ? "Sending…" : isReport ? "Send report" : "Send feedback"}
          </button>
        </form>
      </div>
      {status === "sent" && <p role="status">Thanks for letting us know.</p>}
      {status === "error" && <p className="error" role="alert">Sorry, that didn't send. Please try again later.</p>}
    </div>
  );
}

function encodePhoto(jpeg: Blob): Promise<Photo> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const data = typeof reader.result === "string" ? reader.result.split(",")[1] : undefined;
      if (data) resolve({ mimeType: "image/jpeg", data });
      else reject(new Error("The prepared photo is empty."));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(jpeg);
  });
}

export default function TutorChat() {
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState<Attachment>();
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const photoSelection = useRef(0);
  const threadEnd = useRef<HTMLDivElement>(null);
  const photo = attachment?.photo;
  const preparingPhoto = Boolean(attachment && !photo);

  useEffect(() => {
    if (messages.length || pending) threadEnd.current?.scrollIntoView({ block: "end" });
  }, [messages, pending]);

  async function attachPhoto(file: File) {
    const selection = ++photoSelection.current;
    if (!acceptsPhotoType(file.type) || file.size === 0 || file.size > MAX_ORIGINAL_PHOTO_BYTES) {
      setAttachment(undefined);
      setError("Choose a JPEG, PNG or WebP photo up to 25 MB.");
      return;
    }
    setError("");
    setAttachment({ name: file.name });

    try {
      const jpeg = await preparePhoto(file);
      if (selection !== photoSelection.current) return;
      if (!jpeg) {
        setAttachment(undefined);
        setError("This photo is still over 2 MB after resizing. Choose a smaller photo or crop it and try again.");
        return;
      }
      const prepared = await encodePhoto(jpeg);
      if (selection !== photoSelection.current) return;
      setAttachment({ name: file.name, photo: prepared });
      setDraft((current) => current.trim() ? current : "CHECK ANSWER");
    } catch {
      if (selection !== photoSelection.current) return;
      setAttachment(undefined);
      setError("The photo could not be prepared. Try another JPEG, PNG or WebP photo.");
    }
  }

  function removePhoto() {
    photoSelection.current++;
    setAttachment(undefined);
  }

  async function send(text: string) {
    const trimmed = text.trim();
    const prefix = photo && !/^CHECK ANSWER\b/i.test(trimmed) ? "CHECK ANSWER\n" : "";
    const message = prefix + trimmed;
    if (pending || preparingPhoto || !message) return;
    if (message.length > MAX_MESSAGE_LENGTH) {
      setError("Shorten the message before sending your photo.");
      return;
    }
    setDraft(text);
    setPending(message);
    setError("");

    try {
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
      if (response.status === 401) throw new Error("Reload the page to sign in to the preview again.");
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
        <p>Bakshi is an AI tutor and can make mistakes.</p>
        <div className="composer-actions">
          <a href="/about">About Bakshi tutor</a>
          <SubmissionForm />
        </div>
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
            {message.role === "assistant" && <SubmissionForm reply={message.text} />}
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
            {photo && (
              <img
                src={`data:${photo.mimeType};base64,${photo.data}`}
                alt="Preview of your work photo"
                width={56}
                height={56}
                style={{ objectFit: "contain" }}
              />
            )}
            <span>{attachment.name}</span>
            {preparingPhoto && <span role="status">Preparing photo…</span>}
            <button type="button" disabled={Boolean(pending)} onClick={removePhoto}>Remove</button>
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
              if (file) void attachPhoto(file);
              event.currentTarget.value = "";
            }}
          />
          <button className="photo" type="button" disabled={Boolean(pending)} onClick={() => fileInput.current?.click()}>
            {attachment ? "Change photo" : "Attach work photo"}
          </button>
          <button className="send" type="submit" disabled={Boolean(pending) || preparingPhoto || (!draft.trim() && !photo)}>
            {pending ? "Sending…" : "Send"}
          </button>
        </div>
        <p className="preview-note">Keep your name and personal details out of messages and work photos.</p>
      </form>
    </main>
  );
}
