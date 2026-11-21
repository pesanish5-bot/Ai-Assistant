import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { overlayUrl, parseCommand, windowBounds, allowedRequest, buttonRects, hitTest, pipeName } = require("../electron/policy.cjs");

test("island only accepts a credential-free loopback origin", () => {
  assert.equal(overlayUrl("http://localhost:3000"), "http://localhost:3000/island?overlay=1");
  for (const url of ["https://evil.test", "http://localhost.evil.test", "http://u:p@localhost:3000", "http://localhost:3000/other", "http://localhost:3000?key=secret"]) {
    assert.throws(() => overlayUrl(url));
  }
});

test("pipe commands cannot execute arbitrary actions or supply URLs", () => {
  assert.deepEqual(parseCommand('{"command":"show","id":1,"point":{"x":-1200,"y":400}}'),
    { command: "show", id: 1, point: { x: -1200, y: 400 } });
  for (const text of ['{"command":"exec"}', '{"command":"show","url":"https://evil.test"}', '{"command":"show","point":{"x":"1","y":2}}', "null", "not json", "x".repeat(8193)]) {
    assert.equal(parseCommand(text), null);
  }
  assert.equal(parseCommand('{"command":"hide","id":2}').command, "hide");
});

test("island is flush with monitor top in DIP, including negative origins", () => {
  assert.deepEqual(windowBounds({ x: -1536, y: -200, width: 1536, height: 864 }),
    { x: -1028, y: -200, width: 520, height: 220 });
});

test("overlay network is local-only; navigation cannot leave island", () => {
  const origin = "http://localhost:3000";
  assert.ok(allowedRequest("http://localhost:3000/api/hud-stream", origin));
  assert.ok(allowedRequest("ws://localhost:3000/_next/webpack-hmr", origin));
  assert.ok(!allowedRequest("https://external.test/font.woff2", origin));
  assert.ok(!allowedRequest("http://127.0.0.1:7777/private", origin));
});

test("only bounded action rectangles catch clicks; blank desktop remains click-through", () => {
  const rects = buttonRects([{ x: 120, y: 100, width: 100, height: 32 }]);
  assert.ok(hitTest({ x: 130, y: 110 }, rects));
  assert.ok(!hitTest({ x: 5, y: 5 }, rects));
  assert.deepEqual(buttonRects([{ x: 0, y: 0, width: 520, height: 220 }]), []);
  assert.deepEqual(buttonRects([{ x: -1, y: 0, width: 10, height: 10 }]), []);
  assert.deepEqual(buttonRects(null), []);
});

test("commands only come from the host's random per-launch pipe", () => {
  const prefix = String.raw`\\.\pipe\ultron-island-`;
  const good = prefix + "a1".repeat(16);
  assert.equal(pipeName(good), good);
  for (const bad of [undefined, "", prefix + "short", String.raw`\\.\pipe\other-` + "a1".repeat(16),
    String.raw`\\evil-host\pipe\ultron-island-` + "a1".repeat(16), good + "x", "/tmp/ultron-island.sock"]) {
    assert.throws(() => pipeName(bad));
  }
});
