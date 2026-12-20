/**
 * Premium voice step 0 (docs/PREMIUM-VOICE-PLAN.md): talk to Grok Voice in the browser.
 *
 *   node --env-file-if-exists=.env.local scripts/grok-voice-test.mjs
 *   then open http://127.0.0.1:3199 in Edge or Chrome
 *
 * Needs XAI_API_KEY in .env.local. The key stays in this Node process: the page only
 * gets a short-lived token. Costs about $0.08 per minute of talk. Nothing is saved.
 */
import { createServer } from "node:http";

const PORT = 3199;
const HOSTS = ["api.x.ai", "api.grok.com"]; // docs moved from x.ai to grok.com; try both
const MODEL = process.env.GROK_VOICE_MODEL || "grok-voice-latest";

async function mintToken() {
  const key = process.env.XAI_API_KEY;
  if (!key) throw new Error("XAI_API_KEY is not set in .env.local");
  const errors = [];
  for (const host of HOSTS) {
    for (const body of [{ expires_after: { anchor: "created_at", seconds: 600 } }, {}]) {
      try {
        const res = await fetch(`https://${host}/v1/realtime/client_secrets`, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const text = await res.text();
        if (!res.ok) { errors.push(`${host} ${res.status}: ${text.slice(0, 200)}`); continue; }
        const json = JSON.parse(text);
        const value = json.value ?? json.client_secret?.value ?? json.token;
        if (typeof value === "string") return { host, value, model: MODEL };
        errors.push(`${host}: no token in reply`);
      } catch (error) {
        errors.push(`${host}: ${error.message}`);
      }
    }
  }
  throw new Error(errors.join(" | "));
}

const PAGE = String.raw`<!doctype html><meta charset="utf-8"><title>Grok voice test</title>
<style>body{font:16px system-ui;max-width:760px;margin:2em auto;padding:0 1em}button{font-size:18px;padding:.5em 1.2em}
#log{white-space:pre-wrap;background:#f4f4f4;padding:1em;border-radius:8px;height:22em;overflow:auto}.u{color:#155}.a{color:#606}.t{color:#888}</style>
<h2>Grok voice test (Bakshi step 0)</h2>
<p>Voice <select id="voice"></select> <button id="go">Start talking</button> <button id="stop" disabled>Stop</button></p>
<p class="t">Use headphones if it hears itself. About $0.08 a minute while connected; stops by itself after 15 minutes or 3 quiet minutes. Closing the tab also stops it. Nothing is saved.</p>
<div id="log"></div>
<script>
const VOICES="eve ara leo rex sal luna iris orion helix carina celeste naksh atlas".split(" ");
for(const v of VOICES){const o=document.createElement("option");o.textContent=v;voice.append(o)}
const INSTRUCTIONS="You are Bakshi, a warm, caring personal assistant and study companion for an Indian student. "+
"Speak naturally in one or two short sentences unless asked for detail. Reply in the language the user speaks: English, Hindi, Bengali, or their mix. "+
"Care how the user feels; be honest, and disagree kindly like a family member would instead of agreeing with everything. "+
"For study questions, give a hint first and let the student try before giving the full answer. No lists, no emojis.";
let timer,startedAt=0,lastSpeech=0,ws,ctx,stream,node,sources=[],playAt=0,stopAt=0,firstAudio=true,aLine=null;
const log=(cls,text)=>{const d=document.createElement("div");d.className=cls;d.textContent=text;logEl().append(d);logEl().scrollTop=1e9;return d};
const logEl=()=>document.getElementById("log");
const b64=(buf)=>{let s="";const u=new Uint8Array(buf);for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode(...u.subarray(i,i+0x8000));return btoa(s)};
function play(base64){
  const bin=atob(base64),n=bin.length>>1,f=new Float32Array(n);
  for(let i=0;i<n;i++){let v=bin.charCodeAt(2*i)|(bin.charCodeAt(2*i+1)<<8);if(v>32767)v-=65536;f[i]=v/32768}
  const buf=ctx.createBuffer(1,n,24000);buf.copyToChannel(f,0);
  const s=ctx.createBufferSource();s.buffer=buf;s.connect(ctx.destination);
  playAt=Math.max(playAt,ctx.currentTime+0.02);s.start(playAt);playAt+=buf.duration;sources.push(s);
  s.onended=()=>{sources=sources.filter(x=>x!==s)};
}
function flush(){for(const s of sources){try{s.stop()}catch{}}sources=[];playAt=0}
go.onclick=async()=>{
  go.disabled=true;log("t","Getting a token...");
  const r=await fetch("/token",{method:"POST"});const tok=await r.json();
  if(!r.ok){log("t","Token failed: "+tok.error);go.disabled=false;return}
  ctx=new AudioContext({sampleRate:24000});
  stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}});
  const worklet="registerProcessor('cap',class extends AudioWorkletProcessor{process(i){if(i[0][0])this.port.postMessage(i[0][0].slice());return true}})";
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([worklet],{type:"text/javascript"})));
  ws=new WebSocket("wss://"+tok.host+"/v1/realtime?model="+encodeURIComponent(tok.model),["xai-client-secret."+tok.value]);
  ws.onopen=()=>{
    ws.send(JSON.stringify({type:"session.update",session:{voice:voice.value,instructions:INSTRUCTIONS,turn_detection:{type:"server_vad"},
      audio:{input:{format:{type:"audio/pcm",rate:24000}},output:{format:{type:"audio/pcm",rate:24000}}}}}));
    node=new AudioWorkletNode(ctx,"cap");ctx.createMediaStreamSource(stream).connect(node);
    let pending=[];node.port.onmessage=(e)=>{pending.push(e.data);if(pending.length<8)return;
      const len=pending.reduce((a,x)=>a+x.length,0),pcm=new Int16Array(len);let o=0;
      for(const ch of pending)for(const v of ch)pcm[o++]=Math.max(-32768,Math.min(32767,v*32768));pending=[];
      if(ws.readyState===1)ws.send(JSON.stringify({type:"input_audio_buffer.append",audio:b64(pcm.buffer)}))};
    startedAt=lastSpeech=Date.now();timer=setInterval(()=>{if(Date.now()-startedAt>15*60e3){log("t","Stopped after 15 minutes (cost limit).");end()}else if(Date.now()-lastSpeech>3*60e3){log("t","Stopped after 3 quiet minutes.");end()}},1000);
    stop.disabled=false;log("t","Connected to "+tok.host+" ("+tok.model+"). Talk now.");
  };
  ws.onmessage=(e)=>{const m=JSON.parse(e.data);
    switch(m.type){
      case "input_audio_buffer.speech_started":flush();lastSpeech=Date.now();break;
      case "input_audio_buffer.speech_stopped":stopAt=performance.now();firstAudio=true;aLine=null;break;
      case "response.output_audio.delta":case "response.audio.delta":
        if(firstAudio&&stopAt){log("t","  reply started after "+Math.round(performance.now()-stopAt)+" ms");firstAudio=false}play(m.delta);break;
      case "conversation.item.input_audio_transcription.completed":log("u","You: "+m.transcript);break;
      case "response.output_audio_transcript.delta":case "response.audio_transcript.delta":
        if(!aLine)aLine=log("a","Grok: ");aLine.textContent+=m.delta;break;
      case "response.done":aLine=null;break;
      case "error":log("t","Error: "+JSON.stringify(m.error||m));break;
    }};
  ws.onclose=(e)=>{log("t","Closed ("+e.code+(e.reason?": "+e.reason:"")+")");end()};
};
function end(){clearInterval(timer);try{ws&&ws.close()}catch{}flush();stream&&stream.getTracks().forEach(t=>t.stop());ctx&&ctx.close();ws=ctx=stream=null;go.disabled=false;stop.disabled=true}
stop.onclick=end;
</script>`;

createServer(async (req, res) => {
  // Only this PC's own address: a website using DNS tricks can't get a token.
  if (!/^(127\.0\.0\.1|localhost):3199$/.test(req.headers.host ?? "")) return void res.writeHead(403).end();
  if (req.method === "POST" && req.url === "/token") {
    try {
      const token = await mintToken();
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(token));
    } catch (error) {
      res.writeHead(502, { "Content-Type": "application/json" }).end(JSON.stringify({ error: error.message }));
    }
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(PAGE);
}).listen(PORT, "127.0.0.1", () => console.log(`Grok voice test: open http://127.0.0.1:${PORT} (Ctrl+C to stop)`));
