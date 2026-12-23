import assert from "node:assert/strict";
import { test } from "node:test";
import { BrowserView, parseViewInput, type ViewSocket } from "../core/integrations/browserView.ts";

function stream() {
  const sent: Record<string, unknown>[] = [];
  const socket = { readyState: 1, send: (text: string) => { sent.push(JSON.parse(text)); }, close() {} } as unknown as ViewSocket;
  const view = new BrowserView(1234, 0, url => { assert.equal(url, "ws://127.0.0.1:1234/?pacing=ack&maxFps=10"); return socket; });
  const push = (message: unknown) => socket.onmessage!.call(socket as WebSocket, { data: typeof message === "string" ? message : JSON.stringify(message) } as MessageEvent);
  const frame = (seq: number) => push({ type: "frame", seq, data: Buffer.from(`picture ${seq}`).toString("base64"), metadata: { deviceWidth: 1280, deviceHeight: 720 } });
  return { view, sent, push, frame, socket };
}
const never = new AbortController().signal;

test("a picture is served once, and the next one is asked for only when someone wants it", async () => {
  const f = stream();
  f.push({ type: "tabs", tabs: [{ active: false, url: "https://other.example/" }, { active: true, url: "https://portal.example.com/private?x=1" }] });
  f.frame(41);
  const first = await f.view.next(0, never);
  assert.equal(first?.jpeg.toString(), "picture 41");
  assert.equal(first?.host, "portal.example.com");
  assert.deepEqual(f.sent, []);
  const waiting = f.view.next(first!.seq, never);
  assert.deepEqual(f.sent, [{ type: "ack", seq: 41 }]);
  f.frame(42);
  assert.equal((await waiting)?.jpeg.toString(), "picture 42");
});

test("no change, a stopped viewer, a closed stream and damaged messages give no picture", async () => {
  const f = stream();
  f.push("not json");
  f.push({ type: "frame", seq: "x", data: "" });
  assert.equal(await f.view.next(0, never, 5), null);
  assert.equal(await f.view.next(0, AbortSignal.abort()), null);
  const waiting = f.view.next(0, never);
  f.view.close();
  assert.equal(await waiting, null);
  assert.equal(f.view.closed, true);
});

test("a click or scroll lands on the same spot of the real page", () => {
  const f = stream();
  assert.equal(f.view.send({ action: "click", x: 0.5, y: 0.5 }), false);
  f.frame(1);
  assert.equal(f.view.send({ action: "click", x: 0.5, y: 0.25 }), true);
  assert.deepEqual(f.sent.map(m => [m.eventType, m.x, m.y]), [["mouseMoved", 640, 180], ["mousePressed", 640, 180], ["mouseReleased", 640, 180]]);
  assert.equal(f.view.send({ action: "scroll", x: 0, y: 1, deltaY: 300 }), true);
  assert.deepEqual(f.sent.at(-1), { type: "input_mouse", eventType: "mouseWheel", x: 0, y: 720, deltaX: 0, deltaY: 300 });
});

test("only a plain click or scroll inside the picture is accepted", () => {
  assert.deepEqual(parseViewInput({ action: "click", x: 0, y: 1 }), { action: "click", x: 0, y: 1 });
  for (const bad of [null, [], {}, { action: "click", x: 1.1, y: 0 }, { action: "click", x: NaN, y: 0 }, { action: "click", x: 0, y: 0, deltaY: 1 },
    { action: "scroll", x: 0, y: 0 }, { action: "scroll", x: 0, y: 0, deltaY: 9_999 }, { action: "type", x: 0, y: 0 }, { action: "click", x: 0, y: 0, text: "a" }]) {
    assert.equal(parseViewInput(bad), null, JSON.stringify(bad));
  }
});
