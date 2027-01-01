import assert from "node:assert/strict";
import { test } from "node:test";
import { ConversationBrain } from "../core/brain.ts";
import { LiveFacts } from "../core/liveFacts.ts";
import type { LanguageModelRequest } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

function source(answers: Record<string, unknown>) {
  const urls: string[] = [];
  const live = new LiveFacts({ timezone: "Asia/Kolkata", fetch: (async (url: string) => {
    urls.push(url);
    const answer = Object.entries(answers).find(([part]) => url.includes(part))?.[1];
    return typeof answer === "string" ? new Response(answer) : answer ? Response.json(answer) : new Response("", { status: 500 });
  }) as unknown as typeof fetch });
  return { live, urls };
}

test("an old city name becomes today's, the biggest place wins, and hours that are over are left out", async () => {
  const { live, urls } = source({
    "geocoding-api": { results: [{ name: "Small", latitude: 1, longitude: 2, population: 5 }, { name: "Bengaluru", country: "India", latitude: 12.9, longitude: 77.6, population: 8_000_000 }] },
    "/v1/forecast": { current: { time: "2027-01-02T00:30", temperature_2m: 19.6, weather_code: 61 }, hourly: { time: ["2027-01-02T00:00", "2027-01-02T01:00"], temperature_2m: [20, 18], precipitation_probability: [0, 10], weather_code: [0, 3] },
      daily: { time: ["2027-01-01", "2027-01-02"], temperature_2m_min: [1, 16], temperature_2m_max: [2, 28], weather_code: [0, 0], precipitation_probability_max: [0, 0] } },
  });
  const found = JSON.stringify(await live.find({ kind: "weather", about: "Bangalore", sport: "other" }));
  assert.match(urls[0]!, /name=Bengaluru$/);
  assert.match(urls[1]!, /latitude=12\.9&/);
  assert.match(found, /"celsius":19\.6.*"sky":"rain"/);
  assert.match(found, /01:00 18°C cloudy, rain 10%/);
  assert.doesNotMatch(found, /2027-01-01|00:00 20/);
  await live.find({ kind: "weather", about: "Bangalore", sport: "other" });
  assert.equal(urls.length, 3, "the place is asked once");
});

test("a late match in Spain is told in the user's own day and time, and one without a time gets none", async () => {
  const { live } = source({ searchteams: { teams: [{ idTeam: "1", strTeam: "Barcelona Women", strSport: "Soccer" }, { idTeam: "2", strTeam: "Barcelona", strSport: "Soccer" }] },
    "eventsnext.php?id=2": { events: [{ strEvent: "Espanyol vs Barcelona", strTimestamp: "2027-01-02T20:00:00" }, { strEvent: "A vs B", dateEvent: "2027-01-10", strTimestamp: "2027-01-10T00:00:00" }] } });
  const { next } = await live.find({ kind: "match", about: "barcelona", sport: "football" }) as { next: string[] };
  assert.match(next[0]!, /Sunday,? 3 January at 1:30 am/);
  assert.match(next[1]!, /2027-01-10, time not given/);
  const cricket = source({ "searchteams.php?t=India%20Cricket": { teams: [{ idTeam: "7", strTeam: "India Cricket", strSport: "Cricket" }] }, searchteams: { teams: null }, "eventsnext.php?id=7": { events: [] } });
  assert.equal((await cricket.live.find({ kind: "match", about: "India national cricket team", sport: "cricket" })).team, "India Cricket");
  const asked = cricket.urls.length;
  await cricket.live.find({ kind: "match", about: "India national cricket team", sport: "cricket" });
  assert.equal(cricket.urls.length, asked, "asked again, the source is left alone");
});

test("the headlines are recent ones about the words asked for", async () => {
  const item = (title: string, at: number) => `<item><title><![CDATA[${title}]]></title><description>x</description><pubDate>${new Date(at).toUTCString()}</pubDate></item>`;
  const { live } = source({ "rss.xml": `<rss>${item("India win the cricket final", Date.now())}${item("India cricket of last month", Date.now() - 30 * 86_400_000)}${item("India budget", Date.now())}</rss>` });
  const { headlines } = await live.find({ kind: "news", about: "India cricket", sport: "other" }) as { headlines: { title: string }[] };
  assert.deepEqual(headlines.map(({ title }) => title), ["India win the cricket final"]);
});

test("the weather and \"again\" after it can be looked up; a lesson and plain talk are left alone; a silent source is admitted", async () => {
  const requests: LanguageModelRequest[] = [];
  let calls = true;
  const brain = new ConversationBrain({ id: "mock", async generate(request) {
    requests.push(request);
    return calls && !request.continuation?.length ? { text: "", model: "mock", output: [{}], toolCalls: [{ name: "look_up_live", arguments: '{"kind":"weather","about":"Delhi","sport":"other"}', callId: "c" }] } : { text: "Good.", model: "mock" };
  } }, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), { catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, studySubjects: ["Physics"] }), liveFacts: { find: async () => { throw new Error("The source did not answer."); } } });
  const offered = async (message: string) => { await brain.reply("s", [{ role: "user", content: message }], { requestId: message, message }, "voice"); return requests.at(-1)!.tools?.some(({ name }) => name === "look_up_live") ?? false; };
  calls = false;
  assert.equal(await offered("how are you?"), false);
  assert.equal(await offered("Explain the current in this physics circuit, for my exam"), false);
  calls = true;
  await offered("Bro, what's the weather in Delhi at night?");
  assert.match(JSON.stringify(requests.at(-1)!.continuation), /did not answer.*Give no number/s);
  calls = false;
  assert.equal(await offered("again"), true);
  assert.equal(await offered("when does India play cricket next?"), true);
  await offered("when is the next Barcelona match?");
  assert.doesNotMatch(requests.at(-1)!.system!, /The user asked for live web facts/, "a flat \"search is off\" made him refuse");
});
