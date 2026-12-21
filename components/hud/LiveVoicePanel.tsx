"use client";

import { useEffect, useRef, useState } from "react";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import { bytesToBase64, floatToPcm16, pcm16Base64ToFloat, toolCallFrom, toolOutputFor } from "@/lib/liveVoice";
import { reportPremiumMinutes } from "@/lib/premiumVoice";
import { VOICE_TOGGLE_EVENT } from "@/lib/voiceMode";
import s from "./Hud.module.css";

interface SessionInfo { host: string; model: string; token: string; instructions: string; tools: unknown[]; maxMinutes: number }
interface Line { id: number; who: "you" | "grok" | "note"; text: string }
interface Pending { id: string; description: string; risk: string; message: string }

const VOICES = ["eve", "ara", "leo", "rex", "sal", "luna", "iris", "orion", "helix", "celeste", "naksh", "atlas"];
const IDLE_STOP_MS = 3 * 60_000;
const CAPTURE = "registerProcessor('cap',class extends AudioWorkletProcessor{process(i){if(i[0][0])this.port.postMessage(i[0][0].slice());return true}})";

/** Premium live voice: Grok hears and speaks; Bakshi's brain does the work (approvals by click only). */
export default function LiveVoicePanel({ onBusyChange }: { onBusyChange?: (busy: boolean) => void }) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [running, setRunning] = useState(false);
  const [voice, setVoice] = useState("eve");
  const [lines, setLines] = useState<Line[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [pending, setPending] = useState<Pending | null>(null);
  const live = useRef<{
    ws?: WebSocket; ctx?: AudioContext; stream?: MediaStream; sources: AudioBufferSourceNode[]; playAt: number;
    startedAt: number; lastSpeech: number; stoppedAt: number; firstAudio: boolean; grokLine: number | null;
    answered: Set<string>; quietWasOn: boolean | null; timer?: number;
  }>({ sources: [], playAt: 0, startedAt: 0, lastSpeech: 0, stoppedAt: 0, firstAudio: true, grokLine: null, answered: new Set(), quietWasOn: null });
  const nextId = useRef(1);
  const epoch = useRef(0);
  const active = useRef(false);
  const startup = useRef<Promise<void> | null>(null);
  const toggle = useRef(() => {});
  useEffect(() => {
    const onToggle = () => toggle.current();
    window.addEventListener(VOICE_TOGGLE_EVENT, onToggle);
    return () => window.removeEventListener(VOICE_TOGGLE_EVENT, onToggle);
  }, []);
  const closing = useRef(false);

  useEffect(() => {
    setVoice(localStorage.getItem("bakshi.liveVoice") ?? "eve");
    void fetch("/api/live-voice", { cache: "no-store", headers: deviceAuthHeaders() })
      .then(r => r.ok ? r.json() as Promise<{ available: boolean }> : { available: false })
      .then(body => setAvailable(body.available)).catch(() => setAvailable(false));
    return () => stop("closed");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function add(who: Line["who"], text: string): number {
    const id = nextId.current++;
    setLines(current => [...current.slice(-40), { id, who, text }]);
    return id;
  }
  function appendTo(id: number, text: string) {
    setLines(current => current.map(line => line.id === id ? { ...line, text: line.text + text } : line));
  }
  function send(event: unknown) {
    const ws = live.current.ws;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event));
  }
  function flushAudio() {
    for (const source of live.current.sources) { try { source.stop(); } catch { /* already ended */ } }
    live.current.sources = [];
    live.current.playAt = 0;
  }
  function play(base64: string) {
    const ctx = live.current.ctx;
    if (!ctx) return;
    const samples = pcm16Base64ToFloat(base64);
    const buffer = ctx.createBuffer(1, samples.length, 24_000);
    buffer.copyToChannel(samples, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    live.current.playAt = Math.max(live.current.playAt, ctx.currentTime + 0.02);
    source.start(live.current.playAt);
    live.current.playAt += buffer.duration;
    live.current.sources.push(source);
    source.onended = () => { live.current.sources = live.current.sources.filter(item => item !== source); };
  }

  /** "Quiet" = the local voice switched fully off (its worker stops), so it can't answer too. Returns the previous quiet state. */
  async function setQuiet(enabled: boolean): Promise<boolean | null> {
    try {
      const response = await fetch("/api/activation", { cache: "no-store", headers: deviceAuthHeaders() });
      if (!response.ok) return null;
      const before = await response.json() as { enabled: boolean };
      if (typeof before.enabled !== "boolean") return null;
      if (before.enabled === enabled) {
        const update = await fetch("/api/activation", { method: "POST", headers: { "Content-Type": "application/json", ...deviceAuthHeaders() }, body: JSON.stringify({ enabled: !enabled }) });
        if (!update.ok) return null;
      }
      return !before.enabled;
    } catch { return null; }
  }

  async function askBakshi(message: string, confirmationId?: string) {
    const response = await fetch("/api/bakshi", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
      body: JSON.stringify({ message, sessionId: "local", source: "voice", ...(confirmationId ? { confirmationId } : {}) }),
      signal: AbortSignal.timeout(90_000),
    });
    return toolOutputFor(await response.json().catch(() => ({ error: `HTTP ${response.status}` })));
  }

  async function onToolCall(callId: string, name: string, request: string) {
    const sessionEpoch = epoch.current;
    if (live.current.answered.has(callId)) return;
    live.current.answered.add(callId);
    let output = "Unknown tool.";
    if (name === "ask_bakshi" && request) {
      add("note", `Asking Bakshi: ${request}`);
      try {
        const result = await askBakshi(request);
        if (sessionEpoch !== epoch.current || !active.current) return;
        output = result.output;
        if (result.approval) setPending({ ...result.approval, message: request });
      } catch { output = "Bakshi did not answer in time."; }
    }
    if (sessionEpoch !== epoch.current || !active.current) return;
    send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: callId, output } });
    send({ type: "response.create" });
  }

  async function decide(approve: boolean) {
    const sessionEpoch = epoch.current;
    const item = pending;
    setPending(null);
    if (!item) return;
    let text = "The user declined the action on screen. Nothing was done.";
    if (approve) {
      try { text = `The user approved on screen. Result: ${(await askBakshi(item.message, item.id)).output}`; }
      catch { text = "The approved action did not finish in time."; }
    }
    if (sessionEpoch !== epoch.current || !active.current) return;
    add("note", approve ? "Approved." : "Declined.");
    send({ type: "conversation.item.create", item: { type: "message", role: "system", content: [{ type: "input_text", text }] } });
    send({ type: "response.create" });
  }

  function onEvent(event: Record<string, unknown>) {
    const state = live.current;
    const call = toolCallFrom(event);
    if (call) { void onToolCall(call.callId, call.name, call.request); return; }
    switch (event.type) {
      case "input_audio_buffer.speech_started": flushAudio(); state.lastSpeech = Date.now(); break;
      case "input_audio_buffer.speech_stopped": state.stoppedAt = performance.now(); state.firstAudio = true; state.grokLine = null; break;
      case "response.output_audio.delta": case "response.audio.delta":
        if (state.firstAudio && state.stoppedAt) { add("note", `reply started after ${Math.round(performance.now() - state.stoppedAt)} ms`); state.firstAudio = false; }
        if (typeof event.delta === "string") play(event.delta);
        break;
      case "conversation.item.input_audio_transcription.completed":
        if (typeof event.transcript === "string") add("you", event.transcript);
        break;
      case "response.output_audio_transcript.delta": case "response.audio_transcript.delta":
        if (typeof event.delta !== "string") break;
        if (state.grokLine === null) state.grokLine = add("grok", "");
        appendTo(state.grokLine, event.delta);
        break;
      case "response.done": state.grokLine = null; break;
      case "error": add("note", `Error: ${JSON.stringify(event.error ?? event).slice(0, 300)}`); break;
    }
  }

  function start() {
    if (active.current || closing.current) return;
    active.current = true;
    const sessionEpoch = ++epoch.current;
    setRunning(true);
    onBusyChange?.(true);
    setLines([]);
    setPending(null);
    startup.current = connect(sessionEpoch);
  }

  async function connect(sessionEpoch: number) {
    const current = () => active.current && epoch.current === sessionEpoch;
    try {
      const response = await fetch("/api/live-voice", { method: "POST", headers: { "Content-Type": "application/json", ...deviceAuthHeaders() }, body: JSON.stringify({ action: "start" }) });
      const info = await response.json() as SessionInfo & { error?: string };
      if (!current()) return;
      if (!response.ok) throw new Error(info.error ?? "Live voice could not start.");
      const ctx = new AudioContext({ sampleRate: 24_000 });
      live.current.ctx = ctx;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
      if (!current()) { stream.getTracks().forEach(track => track.stop()); return; }
      live.current.stream = stream;
      const module = URL.createObjectURL(new Blob([CAPTURE], { type: "text/javascript" }));
      try { await ctx.audioWorklet.addModule(module); } finally { URL.revokeObjectURL(module); }
      if (!current()) return;
      const quietBefore = await setQuiet(true);
      if (!current()) { if (quietBefore === false) await setQuiet(false); return; }
      if (quietBefore === null) throw new Error("Could not switch off the local voice.");
      live.current.quietWasOn = quietBefore;
      const ws = new WebSocket(`wss://${info.host}/v1/realtime?model=${encodeURIComponent(info.model)}`, [`xai-client-secret.${info.token}`]);
      Object.assign(live.current, { ws, ctx, stream, startedAt: Date.now(), lastSpeech: Date.now(), answered: new Set() });
      ws.onopen = () => {
        if (!current()) return;
        send({ type: "session.update", session: {
          voice, instructions: info.instructions, tools: info.tools, tool_choice: "auto", turn_detection: { type: "server_vad" },
          audio: { input: { format: { type: "audio/pcm", rate: 24_000 } }, output: { format: { type: "audio/pcm", rate: 24_000 } } },
        } });
        const node = new AudioWorkletNode(ctx, "cap");
        ctx.createMediaStreamSource(stream).connect(node);
        let chunks: Float32Array[] = [];
        node.port.onmessage = (message: MessageEvent<Float32Array>) => {
          chunks.push(message.data);
          if (chunks.length < 8) return;
          const pcm = floatToPcm16(chunks);
          chunks = [];
          send({ type: "input_audio_buffer.append", audio: bytesToBase64(new Uint8Array(pcm.buffer)) });
        };
        add("note", "Connected. Talk now.");
      };
      ws.onmessage = (message) => { try { onEvent(JSON.parse(String(message.data)) as Record<string, unknown>); } catch { /* ignore bad frame */ } };
      ws.onclose = (event) => { if (current()) stop(event.code === 1000 ? "closed" : `closed (${event.code})`); };
      live.current.timer = window.setInterval(() => {
        const elapsed = Date.now() - live.current.startedAt;
        setSeconds(Math.floor(elapsed / 1000));
        if (elapsed > info.maxMinutes * 60_000) stop(`stopped after ${Math.round(info.maxMinutes)} minutes (time limit)`);
        else if (Date.now() - live.current.lastSpeech > IDLE_STOP_MS) stop("stopped after 3 quiet minutes");
      }, 1000);
    } catch (error) {
      if (!current()) return;
      add("note", error instanceof Error ? error.message : "Live voice could not start.");
      stop();
    }
  }

  function stop(reason?: string) {
    if (!active.current || closing.current) return;
    active.current = false;
    closing.current = true;
    epoch.current++;
    const state = live.current;
    if (state.timer) window.clearInterval(state.timer);
    state.timer = undefined;
    const ws = state.ws;
    state.ws = undefined;
    if (ws) { ws.onopen = null; ws.onmessage = null; ws.onclose = null; }
    try { ws?.close(1000); } catch { /* already closed */ }
    flushAudio();
    state.stream?.getTracks().forEach(track => track.stop());
    void state.ctx?.close().catch(() => undefined);
    state.ctx = undefined;
    state.stream = undefined;
    const restore = state.quietWasOn === false ? setQuiet(false) : Promise.resolve(null);
    state.quietWasOn = null;
    if (reason && ws) add("note", reason);
    if (ws) reportPremiumMinutes(state.startedAt);
    setPending(null);
    void Promise.all([startup.current?.catch(() => undefined), restore]).finally(() => {
      closing.current = false; startup.current = null; setRunning(false); onBusyChange?.(false);
    });
  }

  // The Voice button starts and stops the talk (one switch for every voice).
  toggle.current = () => { if (running) stop("stopped"); else start(); };

  if (available === false) return null; // no XAI_API_KEY: the panel stays out of the way

  return (
    <section className={s.panel} aria-label="Live voice">
      <h2>Live voice (Grok)</h2>
      <p className={s.panelHint}>
        Talk naturally; Bakshi does the actions. About $0.08 a minute while on, stops by itself after 15 minutes or 3 quiet minutes. Your voice goes to xAI.
      </p>
      <p className={s.panelHint}>
        <label>Voice{" "}
          <select className={s.brainField} value={voice} disabled={running}
            onChange={event => { setVoice(event.target.value); localStorage.setItem("bakshi.liveVoice", event.target.value); }}>
            {VOICES.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>{" "}
        {running
          ? <button type="button" className={s.stopBtn} onClick={() => stop("stopped")}>Stop ({Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")})</button>
          : <em>Press the Voice button to talk.</em>}
      </p>
      {pending && (
        <div role="alertdialog" aria-label="Approve action">
          <p className={s.panelHint}><strong>Approve?</strong> {pending.description} (risk: {pending.risk})</p>
          <p className={s.approvalActions}>
            <button type="button" className={s.smallBtn} onClick={() => void decide(true)}>Approve</button>{" "}
            <button type="button" className={s.smallBtn} onClick={() => void decide(false)}>Decline</button>
          </p>
        </div>
      )}
      <div aria-live="polite">
        {lines.map(line => (
          <p key={line.id} className={s.panelHint}>
            {line.who === "you" ? <strong>You: </strong> : line.who === "grok" ? <strong>Bakshi: </strong> : null}
            {line.who === "note" ? <em>{line.text}</em> : line.text}
          </p>
        ))}
      </div>
    </section>
  );
}
