import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import { mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { randomBytes } from "node:crypto";

test("desktop host creates private paths, stays inactive, validates IPC and exits when the host disconnects", async () => {
  const require = createRequire(import.meta.url);
  const electron = require.resolve("electron");
  const previous = require.cache[electron];
  const previousExports = previous?.exports;
  const previousData = process.env.ULTRON_DATA_DIR;
  const previousUrl = process.env.ULTRON_LOCAL_BASE_URL;
  const previousPipe = process.env.ULTRON_ISLAND_PIPE;
  const root = mkdtempSync(path.join(tmpdir(), "ultron-island-"));
  const pipe = `\\\\.\\pipe\\ultron-island-${randomBytes(16).toString("hex")}`;
  process.env.ULTRON_DATA_DIR = root;
  process.env.ULTRON_LOCAL_BASE_URL = "http://localhost:3000";
  process.env.ULTRON_ISLAND_PIPE = pipe;
  const app = Object.assign(new EventEmitter(), {
    commandLine: { appendSwitch() {} }, setName() {}, enableSandbox() {},
    setPath(_name: string, value: string) { assert.ok(existsSync(value), "Electron requires paths to exist"); },
    whenReady: () => Promise.resolve(), quit() { app.emit("will-quit"); quits++; },
  });
  let quits = 0;
  const ipcMain = new EventEmitter();
  let options: any;
  let shown = 0;
  let hidden = 0;
  let bounds: any;
  let permissions: any;
  let win: any;
  class Window extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), {
      mainFrame: { url: "http://localhost:3000/island?overlay=1" },
      setWindowOpenHandler(handler: any) { assert.equal(handler().action, "deny"); },
    });
    constructor(input: any) { super(); options = input; win = this; }
    setMenu() {} setAlwaysOnTop() {} setIgnoreMouseEvents() {}
    setBounds(value: any) { bounds = value; }
    showInactive() { shown++; }
    hide() { hidden++; }
    isDestroyed() { return false; } isVisible() { return false; }
    loadURL(value: string) { assert.equal(value, this.webContents.mainFrame.url); return Promise.resolve(); }
  }
  const isolated = Object.assign(new EventEmitter(), {
    setPermissionRequestHandler(handler: any) { permissions = handler; },
    setPermissionCheckHandler(handler: any) { assert.equal(handler(), false); },
    webRequest: { onBeforeRequest() {} },
  });
  const write = process.stdout.write;
  const reports: string[] = [];
  let socket: net.Socket | undefined;
  const until = async (check: () => boolean, what: string) => {
    for (let i = 0; i < 300 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(check(), what);
  };
  try {
    (process.stdout as any).write = (chunk: unknown) => { reports.push(String(chunk).trim()); return true; };
    // This file runs in its own Node test worker, never in the live application.
    require("electron");
    require.cache[electron]!.exports = { app, BrowserWindow: Window, ipcMain, session: { fromPartition: () => isolated },
      screen: { screenToDipPoint: (p: any) => ({ x: p.x / 1.25, y: p.y / 1.25 }),
        getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ bounds: { x: 0, y: 0, width: 1536, height: 864 } }) } };
    require("../electron/overlay.cjs");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(options.transparent, true); assert.equal(options.focusable, false);
    assert.equal(options.webPreferences.sandbox, true); assert.equal(options.webPreferences.contextIsolation, true);
    permissions(null, "camera", (allowed: boolean) => assert.equal(allowed, false));

    await until(() => reports.some(line => line.includes('"listening"')), "overlay listens on its private pipe");
    socket = net.connect(pipe);
    await new Promise(resolve => socket!.once("connect", resolve));
    // A second client is refused: only the host that launched the island may drive it.
    const intruder = net.connect(pipe);
    await new Promise(resolve => { intruder.once("error", resolve); intruder.once("close", resolve); });
    intruder.destroy();

    socket.write('{"command":"show","id":1,"point":{"x":1200,"y":400}}\n');
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(shown, 0, "show waits for renderer readiness");
    ipcMain.emit("island:ready", { sender: win.webContents, senderFrame: { url: "https://evil.test" } });
    assert.equal(shown, 0, "untrusted frame cannot mark the renderer ready");
    ipcMain.emit("island:ready", { sender: win.webContents, senderFrame: win.webContents.mainFrame });
    assert.equal(shown, 1);
    assert.deepEqual(bounds, { x: 508, y: 0, width: 520, height: 220 });
    socket.write('{"command":"hide","id":2}\n');
    await until(() => hidden === 1, "hide arrives over the pipe");
    socket.end();
    await until(() => quits >= 1, "disconnecting the host quits the overlay");
  } finally {
    (process.stdout as any).write = write;
    socket?.destroy();
    app.emit("will-quit");
    if (previous) { previous.exports = previousExports; require.cache[electron] = previous; }
    else delete require.cache[electron];
    if (previousData === undefined) delete process.env.ULTRON_DATA_DIR; else process.env.ULTRON_DATA_DIR = previousData;
    if (previousUrl === undefined) delete process.env.ULTRON_LOCAL_BASE_URL; else process.env.ULTRON_LOCAL_BASE_URL = previousUrl;
    if (previousPipe === undefined) delete process.env.ULTRON_ISLAND_PIPE; else process.env.ULTRON_ISLAND_PIPE = previousPipe;
    rmSync(root, { recursive: true, force: true }); // Only the mkdtemp-owned test directory.
  }
});
