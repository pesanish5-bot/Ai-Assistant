import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const COPIED = "=== 1a | 5 | sheet | 1 | OK\nExplain how an oxbow lake forms near a slow river.\n=== 1b | 2 | sheet | 1 | OK\nFind the sum of 2 and 3.\n=== END";
const LESSON = `### Conditional probability

It answers one question: **how likely is A, when B has already happened?**

$$P(A \\mid B) = \\frac{P(A \\cap B)}{P(B)}$$

- $P(A \\cap B)$ is the chance that both happen
- $P(B)$ is the chance of what you already know

**Example.** One fair die is thrown and shows an even number. How likely is a 2?

| Step | Work | Why |
| --- | --- | --- |
| 1 | $P(B) = \\frac{3}{6}$ | 2, 4 and 6 are even |
| 2 | $P(A \\cap B) = \\frac{1}{6}$ | only the 2 is both |
| 3 | $\\frac{1/6}{3/6} = \\frac{1}{3}$ | divide |

In an exam this often comes as a word problem. Is any step unclear?`;

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** "My DBMS exam is on 12 January" and "normalization in DBMS is hard" are written down as the real model is asked to. */
function noting(said) {
  const [, subject, day, month] = /my (\w+) exam is on (\d{1,2}) (\w+)/i.exec(said) ?? [];
  const [, topic, of, state] = /([\w ]+) in (\w+) is (hard|done)/i.exec(said) ?? [];
  const lines = [];
  if (MONTHS.includes(month?.toLowerCase())) lines.push({ kind: "exam", subject, exam: "Exam", date: `${new Date().getFullYear()}-${String(MONTHS.indexOf(month.toLowerCase()) + 1).padStart(2, "0")}-${day.padStart(2, "0")}`, value: "" });
  if (topic) lines.push({ kind: "topic", subject: of, topic, value: state.toLowerCase() });
  const [, hours] = /(\d+) hours a day/i.exec(said) ?? [];
  if (hours) lines.push({ kind: "time", value: hours });
  if (/not on sundays?/i.test(said)) lines.push({ kind: "day_off", value: "sunday" });
  if (/^yes\b/i.test(said)) lines.push({ kind: "agree" });
  if (/\bplan\b/i.test(said)) lines.push({ kind: "show_plan" });
  return lines.length ? `${/\bplan\b/i.test(said) ? "The hard topic comes first, while there is time to ask. Does this suit you, or should I change something?" : "Good to know. What do you want to start with?"}\n\n<student-memory>\n${lines.map(line => JSON.stringify(line)).join("\n")}\n</student-memory>` : "";
}

/** Says what the prompt asks for, so everything can be tried without a key and without money. */
export function pretend({ system, messages, contents, tools }) {
  if (/Write out this scanned page/.test(system)) return "1a. Explain how an oxbow lake forms near a slow river. 5 marks";
  if (/Copy every/.test(system)) return COPIED;
  if (/model answers a student/.test(system)) return "=== 1\nThe river **cuts** its bend, and the old loop stays behind as a lake.\n=== 2\n$$2+3=5$$\n=== END";
  if (/^STOP\. Your draft/m.test(system)) return "The mean is $\\frac{3 + 5}{2} = 4$.";
  const asked = contents ? contents.at(-1).parts.at(-1).text : messages?.at(-1).content;
  const noted = /You are Bakshi/.test(system) && typeof asked === "string" && noting(asked.split("\n\n<pages>")[0]);
  if (noted) return noted;
  if (/try a wrong sum/i.test(String(asked))) return "First add both numbers, then share the total. The mean is $\\frac{3 + 5}{2} = 5$.";
  if (/You are Bakshi/.test(system)) return tools ? "The newest syllabus is on the university's page." : LESSON;
  return "=== 1 | WORK\nyes\n=== 1 | OK\n=== 2 | OK\n=== END";
}

/** A pretend model API on this computer only. `asked` keeps what was sent to it. */
export async function startPretend({ port = 0, slow = 0, reply = pretend, usage = { input_tokens: 1_000, output_tokens: 500 } } = {}) {
  const asked = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const gemini = request.url.includes("generateContent") || request.url.includes("streamGenerateContent");
    const sent = JSON.parse(body);
    const ask = gemini ? { ...sent, path: request.url, key: request.headers["x-goog-api-key"], system: sent.systemInstruction.parts[0].text } : sent;
    asked.push(ask);
    const text = await reply(ask);
    if (typeof text === "object") return response.writeHead(text.status).end(JSON.stringify(text.body));
    if (typeof text === "number") return response.writeHead(text).end("{}");
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    if (gemini) {
      const say = event => response.write(`data: ${JSON.stringify(event)}\r\n\r\n`);
      if (slow) await new Promise(done => setTimeout(done, slow * 20));
      for (const part of text.match(/[\s\S]{1,24}/g) ?? []) {
        say({ candidates: [{ content: { role: "model", parts: [{ text: part }] } }], usageMetadata: { promptTokenCount: usage.input_tokens } });
        if (slow) await new Promise(done => setTimeout(done, slow));
      }
      const finishReason = reply.finish ? reply.finish() : "STOP";
      if (finishReason) say({ candidates: [{ content: { parts: [{ text: "", thoughtSignature: "x" }] }, finishReason }], usageMetadata: { promptTokenCount: usage.input_tokens, candidatesTokenCount: usage.output_tokens - 100, thoughtsTokenCount: 100 } });
      return response.end();
    }
    const send = event => response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    send({ type: "message_start", message: { usage: { input_tokens: usage.input_tokens, output_tokens: 1 } } });
    if (slow) await new Promise(done => setTimeout(done, slow * 20));
    for (const part of text.match(/[\s\S]{1,24}/g) ?? []) {
      send({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: part } });
      if (slow) await new Promise(done => setTimeout(done, slow));
    }
    if (ask.tools) {
      send({ type: "content_block_delta", index: 0, delta: { type: "citations_delta", citation: { type: "web_search_result_location", url: "https://example.com/syllabus", title: "Syllabus 2026" } } });
      send({ type: "content_block_delta", index: 0, delta: { type: "citations_delta", citation: { type: "web_search_result_location", url: "javascript:alert(1)", title: "bad" } } });
    }
    if (reply.broken) return response.end();
    send({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { ...usage, ...(ask.tools ? { server_tool_use: { web_search_requests: 1 } } : {}) } });
    send({ type: "message_stop" });
    response.end();
  });
  await new Promise(done => server.listen(port, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}`, asked, close: () => { server.closeAllConnections(); server.close(); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log("Pretend model on", (await startPretend({ port: Number(process.argv[2] ?? 3299), slow: 40 })).url);
