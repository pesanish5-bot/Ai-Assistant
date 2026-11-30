'use strict';
// Finds the agent CLIs on this PC and runs them. Started from Codex's
// Model Team Terminal (providers.cjs); see README.md.
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join, delimiter } = require('node:path');
const { stripVTControlCharacters } = require('node:util');

const defaultDeepSeekModel = 'opencode/deepseek-v4.1-flash-free';

function jsonLines(out) {
  return String(out ?? '').split(/\r?\n/).flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}

// Every place a CLI could live: explicit locations first, then each PATH folder.
function finder(env, exists) {
  const pathDirs = (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean);
  const npmDirs = [join(env.APPDATA ?? '', 'npm', 'node_modules'), ...pathDirs.map(dir => join(dir, 'node_modules'))];
  return {
    exe(name, ...extra) {
      return [...extra, ...pathDirs.map(dir => join(dir, `${name}.exe`))].find(file => file && exists(file));
    },
    npm(...parts) {
      return npmDirs.map(dir => join(dir, ...parts)).find(file => exists(file));
    },
  };
}

// Fresh provider objects (so one room can change its own DeepSeek model).
function discover({ env = process.env, exists = existsSync, nodePath = process.execPath } = {}) {
  const find = finder(env, exists);
  const local = env.LOCALAPPDATA ?? '';
  const home = env.USERPROFILE ?? '';

  const codexScript = find.npm('@openai', 'codex', 'bin', 'codex.js');
  const codexExe = codexScript ? undefined : find.exe('codex');
  const openCodeExe = find.exe('opencode', join(home, '.opencode', 'bin', 'opencode.exe'))
    ?? find.npm('opencode-ai', 'node_modules', 'opencode-windows-x64', 'bin', 'opencode.exe')
    ?? find.npm('opencode-windows-x64', 'bin', 'opencode.exe')
    ?? find.npm('@opencode', 'cli', 'bin', 'opencode.exe');
  const openCodeScript = openCodeExe ? undefined : find.npm('opencode-ai', 'bin', 'opencode');

  return [
    {
      id: 'codex', name: 'Codex', role: 'implementation and integration', color: 36,
      command: codexScript ? nodePath : codexExe,
      prefix: codexScript ? [codexScript] : [],
      install: 'npm install -g @openai/codex   then sign in: codex login',
      args: ['exec', '--json', '--ephemeral', '--ignore-user-config', '-c', 'features.hooks=false', '-c', 'features.shell_tool=false', '-c', 'web_search="disabled"', '--skip-git-repo-check', '--sandbox', 'read-only', '-'],
      parse: out => {
        const events = jsonLines(out);
        return {
          text: events.filter(e => e.type === 'item.completed' && e.item?.type === 'agent_message').at(-1)?.item.text,
          error: events.find(e => e.type === 'turn.failed')?.error?.message ?? events.find(e => e.type === 'error')?.message,
        };
      },
    },
    {
      id: 'claude', name: 'Claude', role: 'correctness and edge cases', color: 33,
      command: find.exe('claude', join(local, 'Microsoft', 'WinGet', 'Links', 'claude.exe'), join(home, '.local', 'bin', 'claude.exe')),
      prefix: [],
      install: 'winget install Anthropic.ClaudeCode   then sign in: /login claude',
      needsAuthCheck: true,
      args: ['--print', '--output-format', 'json', '--no-session-persistence', '--safe-mode', '--tools', '', '--strict-mcp-config', '--disable-slash-commands'],
      parse: out => {
        const result = jsonLines(out).at(-1);
        return result?.is_error ? { error: result.result } : { text: result?.result };
      },
    },
    {
      id: 'deepseek', name: 'DeepSeek', role: 'alternatives and trade-offs', color: 34,
      command: openCodeExe ?? (openCodeScript ? nodePath : undefined),
      prefix: openCodeScript ? [openCodeScript] : [],
      install: 'npm install -g opencode-ai   then sign in: opencode auth login (or use the free model, no key)',
      args: ['run', '--archived', '--standalone', '--format', 'json', '--model', env.MODEL_TEAM_DEEPSEEK_MODEL || defaultDeepSeekModel],
      parse: out => {
        const events = jsonLines(out);
        const error = events.find(e => e.type === 'error')?.error;
        return { text: events.filter(e => e.type === 'text').map(e => e.part?.text).filter(Boolean).join('\n\n'), error: error?.data?.message ?? error?.message };
      },
    },
    {
      id: 'agy', name: 'Antigravity', role: 'verification and rollout', color: 35,
      command: find.exe('agy', join(local, 'agy', 'bin', 'agy.exe')),
      prefix: [],
      install: 'install the Google Antigravity CLI (agy), then run agy once to sign in',
      args: ['--mode', 'plan', '--input-format', 'stream-json', '--output-format', 'stream-json', '--print-timeout', '80s', '--disable-slash-commands', '--settings', JSON.stringify({
        useG1Credits: false,
        allowNonWorkspaceAccess: false,
        permissions: { deny: ['read_file(*)', 'write_file(*)', 'command(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'] },
      })],
      input: prompt => JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n',
      parse: out => {
        const result = jsonLines(out).filter(e => e.event === 'result').at(-1)?.result;
        return { text: result?.response, error: result?.error };
      },
    },
    {
      // Free and offline: Ollama on this PC (installed on F:, models in F:\ultron\models\ollama).
      id: 'local', name: 'Local', role: 'a free, quick first pass', color: 32,
      command: find.exe('ollama', 'F:\\ultron\\ollama\\ollama.exe', join(local, 'Programs', 'Ollama', 'ollama.exe')),
      prefix: [],
      install: 'Ollama (see tools/agent-room/README.md: install on F:, then ollama pull gemma4:e2b)',
      model: env.ULTRON_LOCAL_MODEL || defaultLocalModel,
      args: [],
      free: true,
      chat: (provider, prompt, { signal, timeout } = {}) => ollamaChat({ model: provider.model ?? defaultLocalModel, prompt, signal, timeout }),
    },
  ];
}

// One plain line per agent for /status and start-up.
// ---- Local model through Ollama (free, offline, text only) ----

const ollamaHost = 'http://127.0.0.1:11434'; // this PC only
const defaultLocalModel = 'gemma4:e2b';

async function ollamaChat({ model, prompt, signal, timeout = 240_000, fetchFn = globalThis.fetch, host = ollamaHost }) {
  const timer = AbortSignal.timeout(timeout);
  const both = signal ? AbortSignal.any([signal, timer]) : timer;
  let response;
  try {
    response = await fetchFn(`${host}/api/chat`, {
      method: 'POST', signal: both, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], stream: false, think: false, options: { num_ctx: 8192 } }),
    });
  } catch (error) {
    if (signal?.aborted) throw new Error('Cancelled.');
    if (timer.aborted) throw new Error(`Local model timed out after ${timeout / 1000}s.`);
    throw new Error('Ollama is not running. Start "Ollama" from the Start menu.');
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 404 || /not found/i.test(data.error ?? '')) throw new Error(`Local model ${model} is not downloaded. Run: ollama pull ${model}`);
  if (!response.ok || data.error) throw new Error(`Local model error: ${String(data.error ?? response.status).slice(0, 200)}`);
  return stripVTControlCharacters(String(data.message?.content ?? '')).replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}

// undefined = ready; otherwise a short reason.
async function ollamaReadiness({ model, fetchFn = globalThis.fetch, host = ollamaHost } = {}) {
  try {
    const response = await fetchFn(`${host}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const names = ((await response.json()).models ?? []).map(m => m.name);
    return names.some(name => name === model || name === `${model}:latest`) ? undefined : `model not downloaded — run: ollama pull ${model}`;
  } catch { return 'Ollama is not running — start it from the Start menu'; }
}

function describeProvider(provider, enabled = true) {
  if (!provider.command) return `${provider.name.padEnd(12)} not installed — install with: ${provider.install}`;
  if (provider.notReady) return `${provider.name.padEnd(12)} installed, ${provider.notReady}`;
  if (provider.signedIn === false) return `${provider.name.padEnd(12)} installed, not signed in — type /login ${provider.id}`;
  const where = provider.prefix?.[0] ?? provider.command;
  return `${provider.name.padEnd(12)} ${enabled ? 'ready' : 'off  '}  ${where}`;
}

function run(provider, { args = provider.args, input = '', cwd, signal, timeout = 90_000, env } = {}) {
  if (!provider.command) return Promise.reject(new Error(`${provider.name} is not installed. Install with: ${provider.install}`));
  if (signal?.aborted) return Promise.reject(new Error('Cancelled.'));
  return new Promise((resolve, reject) => {
    const child = spawn(provider.command, [...(provider.prefix ?? []), ...args], {
      cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', ...provider.env, ...env },
    });
    let out = '', err = '', stopped = '';
    function stop(reason) {
      if (stopped) return;
      stopped = reason;
      if (process.platform === 'win32' && child.pid) {
        const killer = spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
        killer.on('error', () => child.kill());
      } else child.kill('SIGKILL');
    }
    const abort = () => stop('Cancelled.');
    const timer = setTimeout(() => stop(`Timed out after ${timeout / 1000}s.`), timeout);
    signal?.addEventListener('abort', abort, { once: true });
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8').on('data', data => {
      out += data;
      if (out.length > 2_000_000) stop('CLI returned too much output.');
    });
    child.stderr.setEncoding('utf8').on('data', data => { err = (err + data).slice(-12_000); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (stopped) reject(new Error(stopped));
      else resolve({ code, out: stripVTControlCharacters(out), err: stripVTControlCharacters(err) });
    });
    child.stdin.end(input, 'utf8');
  });
}

module.exports = { discover, describeProvider, run, jsonLines, defaultDeepSeekModel, ollamaChat, ollamaReadiness, defaultLocalModel, ollamaHost };
