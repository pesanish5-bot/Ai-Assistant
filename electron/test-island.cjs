// Opt-in integration test: real Electron + real localhost page, fixture SSE.
// Does not touch live conversation, voice switches, approvals or microphone.
const { app, BrowserWindow, session, net } = require('electron');
const nodeNet = require('node:net');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const output = process.env.BAKSHI_ISLAND_TEST_OUTPUT;
if (!output || !path.isAbsolute(output)) throw new Error('Set an absolute test output directory');
const streams = new Set();
const encoder = new TextEncoder();
let sequence = 0;
let conversation = { messages: [], pending: null };
let snapshot = { generation: 'island-test', sequence: 0, events: [], event: null };
let actions = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function send(event, data) {
  for (const stream of streams) stream.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
}
function voice(name, payload) {
  const event = { name, payload, timestamp: Date.now() / 1000 };
  snapshot = { generation: 'island-test', sequence: ++sequence, events: [event], event };
  send('interaction', snapshot);
}
async function waitFor(check, description) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await sleep(100);
  }
  throw new Error(`Timed out: ${description}`);
}

app.whenReady().then(() => {
  session.fromPartition('bakshi-island').protocol.handle('http', request => {
    const url = new URL(request.url);
    if (url.pathname === '/api/hud-stream') {
      let controller;
      const body = new ReadableStream({
        start(c) {
          controller = c; streams.add(c);
          c.enqueue(encoder.encode(`event: conversation\ndata: ${JSON.stringify(conversation)}\n\n`));
          c.enqueue(encoder.encode(`event: interaction\ndata: ${JSON.stringify(snapshot)}\n\n`));
        },
        cancel() { streams.delete(controller); },
      });
      request.signal.addEventListener('abort', () => streams.delete(controller));
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    }
    if (url.pathname.startsWith('/api/')) {
      actions.push({ path: url.pathname, method: request.method });
      return Response.json({ status: 'ok' });
    }
    return net.fetch(request, { bypassCustomProtocolHandlers: true });
  });
});
require('./overlay.cjs');

app.whenReady().then(async () => {
  try {
    await waitFor(() => BrowserWindow.getAllWindows().length, 'window');
    // Drive the island exactly like the voice host: over its private named pipe.
    const host = nodeNet.connect(process.env.BAKSHI_ISLAND_PIPE);
    await new Promise((resolve, reject) => { host.once('connect', resolve); host.once('error', reject); });
    const win = BrowserWindow.getAllWindows()[0];
    const errors = [];
    win.webContents.on('console-message', details => {
      if (details.level === 'error') errors.push(details.message);
    });
    await waitFor(async () => (await win.webContents.executeJavaScript('Boolean(document.querySelector("[data-island-ready]"))')).valueOf(), 'React hydration');
    await waitFor(() => streams.size === 2, 'voice + conversation streams');
    const prefs = win.webContents.getLastWebPreferences();
    assert.equal(prefs.sandbox, true); assert.equal(prefs.contextIsolation, true);
    assert.equal(prefs.nodeIntegration, false); assert.equal(win.isFocusable(), false);
    assert.equal(await win.webContents.executeJavaScript('typeof window.require'), 'undefined');
    assert.equal(await win.webContents.executeJavaScript('getComputedStyle(document.body).backgroundColor'), 'rgba(0, 0, 0, 0)');
    host.write('{"command":"show","id":100}\n');
    await waitFor(() => win.isVisible(), 'showInactive');
    assert.equal(win.isFocused(), false);
    const state = () => win.webContents.executeJavaScript('document.querySelector("[data-state]")?.getAttribute("data-state")');
    fs.mkdirSync(output, { recursive: true });
    for (const mode of ['listening', 'thinking', 'speaking']) {
      voice(`voice.${mode}`, { active: true });
      if (mode === 'listening') voice('voice.audio_level', { level: 0.65 });
      if (mode === 'speaking') {
        conversation = { messages: [{ role: 'assistant', text: 'The desktop island is connected. Your main HUD is unchanged.' }], pending: null };
        send('conversation', conversation);
      }
      await waitFor(async () => await state() === (mode === 'speaking' ? 'reply' : mode), mode);
      await sleep(1000);
      fs.writeFileSync(path.join(output, `${mode}.png`), (await win.webContents.capturePage()).toPNG());
      voice(`voice.${mode}`, { active: false });
    }
    conversation.pending = { id: 'fixture-only', message: 'fixture', description: 'Read the approved test project outline.', risk: 'read', scope: 'test', expiresAt: new Date(Date.now() + 60000).toISOString() };
    send('conversation', conversation);
    await waitFor(async () => await state() === 'approval', 'approval');
    await sleep(1000);
    fs.writeFileSync(path.join(output, 'approval.png'), (await win.webContents.capturePage()).toPNG());
    // Real native mouse messages at button coordinates; the request is intercepted above.
    const rect = await win.webContents.executeJavaScript(`(() => { const r = [...document.querySelectorAll('button')].find(b => b.textContent === 'Allow once').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(rect.x), y: Math.round(rect.y), button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(rect.x), y: Math.round(rect.y), button: 'left', clickCount: 1 });
    await waitFor(() => actions.some(a => a.path === '/api/bakshi' && a.method === 'POST'), 'existing approval request');
    assert.equal(win.isFocused(), false);
    assert.deepEqual(errors, []);
    host.write('{"command":"hide","id":101}\n');
    await waitFor(() => !win.isVisible(), 'hide');
    console.log('ISLAND_SMOKE_PASS sandbox transparency voice-states approval no-focus show/hide');
    app.exit(0);
  } catch (error) {
    console.error('ISLAND_SMOKE_FAIL', error.message);
    app.exit(1);
  }
});
