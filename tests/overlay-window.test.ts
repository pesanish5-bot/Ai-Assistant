import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import { mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

test("desktop host creates private paths, stays inactive, validates IPC and exits on pipe closure", async () => {
  const require = createRequire(import.meta.url);
  const electron = require.resolve("electron");
  const previous = require.cache[electron];
  const previousExports = previous?.exports;
  const previousData = process.env.ULTRON_DATA_DIR;
  const previousUrl = process.env.ULTRON_LOCAL_BASE_URL;
  const root = mkdtempSync(path.join(tmpdir(), "ultron-island-"));
  process.env.ULTRON_DATA_DIR = root;
  process.env.ULTRON_LOCAL_BASE_URL = "http://localhost:3000";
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
  const stdinData = process.stdin.listeners("data");
  const stdinEnd = process.stdin.listeners("end");
  const stdinError = process.stdin.listeners("error");
  try {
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
    process.stdin.emit("data", '{"command":"show","id":1,"point":{"x":1200,"y":400}}\n');
    assert.equal(shown, 0, "show waits for renderer readiness");
    ipcMain.emit("island:ready", { sender: win.webContents, senderFrame: { url: "https://evil.test" } });
    assert.equal(shown, 0, "untrusted frame cannot mark the renderer ready");
    ipcMain.emit("island:ready", { sender: win.webContents, senderFrame: win.webContents.mainFrame });
    assert.equal(shown, 1);
    assert.deepEqual(bounds, { x: 508, y: 0, width: 520, height: 220 });
    process.stdin.emit("data", '{"command":"hide","id":2}\n');
    assert.equal(hidden, 1);
    process.stdin.emit("end"); assert.equal(quits, 1);
  } finally {
    app.emit("will-quit");
    for (const [event, before] of [["data", stdinData], ["end", stdinEnd], ["error", stdinError]] as const) {
      for (const listener of process.stdin.listeners(event)) if (!before.includes(listener)) {
        process.stdin.removeListener(event, listener as (...args: unknown[]) => void);
      }
    }
    process.stdin.pause();
    if (previous) { previous.exports = previousExports; require.cache[electron] = previous; }
    else delete require.cache[electron];
    if (previousData === undefined) delete process.env.ULTRON_DATA_DIR; else process.env.ULTRON_DATA_DIR = previousData;
    if (previousUrl === undefined) delete process.env.ULTRON_LOCAL_BASE_URL; else process.env.ULTRON_LOCAL_BASE_URL = previousUrl;
    rmSync(root, { recursive: true, force: true }); // Only the mkdtemp-owned test directory.
  }
});
