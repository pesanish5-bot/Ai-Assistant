// No Electron dependency: validate both native stdin and renderer IPC boundaries.
const SIZE = { width: 520, height: 220 };
function overlayUrl(raw) {
  const url = new URL(raw);
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Overlay requires a loopback HTTP origin');
  }
  return `${url.origin}/island?overlay=1`;
}
function parseCommand(line) {
  if (line.length > 8192) return null;
  try {
    const value = JSON.parse(line);
    if (!value || !['show', 'hide', 'quit'].includes(value.command)
        || Object.keys(value).some(key => !['command', 'point', 'id'].includes(key))
        || !Number.isSafeInteger(value.id) || value.id < 0) return null;
    if (value.point !== undefined && (value.command !== 'show' || !value.point
        || Object.keys(value.point).some(key => !['x', 'y'].includes(key))
        || !['x', 'y'].every(key => Number.isInteger(value.point[key]) && Math.abs(value.point[key]) <= 100000))) return null;
    return value;
  } catch { return null; }
}
function windowBounds(bounds) {
  return { x: bounds.x + Math.round((bounds.width - SIZE.width) / 2), y: bounds.y, ...SIZE };
}
function allowedRequest(raw, origin) {
  try {
    const url = new URL(raw);
    if (url.protocol === 'ws:') url.protocol = 'http:'; // Next development hot reload only.
    return url.origin === origin && !url.username && !url.password;
  } catch { return false; }
}
function buttonRects(value) {
  if (!Array.isArray(value) || value.length > 4) return [];
  return value.filter(r => r && ['x', 'y', 'width', 'height'].every(k => Number.isFinite(r[k]))
    && r.x >= 0 && r.y >= 0 && r.width > 0 && r.height > 0 && r.width <= 180 && r.height <= 48
    && r.x + r.width <= SIZE.width && r.y + r.height <= SIZE.height)
    .map(({ x, y, width, height }) => ({ x, y, width, height }));
}
function hitTest(point, rects) {
  return rects.some(r => point.x >= r.x && point.y >= r.y && point.x < r.x + r.width && point.y < r.y + r.height);
}
/** The host picks a random per-launch pipe; anything else is refused. */
function pipeName(raw) {
  if (typeof raw !== 'string' || !/^\\\\\.\\pipe\\bakshi-island-[0-9a-f]{32}$/.test(raw)) {
    throw new Error('Overlay requires a private bakshi-island pipe name');
  }
  return raw;
}
module.exports = { overlayUrl, parseCommand, windowBounds, allowedRequest, buttonRects, hitTest, pipeName };
