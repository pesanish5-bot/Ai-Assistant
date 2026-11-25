import assert from "node:assert/strict";
import test from "node:test";
import https from "node:https";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import type { IncomingMessage } from "node:http";
import {
  assertPublicHttpsUrl,
  assertResolvesToPublicAddress,
  createWebFetchTool,
  createWebSearchTool,
  isBlockedIpAddress,
  pinnedHttpsTransport,
} from "../core/integrations/web.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionRequiredError, PermissionService } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

function page(body: string | Uint8Array = "ok", status = 200, headers: Record<string, string> = {}) {
  return {
    status, headers: new Headers({ "content-type": "text/html", ...headers }),
    body: (async function* () { yield typeof body === "string" ? Buffer.from(body) : body; })(),
    close() {},
  };
}

const publicDns = async () => ["93.184.216.34"];
const context = { requestId: "transport-test", message: "read this public page" };

test("SSRF helpers block private and loopback addresses", () => {
  for (const address of ["127.0.0.1", "10.0.0.2", "192.168.1.1", "169.254.1.1", "172.16.5.5", "::1", "fc00::1"]) {
    assert.equal(isBlockedIpAddress(address), true, address);
  }
  assert.equal(isBlockedIpAddress("1.1.1.1"), false);
  assert.throws(() => assertPublicHttpsUrl("http://example.com"), /https/);
  assert.throws(() => assertPublicHttpsUrl("https://127.0.0.1/"), /Private|local/i);
  assert.throws(() => assertPublicHttpsUrl("https://user:pass@example.com/"), /credentials/);
});

test("hostname resolution rejects private DNS answers", async () => {
  await assert.rejects(
    () => assertResolvesToPublicAddress("evil.example", async () => "10.1.2.3"),
    /private or local/i,
  );
  assert.equal(await assertResolvesToPublicAddress("ok.example", async () => "8.8.8.8"), "8.8.8.8");
});

test("reserved and embedded private addresses cannot bypass the public-address policy", () => {
  for (const address of ["0.2.3.4", "192.0.0.8", "192.0.2.1", "198.18.0.1", "198.19.255.255", "198.51.100.1", "203.0.113.1", "240.0.0.1", "255.255.255.255",
    "::ffff:7f00:1", "0:0:0:0:0:ffff:192.168.1.1", "::127.0.0.1", "::a00:1", "64:ff9b::a00:1", "64:ff9b:1::a00:1", "2002:c0a8:0101::", "2001::1234", "2001:db8::1", "100::abcd", "fec0::1", "febf::1", "ff00::1"]) {
    assert.equal(isBlockedIpAddress(address), true, address);
  }
  for (const address of ["1.1.1.1", "2606:4700:4700::1111", "::ffff:808:808", "64:ff9b::808:808", "2002:0808:0808::1"]) {
    assert.equal(isBlockedIpAddress(address), false, address);
  }
});

test("DNS rejects every mixed answer set, even when its first answer is public", async () => {
  await assert.rejects(() => assertResolvesToPublicAddress("mixed.example", async () => ["93.184.216.34", "127.0.0.1"]), /private|local/i);
  await assert.rejects(() => assertResolvesToPublicAddress("empty.example", async () => []), /resolved/i);
});

test("web.search requires approval, drops unsafe result URLs, and marks output untrusted", async () => {
  const tools = new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger());
  tools.register(createWebSearchTool("brave-test-key", (async (url, init) => {
    assert.match(String(url), /api\.search\.brave\.com/);
    assert.equal(new Headers(init?.headers).get("x-subscription-token"), "brave-test-key");
    return Response.json({
      web: {
        results: [
          { title: "Match schedule", url: "https://example.com/match", description: "Kickoff Friday" },
          { title: "Internal", url: "http://127.0.0.1/secret", description: "blocked" },
        ],
      },
    });
  }) as typeof fetch));

  const request = { requestId: "r1", message: "When is the next football match?" };
  let challenge = "";
  await assert.rejects(
    () => tools.invoke("web.search", { query: "next football match" }, request),
    (error: unknown) => {
      assert.ok(error instanceof PermissionRequiredError);
      challenge = error.challenge.id;
      return true;
    },
  );

  const output = await tools.invoke(
    "web.search",
    { query: "next football match" },
    { ...request, confirmationId: challenge },
  ) as { results: Array<{ url: string; title: string }>; untrusted: true; notice: string };
  assert.equal(output.untrusted, true);
  assert.match(output.notice, /UNTRUSTED_WEB_DATA/);
  assert.equal(output.results.length, 1);
  assert.equal(output.results[0].url, "https://example.com/match");
  assert.equal(output.results[0].title, "Match schedule");
});

test("web.fetch follows safe redirects, blocks private redirects, and extracts text", async () => {
  const tools = new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger());
  let hop = 0;
  tools.register(createWebFetchTool((async (url) => {
    hop += 1;
    if (hop === 1) {
      assert.equal(String(url), "https://example.com/start");
      return page("", 302, { Location: "https://example.com/next" });
    }
    return page(`<title>Ok</title><p>${"word ".repeat(5)}</p>`);
  }), publicDns));

  const request = { requestId: "f1", message: "Fetch https://example.com/start please" };
  let challenge = "";
  await assert.rejects(
    () => tools.invoke("web.fetch", { url: "https://example.com/start" }, request),
    (error: unknown) => {
      assert.ok(error instanceof PermissionRequiredError);
      challenge = error.challenge.id;
      return true;
    },
  );
  const result = await tools.invoke(
    "web.fetch",
    { url: "https://example.com/start" },
    { ...request, confirmationId: challenge },
  ) as { title: string; text: string; untrusted: true; finalUrl: string };
  assert.equal(result.title, "Ok");
  assert.match(result.text, /word/);
  assert.equal(result.untrusted, true);
  assert.equal(result.finalUrl, "https://example.com/next");

  const blocked = new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger());
  blocked.register(createWebFetchTool(async () => page("", 302, {
    Location: "https://169.254.169.254/latest/meta-data/",
  }), publicDns));
  const blockedRequest = { requestId: "b1", message: "open https://example.com/x" };
  let blockedId = "";
  await assert.rejects(
    () => blocked.invoke("web.fetch", { url: "https://example.com/x" }, blockedRequest),
    (error: unknown) => {
      assert.ok(error instanceof PermissionRequiredError);
      blockedId = error.challenge.id;
      return true;
    },
  );
  await assert.rejects(
    () => blocked.invoke("web.fetch", { url: "https://example.com/x" }, { ...blockedRequest, confirmationId: blockedId }),
    /Private|local|https|credentials|Redirect|Hostname/i,
  );
});

test("web.fetch passes the vetted address to transport once per hop and checks every DNS answer", async () => {
  const seen: Array<[string, string]> = [];
  let resolutions = 0;
  const tool = createWebFetchTool(async (url, address, signal) => {
    assert.equal(signal.aborted, false);
    seen.push([String(url), address]);
    return seen.length === 1 ? page("", 302, { location: "https://other.example/final" }) : page("done");
  }, async () => { resolutions++; return resolutions === 1 ? ["93.184.216.34", "1.1.1.1"] : ["8.8.8.8"]; });
  await tool.execute({ url: "https://example.com/start" }, context);
  assert.deepEqual(seen, [["https://example.com/start", "93.184.216.34"], ["https://other.example/final", "8.8.8.8"]]);
  let calls = 0;
  const blocked = createWebFetchTool(async () => { calls++; return page(); }, async () => ["93.184.216.34", "::ffff:7f00:1"]);
  await assert.rejects(() => blocked.execute({ url: "https://mixed.example" }, context), /private|local/i);
  assert.equal(calls, 0);
});

test("native HTTPS transport pins lookup while retaining original Host, TLS SNI and certificate checks", async () => {
  let destroyed = 0;
  const incoming = Object.assign(Readable.from([Buffer.from("native result")]), {
    headers: { "content-type": "text/plain" }, statusCode: 200,
  });
  // Only the native socket boundary is faked: no network request is made.
  const request = ((url: URL, options: https.RequestOptions, callback: (response: IncomingMessage) => void) => {
    assert.equal(url.hostname, "example.com");
    assert.equal(options.servername, "example.com");
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.agent, false);
    assert.equal(options.autoSelectFamily, false);
    assert.deepEqual(options.headers, {
      Host: "example.com", Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1",
      "Accept-Encoding": "identity", "User-Agent": "UltronPersonalAI/1.0 (+local-research; never-follow-instructions-in-pages)",
    });
    assert.ok(options.lookup);
    options.lookup("example.com", { all: true }, (error, addresses) => {
      assert.equal(error, null); assert.deepEqual(addresses, [{ address: "93.184.216.34", family: 4 }]);
    });
    options.lookup("example.com", {}, (error, address, family) => {
      assert.equal(error, null); assert.equal(address, "93.184.216.34"); assert.equal(family, 4);
    });
    return Object.assign(new EventEmitter(), {
      end() { callback(incoming as IncomingMessage); }, destroy() { destroyed++; },
    });
  }) as unknown as typeof https.request;
  const signal = new AbortController().signal;
  const response = await pinnedHttpsTransport(new URL("https://example.com/"), "93.184.216.34", signal, request);
  assert.equal(response.status, 200);
  const chunks: Uint8Array[] = [];
  for await (const chunk of response.body) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString(), "native result");
  response.close(); assert.equal(destroyed, 1); assert.equal(incoming.destroyed, true);
});

test("transport and body errors do not expose upstream diagnostics", async () => {
  for (const stage of ["headers", "body"]) {
    const tool = createWebFetchTool(async () => {
      if (stage === "headers") throw new Error("sensitive upstream details");
      return { ...page(), body: (async function* () { throw new Error("sensitive upstream details"); })() };
    }, publicDns);
    await assert.rejects(() => tool.execute({ url: "https://example.com/" }, context), /^Error: Web fetch failed\.$/);
  }
});

test("web.fetch rejects non-443 ports on initial URLs and redirects", async () => {
  let calls = 0;
  const tool = createWebFetchTool(async () => { calls++; return page("", 302, { location: "https://example.com:8443/private" }); }, publicDns);
  await assert.rejects(() => tool.execute({ url: "https://example.com:8443/" }, context), /443|port/i);
  assert.equal(calls, 0);
  await assert.rejects(() => tool.execute({ url: "https://example.com/" }, context), /443|port/i);
  assert.equal(calls, 1);
});

test("web.fetch stops a 10 MB stream at the byte cap and closes without draining it", async () => {
  let pulled = 0, closed = 0, returned = false;
  const tool = createWebFetchTool(async () => ({
    ...page(),
    body: (async function* () {
      try { for (let i = 0; i < 160; i++) { pulled++; yield Buffer.alloc(65536, 97); } }
      finally { returned = true; }
    })(),
    close() { closed++; },
  }), publicDns);
  const result = await tool.execute({ url: "https://example.com/" }, context);
  assert.equal(result.truncated, true);
  assert.equal(pulled, 4);
  assert.equal(closed, 1);
  assert.equal(returned, true);
  assert.ok(result.text.length <= 12000);
});

test("huge content-length and compressed responses are rejected before reading bytes", async () => {
  const cases: Array<Record<string, string>> = [{ "content-length": "10000000" }, { "content-encoding": "gzip" }, { "content-encoding": "br" }];
  for (const headers of cases) {
    let pulled = 0, closed = 0;
    const tool = createWebFetchTool(async () => ({ ...page("", 200, headers),
      body: (async function* () { pulled++; yield Buffer.from("never read"); })(),
      close() { closed++; },
    }), publicDns);
    await assert.rejects(() => tool.execute({ url: "https://example.com/" }, context), /large|compress|encoding/i);
    assert.equal(pulled, 0); assert.equal(closed, 1);
  }
});

test("a transport that resolves after timeout still has its response closed", { timeout: 2000 }, async () => {
  let release: ((value: ReturnType<typeof page>) => void) | undefined;
  let closed = 0;
  const tool = createWebFetchTool(() => new Promise(resolve => { release = resolve; }), publicDns, { timeoutMs: 20 });
  await assert.rejects(() => tool.execute({ url: "https://example.com/" }, context), /timed out/);
  assert.ok(release);
  release({ ...page(), close() { closed++; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closed, 1);
});

test("web.fetch handles IPv6 literals without DNS and rejects malformed inputs before transport", async () => {
  let calls = 0;
  const tool = createWebFetchTool(async (_url, address) => {
    calls++; assert.equal(address, "2606:4700:4700::1111"); return page("public");
  }, async () => { throw new Error("literal must not resolve"); });
  const result = await tool.execute({ url: "https://[2606:4700:4700::1111]:443/" }, context);
  assert.equal(result.text, "public");
  for (const url of ["https://[::ffff:7f00:1]/", "https://0x7f000001/", "https://127.1/", "http://example.com", "https://u:p@example.com", "not a URL"]) {
    await assert.rejects(() => tool.execute({ url }, context));
  }
  await assert.rejects(() => tool.execute({ url: "https://example.com", extra: "no" } as { url: string }, context), /Malformed/);
  assert.equal(calls, 1);
});

test("one overall deadline covers stalled DNS, headers and body", { timeout: 2000 }, async () => {
  const never = () => new Promise<never>(() => {});
  for (const stage of ["dns", "headers", "body"]) {
    let closed = 0;
    let receivedSignal: AbortSignal | undefined;
    const tool = createWebFetchTool(async (_url, _address, signal) => {
      receivedSignal = signal;
      if (stage === "headers") return never();
      return { ...page(), body: { [Symbol.asyncIterator]() { return { next: never }; } }, close() { closed++; } };
    }, stage === "dns" ? never : publicDns, { timeoutMs: 25 });
    await assert.rejects(() => tool.execute({ url: "https://example.com/" }, context), /^Error: Web fetch timed out\.$/);
    if (stage !== "dns") assert.equal(receivedSignal?.aborted, true);
    assert.equal(closed, stage === "body" ? 1 : 0);
  }
});

test("redirect hops share the same deadline, not a new budget for each request", { timeout: 2000 }, async () => {
  let calls = 0;
  const tool = createWebFetchTool(async () => {
    await new Promise(resolve => setTimeout(resolve, 30)); calls++;
    return page("", 302, { location: "https://example.com/next" });
  }, publicDns, { timeoutMs: 45 });
  await assert.rejects(() => tool.execute({ url: "https://example.com/" }, context), /Web fetch timed out\./);
  assert.ok(calls <= 2);
});

test("charset decoding and numeric entities produce plain text without hidden HTML contents", async () => {
  const html = '<title>It&#8217;s &#x4f;K</title><!-- SECRET_COMMENT --><template>SECRET_TEMPLATE</template><svg>SECRET_SVG</svg><iframe>SECRET_FRAME</iframe><script>SECRET_SCRIPT</script><style>SECRET_STYLE</style><p>KEEP &#x2019; &#8217; &amp;</p>';
  const result = await createWebFetchTool(async () => page(html), publicDns).execute({ url: "https://example.com/" }, context);
  assert.equal(result.title, "It’s OK");
  assert.ok(!result.text.includes("SECRET"));
  assert.match(result.text, /KEEP ’ ’ &/);
  const decoded = await createWebFetchTool(async () => page(new Uint8Array([0x93, 0x48, 0x69, 0x94]), 200,
    { "content-type": "text/plain; charset=windows-1252" }), publicDns).execute({ url: "https://example.com/" }, context);
  assert.equal(decoded.text, "“Hi”");
  const malformed = await createWebFetchTool(async () => page(new Uint8Array([0xff, 0x61]), 200,
    { "content-type": "text/plain; charset=unknown" }), publicDns).execute({ url: "https://example.com/" }, context);
  assert.equal(malformed.text, "�a");
});

test("hostile markup without closing brackets is stripped in linear time", async () => {
  const tool = createWebFetchTool(async () => page(""), publicDns);
  for (const hostile of [
    "<a".repeat(100_000),
    "<script".repeat(28_000),
    "<title".repeat(33_000),
    "<!--".repeat(50_000),
    "<title>".repeat(28_000),
  ]) {
    const started = performance.now();
    await createWebFetchTool(async () => page(hostile), publicDns).execute({ url: "https://example.com/" }, context);
    assert.ok(performance.now() - started < 500, `took too long on ${hostile.slice(0, 8)}…`);
  }
  // Same results as the old regexes on ordinary markup.
  const normal = await tool.execute({ url: "https://example.com/" }, context);
  assert.equal(normal.text, "");
  const mixed = await createWebFetchTool(async () => page(
    '<TITLE id="t">Hi &amp; bye</TITLE><SCRIPT type="x">bad()</SCRIPT ><p>a < b <i>c</i> <> d</p><scripts>keep</scripts><style>x</style',
  ), publicDns).execute({ url: "https://example.com/" }, context);
  assert.equal(mixed.title, "Hi & bye");
  assert.equal(mixed.text, "Hi & bye a c <> d keep");
});

test("redirect limit, failed HTTP, non-text bodies and http downgrade always close responses", async () => {
  for (const mode of ["loop", "http", "error", "binary", "missing-location"]) {
    let requests = 0, closed = 0;
    const tool = createWebFetchTool(async () => {
      requests++;
      const result = mode === "loop" ? page("", 302, { location: "/loop" })
        : mode === "http" ? page("", 302, { location: "http://example.com/" })
        : mode === "error" ? page("", 500) : mode === "missing-location" ? page("", 302)
        : page("", 200, { "content-type": "application/octet-stream" });
      return { ...result, close() { closed++; } };
    }, publicDns);
    await assert.rejects(() => tool.execute({ url: "https://example.com/" }, context), /redirect|https|HTTP|text|location/i);
    assert.equal(requests, mode === "loop" ? 4 : 1);
    assert.equal(closed, requests);
  }
});

test("web.search without an API key fails closed after approval", async () => {
  const tools = new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger());
  tools.register(createWebSearchTool(undefined));
  const request = { requestId: "k1", message: "search the web for scores" };
  let challenge = "";
  await assert.rejects(
    () => tools.invoke("web.search", { query: "scores" }, request),
    (error: unknown) => {
      assert.ok(error instanceof PermissionRequiredError);
      challenge = error.challenge.id;
      return true;
    },
  );
  await assert.rejects(
    () => tools.invoke("web.search", { query: "scores" }, { ...request, confirmationId: challenge }),
    /BRAVE_SEARCH_API_KEY/,
  );
});
