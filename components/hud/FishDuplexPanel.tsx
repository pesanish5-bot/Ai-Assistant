"use client";

import { useEffect, useRef, useState } from "react";
import { FISH_DUPLEX_URL, FISH_SAMPLE_RATE, FishTurnGate, decodeFishFrame, encodeFishFrame, fishReplyFrame } from "@/lib/fishDuplex";
import { floatToPcm16, toolOutputFor } from "@/lib/liveVoice";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import { changeVoiceMode, readVoiceMode, VOICE_ENGINE_EVENT, VOICE_RUNNING_EVENT, VOICE_TOGGLE_EVENT, type VoiceAvailability, type VoiceMode } from "@/lib/voiceMode";
import LiveVoicePanel from "./LiveVoicePanel";
import { postPremiumVoice, reportPremiumMinutes, type PremiumVoiceState } from "@/lib/premiumVoice";
import s from "./Hud.module.css";

const CAPTURE = "registerProcessor('fish-cap',class extends AudioWorkletProcessor{process(i){if(i[0][0])this.port.postMessage(i[0][0].slice());return true}})";
type Approval = { id: string; description: string; risk: string; message: string };
interface Call {
  gate: FishTurnGate; sessionId: string; ws?: WebSocket; ctx?: AudioContext; stream?: MediaStream;
  request?: AbortController; timer?: number; playback: AudioBufferSourceNode[]; playAt: number;
  quietChanged: boolean; quietTransition?: Promise<void>; replyId?: string; heard?: string; startAt: number; lastActivity: number;
  committedAt?: number; awaitingAudio: boolean; replyEnded: boolean; ready: boolean; releaseLock?: () => void;
}

/** Picks Local, Grok or Fish. A paid voice starts only when the owner presses the Voice button. */
export default function PremiumVoicePanel() {
  const [available, setAvailable] = useState<VoiceAvailability | null>(null);
  const [mode, setMode] = useState<VoiceMode>("local");
  const [busy, setBusy] = useState(false);
  const [premium, setPremium] = useState<PremiumVoiceState | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const read = (path: string) => fetch(path, { cache: "no-store", headers: deviceAuthHeaders() })
      .then(async r => (r.ok ? await r.json() : {}) as { available?: boolean }).catch(() => ({} as { available?: boolean }));
    void Promise.all([read("/api/live-voice"), read("/api/fish-duplex")]).then(([grokState, fishState]) => {
      const state = grokState as PremiumVoiceState;
      setPremium(typeof state.enabled === "boolean" ? state : null);
      // Paid voices are offered only while the owner's switch is on.
      const on = state.enabled === true;
      const options = { grok: on && state.available === true, fish: on && fishState.available === true };
      setAvailable(options);
      const saved = readVoiceMode(localStorage.getItem("bakshi.voiceMode"));
      setMode(changeVoiceMode("local", saved, false, options));
    });
  }, []);
  // Tell the Voice button which voice it controls. With a paid voice chosen, the local voice
  // stays off so its wake word can never answer alongside it.
  useEffect(() => {
    if (available === null) return;
    window.dispatchEvent(new CustomEvent(VOICE_ENGINE_EVENT, { detail: { mode } }));
    if (mode !== "local") void fetch("/api/activation", { method: "POST", headers: { "Content-Type": "application/json", ...deviceAuthHeaders() }, body: JSON.stringify({ enabled: false }) }).catch(() => undefined);
  }, [mode, available]);
  useEffect(() => { window.dispatchEvent(new CustomEvent(VOICE_RUNNING_EVENT, { detail: { running: busy } })); }, [busy]);
  return <>
    <section className={s.panel} aria-label="Which voice">
      <h2>Which voice</h2>
      {premium && <p className={s.panelHint}>
        <button type="button" className={s.smallBtn} disabled={busy} aria-pressed={premium.enabled} onClick={() => void (async () => {
          const response = await postPremiumVoice({ action: "switch", enabled: !premium.enabled });
          const body = await response.json().catch(() => ({})) as PremiumVoiceState & { error?: string };
          if (!response.ok) { setNotice(body.error ?? "Could not change the switch."); return; }
          setNotice(""); setPremium(body);
          if (body.enabled) { location.reload(); return; } // re-check which paid voices have keys
          setMode("local"); localStorage.setItem("bakshi.voiceMode", "local"); setAvailable({ grok: false, fish: false });
        })()}>Premium voice: {premium.enabled ? "On" : "Off"}</button>{" "}
        {premium.secondsLeftToday !== null && <>Today: {Math.floor(premium.secondsLeftToday / 60)} of {premium.limits.dailyMinutes} min left</>}
        {notice && <> {notice}</>}
      </p>}
      <label className={s.panelHint}>Choose voice{" "}<select className={s.brainField} value={mode}
        disabled={busy || available === null} onChange={event => {
          if (!available) return;
          const next = changeVoiceMode(mode, event.target.value, busy, available);
          setMode(next); localStorage.setItem("bakshi.voiceMode", next);
        }}>
        <option value="local">Local voice (free speech)</option>
        <option value="grok" disabled={!available?.grok}>Grok Voice{available && !available.grok ? (premium?.enabled ? " — key required" : " — switch on first") : ""}</option>
        <option value="fish" disabled={!available?.fish}>Fish Live 3{available && !available.fish ? (premium?.enabled ? " — key required" : " — switch on first") : ""}</option>
      </select></label>
      <p className={s.panelHint}>{busy ? "Stop the current voice session before changing mode." : mode === "local"
        ? "Free local voice: the Voice button, wake word and Alt+Space."
        : "Press the Voice button (bottom of the screen) to talk; press it again to stop. The local voice stays off while a paid voice is chosen."}</p>
    </section>
    {mode === "fish" && available?.fish && <FishDuplexPanel onBusyChange={setBusy} />}
    {mode === "grok" && available?.grok && <LiveVoicePanel onBusyChange={setBusy} />}
  </>;
}

function FishDuplexPanel({ onBusyChange }: { onBusyChange: (busy: boolean) => void }) {
  const active = useRef<Call | null>(null);
  const [state, setState] = useState("Idle");
  const [running, setRunning] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [approval, setApproval] = useState<Approval | null>(null);
  const log = (line: string) => setLines(lines => [...lines.slice(-39), line]);

  function send(c: Call, frame: Record<string, unknown>) {
    if (active.current === c && c.ws?.readyState === WebSocket.OPEN) c.ws.send(encodeFishFrame(frame));
  }
  // The local voice is switched fully off (its worker stops), not just quieted: a running
  // local conversation kept answering alongside the paid voice (2026-12-20).
  async function quiet(enabled: boolean) {
    const response = await fetch("/api/activation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !enabled }) });
    if (!response.ok) throw new Error("Could not switch the local voice.");
  }
  function flush(c: Call) {
    for (const source of c.playback) { try { source.stop(); } catch { /* already ended */ } }
    c.playback = []; c.playAt = 0;
  }
  function stop(c: Call, reason = "Stopped") {
    if (active.current !== c) return;
    active.current = null;
    c.gate.interrupt(); c.request?.abort();
    clearInterval(c.timer);
    try { c.ws?.close(); } catch { /* already closed */ }
    if (c.ws) reportPremiumMinutes(c.startAt);
    flush(c);
    c.stream?.getTracks().forEach(track => track.stop());
    void c.ctx?.close().catch(() => undefined);
    // Wait for any in-flight pause before releasing the session lock; otherwise a late
    // pause or restore can change the next session's microphone state.
    void (async () => {
      await c.quietTransition?.catch(() => undefined);
      if (c.quietChanged) await quiet(false).catch(() => log("Local wake remains paused; turn Voice on manually."));
    })().finally(() => { c.releaseLock?.(); setRunning(false); onBusyChange(false); });
    setApproval(null); setState(reason);
  }
  const toggle = useRef(() => {});
  toggle.current = () => { if (active.current) stop(active.current); else void start(); };
  useEffect(() => {
    const onToggle = () => toggle.current();
    window.addEventListener(VOICE_TOGGLE_EVENT, onToggle);
    return () => window.removeEventListener(VOICE_TOGGLE_EVENT, onToggle);
  }, []);
  // Closing the HUD or navigating away ends the paid session and stops capture.
  useEffect(() => () => { if (active.current) stop(active.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function valid(c: Call) { return active.current === c; }
  function play(c: Call, bytes: Uint8Array) {
    if (!c.ctx || !bytes.length || bytes.length % 2) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const samples = new Float32Array(bytes.length / 2);
    let audible = false;
    for (let i = 0; i < samples.length; i++) {
      samples[i] = view.getInt16(i * 2, true) / 32768;
      if (Math.abs(samples[i]) > 0.003) audible = true;
    }
    // Fish sends a continuous output clock including silence. Only count audible PCM as first audio.
    if (audible) {
      setState("Speaking");
      if (c.awaitingAudio && c.committedAt !== undefined) {
        log(`Committed transcript → first audible audio frame: ${Math.round(performance.now() - c.committedAt)} ms`);
        c.awaitingAudio = false;
      }
    }
    if (!audible && !c.playback.length) return;
    if (c.playAt - c.ctx.currentTime > 1.5) { stop(c, "Audio playback backlog; stopped safely"); return; }
    const buffer = c.ctx.createBuffer(1, samples.length, FISH_SAMPLE_RATE);
    buffer.copyToChannel(samples, 0);
    const source = c.ctx.createBufferSource(); source.buffer = buffer; source.connect(c.ctx.destination);
    c.playAt = Math.max(c.playAt, c.ctx.currentTime + 0.03);
    source.start(c.playAt); c.playAt += buffer.duration; c.playback.push(source);
    source.onended = () => {
      c.playback = c.playback.filter(item => item !== source);
      if (valid(c) && c.replyEnded && c.playback.length === 0) setState("Listening");
    };
  }

  async function brain(c: Call, message: string, generation: number, confirmationId?: string) {
    c.request?.abort(); const ctrl = new AbortController(); c.request = ctrl;
    setState("Thinking");
    let spoken = "Bakshi could not finish that request.";
    try {
      const heard = c.heard; c.heard = undefined;
      const response = await fetch("/api/bakshi", { method: "POST", headers: { "Content-Type": "application/json" },
        signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(60_000)]),
        body: JSON.stringify({ message, sessionId: c.sessionId, source: "voice", ...(heard !== undefined ? { interruptedReply: heard } : {}),
          ...(confirmationId ? { confirmationId } : {}) }) });
      const result = toolOutputFor(await response.json());
      if (!valid(c) || !c.gate.current(generation)) return;
      if (result.approval) {
        setApproval({ ...result.approval, message });
        spoken = "Please review the approval on your screen.";
      } else spoken = response.ok ? result.output : "Bakshi could not finish that request. Check the Brain settings.";
    } catch { if (!valid(c) || !c.gate.current(generation)) return; }
    if (!valid(c) || !c.gate.current(generation)) return;
    c.replyId = `r-${crypto.randomUUID()}`; c.replyEnded = false;
    log(`Bakshi: ${spoken}`);
    send(c, fishReplyFrame(c.replyId, spoken));
  }
  function decision(accepted: boolean) {
    const c = active.current, item = approval;
    setApproval(null);
    if (!c || !item) return;
    const turn = c.gate.claim({ type: "turn.committed", kind: "turn", turn_id: crypto.randomUUID(), text: item.message });
    if (!turn) return;
    if (accepted) void brain(c, item.message, turn.generation, item.id);
    else { c.replyId = `r-${crypto.randomUUID()}`; c.replyEnded = false; send(c, fishReplyFrame(c.replyId, "Okay, cancelled.")); }
  }

  function capture(c: Call) {
    if (!c.ctx || !c.stream) return;
    const node = new AudioWorkletNode(c.ctx, "fish-cap");
    const mute = c.ctx.createGain(); mute.gain.value = 0;
    c.ctx.createMediaStreamSource(c.stream).connect(node); node.connect(mute).connect(c.ctx.destination);
    let chunks: Float32Array[] = [];
    node.port.onmessage = (event: MessageEvent<Float32Array>) => {
      if (!valid(c) || !c.ready) return;
      chunks.push(event.data);
      if (chunks.length < 8) return;
      if (!c.ws || c.ws.bufferedAmount > 128_000) { stop(c, "Microphone connection could not keep up"); return; }
      const pcm = floatToPcm16(chunks); chunks = [];
      send(c, { type: "audio", data: new Uint8Array(pcm.buffer) });
    };
  }

  function frame(c: Call, raw: unknown) {
    if (!valid(c) || !(raw instanceof ArrayBuffer)) return;
    const event = decodeFishFrame(raw);
    if (!event) { stop(c, "Fish sent an invalid audio frame"); return; }
    if (event.type === "session.started" && !c.ready) {
      const audio = event.audio as Record<string, unknown> | undefined;
      if (audio?.sample_rate !== FISH_SAMPLE_RATE || audio.output_sample_rate !== FISH_SAMPLE_RATE) { stop(c, "Unexpected Fish audio format"); return; }
      c.ready = true; c.lastActivity = Date.now(); setState("Listening"); capture(c); return;
    }
    if (event.type === "audio" && event.data instanceof Uint8Array) { play(c, event.data); return; }
    if (event.type === "turn.interim" || event.type === "turn.eager" || event.type === "turn.speech_started") c.lastActivity = Date.now();
    const turn = c.gate.claim(event);
    if (turn) {
      c.lastActivity = Date.now(); c.committedAt = performance.now(); c.awaitingAudio = false;
      setApproval(null); log(`You: ${turn.text}`);
      void brain(c, turn.text, turn.generation); return;
    }
    if (event.type === "reply.started" && event.reply_id === c.replyId) {
      c.awaitingAudio = true; c.replyEnded = false; return;
    }
    if (event.type === "reply.interrupted") {
      if (c.replyId && event.reply_id !== c.replyId) return;
      flush(c); setState("Listening"); c.awaitingAudio = false;
      if (event.reply_id === c.replyId && typeof event.heard_text === "string") c.heard = event.heard_text.slice(0, 12_000);
      return;
    }
    if (event.type === "reply.done") {
      if (c.replyId && event.reply_id !== c.replyId) return;
      if (event.reply_id === c.replyId && event.status === "interrupted" && typeof event.heard_text === "string") c.heard = event.heard_text.slice(0, 12_000);
      c.replyEnded = true;
      if (!c.playback.length) setState("Listening");
      return;
    }
    if (event.type === "session.ending" || event.type === "session.ended" || event.type === "error") stop(c, "Fish ended the session; try again or check credits and scopes");
  }

  async function start() {
    if (active.current) return;
    const c: Call = { gate: new FishTurnGate(), sessionId: `fish-${crypto.randomUUID()}`, playback: [], playAt: 0,
      quietChanged: false, ready: false, startAt: Date.now(), lastActivity: Date.now(), awaitingAudio: false, replyEnded: true };
    active.current = c; setRunning(true); onBusyChange(true); setState("Connecting"); setLines([]);
    try {
      if (!navigator.locks) throw new Error("This browser cannot safely reserve the paid voice session.");
      const acquired = await new Promise<boolean>(resolve => {
        void navigator.locks.request("bakshi-fish-live", { ifAvailable: true }, async lock => {
          if (!lock || !valid(c)) { resolve(false); return; }
          await new Promise<void>(release => { c.releaseLock = release; resolve(true); });
        }).catch(() => resolve(false));
      });
      if (!valid(c)) return;
      if (!acquired) throw new Error("A Fish voice session is already active in another tab.");
      const prior = await fetch("/api/activation", { cache: "no-store" });
      if (!prior.ok) throw new Error("Could not check the local voice.");
      const { enabled: localOn } = await prior.json() as { enabled?: boolean };
      if (typeof localOn !== "boolean") throw new Error("Local voice state is unavailable.");
      if (!valid(c)) return;
      if (localOn) {
        c.quietTransition = quiet(true).then(() => { c.quietChanged = true; });
        await c.quietTransition;
        if (!valid(c)) return;
      }
      const ctx = new AudioContext({ sampleRate: FISH_SAMPLE_RATE }); c.ctx = ctx;
      if (ctx.sampleRate !== FISH_SAMPLE_RATE) throw new Error("The browser could not open 24 kHz audio.");
      await ctx.resume();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      if (!valid(c)) { stream.getTracks().forEach(track => track.stop()); return; }
      c.stream = stream;
      const module = URL.createObjectURL(new Blob([CAPTURE], { type: "text/javascript" }));
      try { await ctx.audioWorklet.addModule(module); } finally { URL.revokeObjectURL(module); }
      if (!valid(c)) return;
      const response = await fetch("/api/fish-duplex", { method: "POST" });
      const data = await response.json() as { token?: string; maxSeconds?: number; error?: string };
      if (!valid(c)) return;
      if (!response.ok || !data.token) throw new Error(data.error ?? "Fish token could not be created.");
      const ws = new WebSocket(FISH_DUPLEX_URL, ["bearer", data.token]); ws.binaryType = "arraybuffer"; c.ws = ws;
      c.startAt = Date.now(); c.lastActivity = c.startAt;
      ws.onopen = () => send(c, { type: "session.start", audio: { encoding: "pcm_s16le", sample_rate: FISH_SAMPLE_RATE, noise_cancellation: true },
        turns: { eager: false, interim: true, backchannel: true }, keyterms: ["Bakshi", "Gemini", "GitHub"] });
      ws.onmessage = message => frame(c, message.data);
      ws.onerror = () => stop(c, "Fish connection failed. Check credits, API scopes and network.");
      ws.onclose = () => stop(c, "Fish session closed");
      c.timer = window.setInterval(() => {
        const elapsed = Date.now() - c.startAt;
        if ((!c.ready && elapsed > 15_000) || elapsed >= (data.maxSeconds ?? 300) * 1000 || Date.now() - c.lastActivity > 90_000) stop(c, "Session stopped automatically to limit spending");
      }, 1000);
    } catch (error) { stop(c, error instanceof Error ? error.message : "Fish voice could not start."); }
  }

  return <section className={s.panel} aria-label="Fish Live 3 voice preview">
    <h2>Live voice (Fish Live 3)</h2>
    <p className={s.panelHint}>Experimental English voice. Microphone audio and spoken text go to Fish Audio. Your existing brain handles replies and approvals. Starts from the Voice button, stops after five minutes or 90 quiet seconds ($1/session hour + brain costs). Avoid private information while testing.</p>
    <p className={s.panelHint} role="status">{state}</p>
    {running && <button className={s.stopBtn} onClick={() => { if (active.current) stop(active.current); }}>Stop Fish voice</button>}
    {approval && <div role="alertdialog" aria-label="Approval needed"><p>Approve {approval.description} ({approval.risk})?</p>
      <button className={s.smallBtn} onClick={() => decision(true)}>Approve</button>{" "}<button className={s.smallBtn} onClick={() => decision(false)}>Decline</button></div>}
    <div aria-live="polite">{lines.map((line, index) => <p className={s.panelHint} key={index}>{line}</p>)}</div>
  </section>;
}
