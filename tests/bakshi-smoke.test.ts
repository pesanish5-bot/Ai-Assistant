import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { runBakshiSmoke } from "../scripts/bakshi-smoke.ts";

const endpoints = [
  "/api/diagnostics", "/api/voice/tuning", "/api/voice/latency", "/api/features",
  "/api/test-checklist", "/api/permissions/recent", "/api/conversation?sessionId=local",
];

test("smoke checks the seven fixed loopback GETs and never reads the conversation body", async () => {
  const calls: string[] = [];
  const lines: string[] = [];
  let conversationRead = false;
  let conversationCancelled = false;
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "http://127.0.0.1:3010");
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.headers, undefined);
    assert.equal(init?.body, undefined);
    calls.push(url.pathname + url.search);
    if (url.pathname === "/api/conversation") {
      return new Response(new ReadableStream({
        pull() { conversationRead = true; throw new Error("private conversation"); },
        cancel() { conversationCancelled = true; },
      }, { highWaterMark: 0 }));
    }
    return Response.json({ version: "0.1.20", secret: "never show this" });
  };
  assert.equal(await runBakshiSmoke({ fetcher, print: line => lines.push(line), port: 3010 }), 0);
  assert.deepEqual(calls, endpoints);
  assert.equal(conversationRead, false);
  assert.equal(conversationCancelled, true);
  assert.equal(lines.filter(line => line.startsWith("OK ")).length, 7);
  assert.match(lines.join("\n"), /Running version: 0\.1\.20/);
  assert.doesNotMatch(lines.join("\n"), /secret|never show|private conversation|127\.0\.0\.1/);
});

test("smoke checks IPv6 loopback if IPv4 cannot connect and keeps all checks on that host", async () => {
  const hosts: string[] = [];
  const lines: string[] = [];
  const fetcher: typeof fetch = async input => {
    const url = new URL(String(input));
    hosts.push(url.hostname);
    if (url.hostname === "127.0.0.1") throw new Error("fixture network error");
    return Response.json({ version: "0.2.3" });
  };
  assert.equal(await runBakshiSmoke({ fetcher, print: line => lines.push(line) }), 0);
  assert.deepEqual(hosts, ["127.0.0.1", ...Array(7).fill("[::1]")]);
  assert.equal(lines.filter(line => line.startsWith("FAIL ")).length, 0);
});

test("smoke reports endpoint failures with fixed labels, never reflected errors or paths", async () => {
  const lines: string[] = [];
  const fetcher: typeof fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === "/api/diagnostics") return Response.json({ version: "C:/secret/path\nOK forged" });
    if (url.pathname === "/api/features") return new Response("reflected text", { status: 302, headers: { Location: "https://outside.invalid/private" } });
    if (url.pathname === "/api/voice/latency") throw new Error("private token");
    if (url.pathname === "/api/voice/tuning") return new Response("<html>other service</html>");
    return Response.json({ private: "private data" });
  };
  assert.equal(await runBakshiSmoke({ fetcher, print: line => lines.push(line) }), 1);
  assert.equal(lines.filter(line => line.startsWith("FAIL ")).length, 4);
  assert.match(lines.join("\n"), /Running version: unavailable/);
  assert.doesNotMatch(lines.join("\n"), /private|forged|outside|C:\//);
});

test("smoke rejects invalid ports before making any request", async () => {
  const lines: string[] = [];
  const fetcher: typeof fetch = async () => { assert.fail("unexpected request"); };
  assert.equal(await runBakshiSmoke({ fetcher, print: line => lines.push(line), port: 65_536 }), 1);
  assert.equal(lines.length, 1);
});

test("the CLI exits successfully against a temporary loopback fixture and never prints bodies", async () => {
  let seen = 0;
  const server = createServer((request, response) => {
    if (request.method !== "GET" || !endpoints.includes(request.url ?? "")) {
      response.writeHead(404).end("not a smoke endpoint");
      return;
    }
    seen++;
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ version: "1.2.3", data: "fixture privacy marker" }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const script = fileURLToPath(new URL("../scripts/bakshi-smoke.ts", import.meta.url));
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [script, "--port", String(address.port)], { timeout: 15_000 });
    assert.equal(seen, 7);
    assert.equal(stdout.split(/\r?\n/).filter(line => line.startsWith("OK ")).length, 7);
    assert.match(stdout, /Running version: 1\.2\.3/);
    assert.doesNotMatch(stdout + stderr, /fixture privacy marker/);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
