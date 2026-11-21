// Warm, non-activating desktop island. Lifecycle belongs to the Python host's
// stdin pipe; closing the pipe closes this process. No tray/startup persistence.
const { app, BrowserWindow, screen, ipcMain, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const { overlayUrl, parseCommand, windowBounds, allowedRequest, buttonRects, hitTest, pipeName } = require('./policy.cjs');

const pipe = pipeName(process.env.ULTRON_ISLAND_PIPE);

const url = overlayUrl(process.env.ULTRON_LOCAL_BASE_URL || 'http://localhost:3000');
const origin = new URL(url).origin;
const data = process.env.ULTRON_DATA_DIR;
if (!data || !path.isAbsolute(data)) throw new Error('Overlay needs an absolute private data directory');
fs.mkdirSync(path.join(data, 'island-electron', 'session'), { recursive: true });
app.setPath('userData', path.join(data, 'island-electron'));
app.setPath('sessionData', path.join(data, 'island-electron', 'session'));
app.setName('Ultron Island');
app.commandLine.appendSwitch('disable-http-cache');
app.enableSandbox();

let win;
let ready = false;
let waiting = null;
let rects = [];
let pointerTimer;
let ignored = true;
const report = (event, id) => process.stdout.write(`${JSON.stringify({ event, ...(id === undefined ? {} : { id }) })}\n`);
function trusted(event) {
  return win && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame && event.senderFrame.url === url;
}
function show(command) {
  const point = command.point ? screen.screenToDipPoint(command.point) : screen.getCursorScreenPoint();
  const bounds = windowBounds(screen.getDisplayNearestPoint(point).bounds);
  win.setBounds(bounds, false);
  win.setIgnoreMouseEvents(true, { forward: true });
  ignored = true;
  win.showInactive();
  report('shown', command.id);
}
function command(value) {
  if (value.command === 'quit') { app.quit(); return; }
  if (value.command === 'hide') {
    waiting = null;
    win?.hide();
    report('hidden', value.id);
  } else if (!ready) waiting = value;
  else show(value);
}

// Commands arrive on a private named pipe, not stdin: a Windows GUI-subsystem
// Electron main process sees stdin end immediately, which used to quit the
// island before its page loaded. Exactly one client (the voice host) may
// connect; its disconnect is the lifecycle signal.
let buffer = '';
let client = null;
const server = net.createServer(socket => {
  if (client) { socket.destroy(); return; }
  client = socket;
  clearTimeout(connectTimer);
  server.close();
  socket.setEncoding('utf8');
  socket.on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
      const value = parseCommand(line);
      if (value) command(value);
    }
    if (buffer.length > 8192) app.quit();
  });
  socket.on('end', () => app.quit());
  socket.on('close', () => app.quit());
  socket.on('error', () => app.quit());
});
server.maxConnections = 1;
server.on('error', () => { report('failed'); app.quit(); });
const connectTimer = setTimeout(() => { if (!client) app.quit(); }, 30_000);
server.listen(pipe, () => report('listening'));

app.whenReady().then(async () => {
  const isolated = session.fromPartition('ultron-island'); // Memory-only cookies/cache.
  isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  isolated.setPermissionCheckHandler(() => false);
  isolated.on('will-download', event => event.preventDefault());
  isolated.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !allowedRequest(details.url, origin) }));
  win = new BrowserWindow({
    width: 520, height: 220, show: false, frame: false, transparent: true,
    backgroundColor: '#00000000', focusable: false, skipTaskbar: true,
    alwaysOnTop: true, hasShadow: false, resizable: false, maximizable: false,
    fullscreenable: false, title: 'Ultron Island [Local]',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), session: isolated,
      sandbox: true, contextIsolation: true, nodeIntegration: false,
      webSecurity: true, backgroundThrottling: false, devTools: false },
  });
  win.setMenu(null);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, target) => { if (target !== url) event.preventDefault(); });
  win.webContents.on('will-redirect', event => event.preventDefault());
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  win.webContents.on('render-process-gone', () => { report('failed'); app.quit(); });
  win.webContents.on('did-fail-load', (_event, code, _description, _url, main) => {
    if (main && code !== -3) { report('failed'); app.quit(); }
  });
  ipcMain.on('island:ready', event => {
    if (!trusted(event) || ready) return;
    ready = true; report('ready');
    if (waiting) { show(waiting); waiting = null; }
  });
  ipcMain.on('island:buttons', (event, value) => { if (trusted(event)) rects = buttonRects(value); });
  pointerTimer = setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    const cursor = screen.getCursorScreenPoint();
    const bounds = win.getBounds();
    const ignore = !hitTest({ x: cursor.x - bounds.x, y: cursor.y - bounds.y }, rects);
    if (ignore !== ignored) {
      ignored = ignore;
      win.setIgnoreMouseEvents(ignore, { forward: true });
    }
  }, 40);
  await win.loadURL(url);
}).catch(() => { report('failed'); app.quit(); });
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  clearInterval(pointerTimer);
  clearTimeout(connectTimer);
  server.close();
  client?.destroy();
});
