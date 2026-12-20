"use client";

import { useEffect, useRef, useState } from "react";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import { bytesToBase64, floatToPcm16, pcm16Base64ToFloat, toolCallFrom, toolOutputFor } from "@/lib/liveVoice";
import s from "./Hud.module.css";

interface SessionInfo { host: string; model: string; token: string; instructions: string; tools: unknown[]; maxMinutes: number }
interface Line { id: number; who: "you" | "grok" | "note"; text: string }
interface PanelState { available: boolean; enabled: boolean; limits: { sessionMinutes: number; dailyMinutes: number | null }; secondsLeftToday: number | null }
interface Pending { id: string; description: string; risk: string; message: string }

const VOICES = ["eve", "ara", "leo", "rex", "sal", "luna", "iris", "orion", "helix", "celeste", "naksh", "atlas"];
const IDLE_STOP_MS = 3 * 60_000;
const CAPTURE = "registerProcessor('cap',class extends AudioWorkletProcessor{process(i){if(i[0][0])this.port.postMessage(i[0][0].slice());return true}})";

/** Premium live voice: Grok hears and speaks; Bakshi's brain does the work (approvals by click only). */
export default function LiveVoicePanel() {
  const [panel, setPanel] = useState<PanelState | null>(null);
  const available = panel === null ? null : panel.available;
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

  useEffect(() => {
    setVoice(localStorage.getItem("bakshi.liveVoice") ?? "eve");
    void refresh();
    return () => stop("closed");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function refresh() {
    try {
      const response = await fetch("/api/live-voice", { cache: "no-store", headers: deviceAuthHeaders() });
      setPanel(response.ok ? await response.json() as PanelState : null);
    } catch { setPanel(null); }
  }

  async function post(body: Record<string, unknown>): Promise<Response> {
    return fetch("/api/live-voice", { method: "POST", headers: { "Content-Type": "application/json", ...deviceAuthHeaders() }, body: JSON.stringify(body) });
  }

  async function toggle() {
    if (!panel) return;
    const response = await post({ action: "switch", enabled: !panel.enabled });
    if (response.ok) setPanel(await response.json() as PanelState);
    else add("note", ((await response.json().catch(() => ({}))) as { error?: string }).error ?? "Could not change the switch.");
  }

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

  async function setQuiet(enabled: boolean): Promise<boolean | null> {
    try {
      const before = await fetch("/api/quiet-mode", { cache: "no-store", headers: deviceAuthHeaders() }).then(r => r.json() as Promise<{ enabled: boolean }>);
      if (before.enabled !== enabled) {
        await fetch("/api/quiet-mode", { method: "POST", headers: { "Content-Type": "application/json", ...deviceAuthHeaders() }, body: JSON.stringify({ enabled }) });
      }
      return before.enabled;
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
    if (live.current.answered.has(callId)) return;
    live.current.answered.add(callId);
    let output = "Unknown tool.";
    if (name === "ask_bakshi" && request) {
      add("note", `Asking Bakshi: ${request}`);
      try {
        const result = await askBakshi(request);
        output = result.output;
        if (result.approval) setPending({ ...result.approval, message: request });
      } catch { output = "Bakshi did not answer in time."; }
    }
    send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: callId, output } });
    send({ type: "response.create" });
  }

  async function decide(approve: boolean) {
    const item = pending;
    setPending(null);
    if (!item) return;
    let text = "The user declined the action on screen. Nothing was done.";
    if (approve) {
      try { text = `The user approved on screen. Result: ${(await askBakshi(item.message, item.id)).output}`; }
      catch { text = "The approved action did not finish in time."; }
    }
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

  async function start() {
    setRunning(true);
    setLines([]);
    setPending(null);
    try {
      const response = await post({ action: "start" });
      const info = await response.json() as SessionInfo & { error?: string };
      if (!response.ok) throw new Error(info.error ?? "Live voice could not start.");
      const ctx = new AudioContext({ sampleRate: 24_000 });
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
      await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([CAPTURE], { type: "text/javascript" })));
      const ws = new WebSocket(`wss://${info.host}/v1/realtime?model=${encodeURIComponent(info.model)}`, [`xai-client-secret.${info.token}`]);
      Object.assign(live.current, { ws, ctx, stream, startedAt: Date.now(), lastSpeech: Date.now(), answered: new Set() });
      live.current.quietWasOn = await setQuiet(true); // pause the local wake word so two voices don't answer
      ws.onopen = () => {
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
      ws.onclose = (event) => stop(event.code === 1000 ? "closed" : `closed (${event.code}${event.reason ? `: ${event.reason}` : ""})`);
      live.current.timer = window.setInterval(() => {
        const elapsed = Date.now() - live.current.startedAt;
        setSeconds(Math.floor(elapsed / 1000));
        if (elapsed > info.maxMinutes * 60_000) stop(`stopped after ${Math.round(info.maxMinutes)} minutes (time limit)`);
        else if (Date.now() - live.current.lastSpeech > IDLE_STOP_MS) stop("stopped after 3 quiet minutes");
      }, 1000);
    } catch (error) {
      add("note", error instanceof Error ? error.message : "Live voice could not start.");
      stop();
    }
  }

  function stop(reason?: string) {
    const state = live.current;
    if (state.timer) window.clearInterval(state.timer);
    state.timer = undefined;
    const ws = state.ws;
    state.ws = undefined;
    try { ws?.close(1000); } catch { /* already closed */ }
    flushAudio();
    state.stream?.getTracks().forEach(track => track.stop());
    void state.ctx?.close().catch(() => undefined);
    state.ctx = undefined;
    state.stream = undefined;
    if (state.quietWasOn === false) void setQuiet(false);
    state.quietWasOn = null;
    if (reason && ws) add("note", reason);
    if (ws) void post({ action: "end", seconds: Math.round((Date.now() - state.startedAt) / 1000) }).then(() => refresh()).catch(() => undefined);
    setRunning(false);
  }

  if (!panel?.available) return null; // no XAI_API_KEY (or not loaded yet): the panel stays out of the way
  const left = panel.secondsLeftToday;

  return (
    <section className={s.panel} aria-label="Live voice">
      <h2>Live voice (Grok)</h2>
      <p className={s.panelHint}>
        Talk naturally; Bakshi does the actions. About $0.08 a minute while on; stops by itself after {panel.limits.sessionMinutes} minutes or 3 quiet minutes. Your voice goes to xAI.
      </p>
      <p className={s.panelHint}>
        <button type="button" className={s.smallBtn} disabled={running} aria-pressed={panel.enabled} onClick={() => void toggle()}>
          Premium voice: {panel.enabled ? "On" : "Off"}
        </button>{" "}
        {left !== null && <>Today: {Math.floor(left / 60)} of {panel.limits.dailyMinutes} min left</>}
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
          : <button type="button" className={s.smallBtn} disabled={!panel.enabled || left === 0} onClick={() => void start()}>Start talking</button>}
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
