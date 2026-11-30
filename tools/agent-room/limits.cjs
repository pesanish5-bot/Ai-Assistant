'use strict';
// Plan limits: notice when an agent hits its 5-hour or weekly limit, let it
// "rest" until the reset time, and read Codex's own usage numbers.
const { closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { plain } = require('./discussion.cjs');

const file = boardDir => join(boardDir, 'limits.json');
const agents = { codex: 'Codex', claude: 'Claude', deepseek: 'DeepSeek', agy: 'Antigravity' };
const nearlyFull = 95; // % of a Codex window used before we treat it as resting

// ---- Spot a limit message in any CLI's error text ----

const limitPattern = /usage limit|rate[ -]?limit|limit (?:reached|exceeded)|hit your (?:usage )?limit|reached your (?:usage )?limit|out of (?:usage|credits|quota)|quota (?:exceeded|exhausted|reached)|resource[_ ]exhausted|too many requests|\b429\b|weekly limit|5[- ]hour limit|session limit|credits? (?:exhausted|depleted)/i;

const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function clock(hours, minutes, ampm, now) {
  let h = Number(hours) % 12;
  if (!ampm) h = Number(hours);
  else if (ampm.toLowerCase().startsWith('p')) h += 12;
  const at = new Date(now);
  at.setHours(h, Number(minutes ?? 0), 0, 0);
  if (at <= now) at.setDate(at.getDate() + 1);
  return at;
}

// Returns undefined, or { kind, resetAt?: Date, reason }.
function detectLimit(message, now = new Date()) {
  const text = plain(message ?? '').replace(/\s+/g, ' ').trim();
  if (!text || !limitPattern.test(text)) return undefined;
  const kind = /week/i.test(text) ? 'weekly' : /5[- ]hour|five[- ]hour|session/i.test(text) ? '5-hour' : 'limit';
  let resetAt;
  const epoch = /\|(\d{10})\b/.exec(text) ?? /resets?_?(?:at|_at)?["':\s]+(\d{10})\b/i.exec(text);
  const span = /\b(?:in|after)\s+(?=\d)(?:(\d+)\s*(?:hours?|hrs?|h)(?![a-z]))?\s*(?:and\s+)?(?:(\d+)\s*(?:minutes?|mins?|m)(?![a-z]))?\s*(?:and\s+)?(?:(\d+)\s*(?:seconds?|secs?|s)(?![a-z]))?/i.exec(text);
  const dated = /resets?\s+(?:at\s+|on\s+)?([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?/i.exec(text);
  const timeOnly = /(?:resets?|try again)\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(text) ?? /(?:resets?|try again)\s+(?:at\s+)?(\d{1,2}):(\d{2})\b()/i.exec(text);
  if (epoch) resetAt = new Date(Number(epoch[1]) * 1000);
  else if (span && (span[1] || span[2] || span[3])) resetAt = new Date(now.getTime() + ((Number(span[1] ?? 0) * 60 + Number(span[2] ?? 0)) * 60 + Number(span[3] ?? 0)) * 1000);
  else if (dated && months.includes(dated[1].toLowerCase())) {
    resetAt = new Date(now.getFullYear(), months.indexOf(dated[1].toLowerCase()), Number(dated[2]));
    if (dated[3]) resetAt = clock(dated[3], dated[4], dated[5], resetAt);
    if (resetAt < now) resetAt.setFullYear(resetAt.getFullYear() + 1);
  } else if (timeOnly) resetAt = clock(timeOnly[1], timeOnly[2], timeOnly[3], now);
  return { kind, resetAt, reason: text.slice(0, 160) };
}

// ---- Resting state (tasks/board/limits.json) ----

function load(boardDir) {
  if (!boardDir || !existsSync(file(boardDir))) return {};
  try { return JSON.parse(readFileSync(file(boardDir), 'utf8')); } catch { return {}; }
}

function save(boardDir, state) {
  mkdirSync(boardDir, { recursive: true });
  writeFileSync(file(boardDir), `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

// When no reset time is given we try again after a while: 1 h for a 5-hour limit, 30 min otherwise.
function markResting(boardDir, agent, limit, now = new Date()) {
  const fallback = limit.kind === 'weekly' ? 6 * 60 : limit.kind === '5-hour' ? 60 : 30;
  const until = limit.resetAt && limit.resetAt > now ? limit.resetAt : new Date(now.getTime() + fallback * 60_000);
  const state = load(boardDir);
  state[agent] = { until: until.toISOString(), kind: limit.kind, reason: limit.reason, since: now.toISOString(), guessed: !limit.resetAt };
  save(boardDir, state);
  return state[agent];
}

function clear(boardDir, agent) {
  const state = load(boardDir);
  if (agent === 'all') save(boardDir, {});
  else { delete state[agent]; save(boardDir, state); }
}

// Returns the resting entry while it lasts; Codex is also resting when its own numbers say a window is nearly full.
function resting(boardDir, agent, { now = new Date(), codexUsage } = {}) {
  const entry = load(boardDir)[agent];
  if (entry && new Date(entry.until) > now) return entry;
  if (agent === 'codex') {
    const usage = codexUsage === undefined ? cachedCodexUsage(now) : codexUsage;
    const full = usage?.windows.find(w => w.usedPercent >= nearlyFull && w.resetAt > now);
    if (full) return { until: full.resetAt.toISOString(), kind: full.name, reason: `${Math.round(full.usedPercent)}% of the ${full.name} limit used`, guessed: false };
  }
  return undefined;
}

// ---- Codex's own numbers: newest rate_limits line in ~/.codex/sessions ----

function newestFiles(root, depth = 3) {
  if (!existsSync(root)) return [];
  let dirs = [root];
  for (let level = 0; level < depth; level++) {
    const next = dirs.flatMap(dir => readdirSync(dir).filter(name => /^\d+$/.test(name)).sort().reverse().slice(0, 2).map(name => join(dir, name)));
    if (!next.length) break;
    dirs = next;
  }
  return dirs.flatMap(dir => readdirSync(dir).filter(name => name.endsWith('.jsonl')).map(name => join(dir, name)))
    .map(path => ({ path, mtime: statSync(path).mtimeMs })).sort((a, b) => b.mtime - a.mtime).slice(0, 3);
}

// The last `bytes` of a file, never reading before byte `from`.
function tail(path, bytes, from = 0) {
  const fd = openSync(path, 'r');
  try {
    const { size } = fstatSync(fd);
    const start = Math.max(from, size - bytes, 0);
    const buffer = Buffer.alloc(Math.max(0, size - start));
    readSync(fd, buffer, 0, buffer.length, start);
    return buffer.toString('utf8');
  } finally { closeSync(fd); }
}

// A limit message near the end of a worker's log, if any. `from` skips earlier
// agents' output in the same log (a task's log is shared across handovers).
function detectInFile(path, now = new Date(), from = 0) {
  try { return detectLimit(tail(path, 4000, from).split(/\r?\n/).filter(line => limitPattern.test(line)).slice(-2).join(' '), now); } catch { return undefined; }
}

let usageCache ={ at: 0, value: undefined };
function cachedCodexUsage(now = new Date()) {
  if (now.getTime() - usageCache.at > 30_000) usageCache = { at: now.getTime(), value: readCodexUsage({ now }) };
  return usageCache.value;
}

// The JSON object starting at text[start] (braces counted, strings respected).
function objectAt(text, start) {
  let depth = 0, inString = false;
  for (let i = start; i < text.length && i < start + 4000; i++) {
    const c = text[i];
    if (inString) { if (c === '\\') i++; else if (c === '"') inString = false; continue; }
    if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try { return JSON.parse(text.slice(start, i + 1)); } catch { return undefined; }
    }
  }
  return undefined;
}

function readCodexUsage({ home = process.env.CODEX_HOME || join(process.env.USERPROFILE ?? '', '.codex'), now = new Date() } = {}) {
  try {
    for (const { path, mtime } of newestFiles(join(home, 'sessions'))) {
      const text = tail(path, 512 * 1024);
      const at = text.lastIndexOf('"rate_limits":{');
      if (at === -1) continue;
      const limits = objectAt(text, at + '"rate_limits":'.length);
      if (!limits) continue;
      const windows = [['5-hour', limits.primary], ['weekly', limits.secondary]].filter(([, w]) => w).map(([name, w]) => {
        const resetAt = new Date(w.resets_at * 1000);
        return { name, usedPercent: resetAt > now ? Number(w.used_percent) : 0, resetAt, minutes: w.window_minutes };
      });
      return { windows, seenAt: new Date(mtime) };
    }
  } catch { /* no readable numbers */ }
  return undefined;
}

// ---- Friendly text ----

function when(date, now = new Date()) {
  const d = new Date(date);
  const minutes = Math.max(0, Math.round((d - now) / 60_000));
  const span = minutes < 60 ? `${minutes} min` : minutes < 48 * 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${Math.round(minutes / 1440)} days`;
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${sameDay ? time : `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} ${time}`} (in ${span})`;
}

function restingText(entry, now = new Date()) {
  return `resting until ${when(entry.until, now)}${entry.guessed ? ', reset time guessed' : ''}`;
}

module.exports = { detectLimit, detectInFile, markResting, resting, clear, load, readCodexUsage, cachedCodexUsage, restingText, when, agents, nearlyFull };
