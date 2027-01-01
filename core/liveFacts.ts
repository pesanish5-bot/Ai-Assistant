/**
 * Live facts without a browser and without a key. The weather took 31 seconds and failed, because the only way to look
 * something up was to click through Wikipedia (2027-01-01). Only the place, team or topic is sent, nothing about the user.
 */
export const LIVE_KINDS = ["weather", "match", "news", "fact"] as const;
export const LIVE_SPORTS = ["football", "cricket", "other"] as const;
export interface LiveQuestion { kind: typeof LIVE_KINDS[number]; about: string; sport: typeof LIVE_SPORTS[number] }

const TIMEOUT_MS = 6_000;
const record = (value: unknown) => (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
const list = (value: unknown) => Array.isArray(value) ? value as unknown[] : [];
const text = (value: unknown, limit = 120) => typeof value === "string" || typeof value === "number" ? String(value).replace(/[\p{Cc}\p{Cf}<>`]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, limit) : "";
const plain = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** The place list only knows today's names: "Bangalore" gave a suburb of Karachi, "Cochin" a town in Brazil. */
const TODAY: Record<string, string> = {
  bangalore: "Bengaluru", bombay: "Mumbai", calcutta: "Kolkata", madras: "Chennai", mysore: "Mysuru", mangalore: "Mangaluru", belgaum: "Belagavi", cochin: "Kochi",
  trivandrum: "Thiruvananthapuram", pondicherry: "Puducherry", allahabad: "Prayagraj", gurgaon: "Gurugram", banaras: "Varanasi", benares: "Varanasi",
};
/** WMO codes, as Open-Meteo documents them. */
const SKY: [number, string][] = [[0, "clear"], [2, "partly cloudy"], [3, "cloudy"], [48, "fog"], [57, "drizzle"], [67, "rain"], [77, "snow"], [82, "rain showers"], [86, "snow showers"], [99, "thunderstorm"]];
const sky = (code: unknown) => SKY.find(([upTo]) => Number(code) <= upTo)?.[1] ?? "";

export class LiveFacts {
  private readonly fetcher: typeof fetch;
  private readonly zone?: string;
  private readonly places = new Map<string, Record<string, unknown>>();
  /** The match source allows few questions a minute, and "again" is often the next one. */
  private readonly matches = new Map<string, { at: number; answer: Record<string, unknown> }>();
  constructor(options: { fetch?: typeof fetch; timezone?: string } = {}) { this.fetcher = options.fetch ?? fetch; this.zone = options.timezone; }

  async find({ kind, about, sport }: LiveQuestion): Promise<Record<string, unknown>> {
    if (kind === "news") return this.news(about);
    if (!about) throw new Error(kind === "weather" ? "Which place? Ask them." : "What is it about? Ask them.");
    return kind === "weather" ? this.weather(about) : kind === "match" ? this.match(about, sport) : this.fact(about);
  }

  private async get(url: string): Promise<Response> {
    const answer = await this.fetcher(url, { headers: { "User-Agent": "BakshiPersonalAI/1.0" }, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!answer.ok) throw new Error("The source did not answer.");
    return answer;
  }
  private async json(url: string) { return record(await (await this.get(url)).json()); }

  private async weather(asked: string) {
    const name = TODAY[plain(asked)] ?? asked;
    const places = this.places.has(name) ? [this.places.get(name)!] : list((await this.json(`https://geocoding-api.open-meteo.com/v1/search?count=10&language=en&name=${encodeURIComponent(name)}`)).results).map(record);
    // Many places share a name; the biggest is the one people mean.
    const place = places.sort((a, b) => Number(b.population ?? 0) - Number(a.population ?? 0))[0];
    if (!place) throw new Error("No such place was found. Ask for the nearest big town.");
    this.places.set(name, place);
    const found = await this.json(`https://api.open-meteo.com/v1/forecast?latitude=${Number(place.latitude)}&longitude=${Number(place.longitude)}&timezone=auto&forecast_days=4&forecast_hours=24`
      + "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max");
    const now = record(found.current), hours = record(found.hourly), days = record(found.daily);
    if (typeof now.temperature_2m !== "number") throw new Error("The weather source sent no reading.");
    return {
      source: "Open-Meteo", place: [place.name, place.admin1, place.country].map(part => text(part, 60)).filter(Boolean).join(", "), localTime: text(now.time),
      now: { celsius: now.temperature_2m, feelsLike: now.apparent_temperature, sky: sky(now.weather_code), humidityPercent: now.relative_humidity_2m, windKmh: now.wind_speed_10m },
      nextHours: list(hours.time).flatMap((time, i) => i % 3 !== 1 ? [] : [`${text(time).slice(11)} ${list(hours.temperature_2m)[i]}°C ${sky(list(hours.weather_code)[i])}, rain ${list(hours.precipitation_probability)[i]}%`]),
      days: list(days.time).flatMap((day, i) => text(day) < text(now.time).slice(0, 10) ? [] : [`${text(day)} ${list(days.temperature_2m_min)[i]} to ${list(days.temperature_2m_max)[i]}°C ${sky(list(days.weather_code)[i])}, rain ${list(days.precipitation_probability_max)[i]}%`]).slice(0, 3),
    };
  }

  private async match(asked: string, sport: LiveQuestion["sport"]) {
    const key = `${sport} ${plain(asked)}`, kept = this.matches.get(key);
    if (kept && Date.now() - kept.at < 10 * 60_000) return kept.answer;
    const api = "https://www.thesportsdb.com/api/v1/json/123";
    const kind = sport === "football" ? "Soccer" : sport === "cricket" ? "Cricket" : "";
    const search = async (name: string) => list((await this.json(`${api}/searchteams.php?t=${encodeURIComponent(name)}`)).teams).map(record).filter(team => !kind || team.strSport === kind);
    // The source knows "India" and "Barcelona", not "India national cricket team" or "FC Barcelona".
    const short = asked.replace(/\b(?:national|men'?s|football|soccer|cricket|team|club|[fc]\.?[fc]\.?)(?![\p{L}\d])/giu, " ").replace(/\s+/g, " ").trim() || asked;
    let teams: Record<string, unknown>[] = [];
    for (const name of new Set([short, ...(kind === "Cricket" ? [`${short} Cricket`] : []), asked])) if (!teams.length) teams = await search(name);
    const team = teams.find(({ strTeam }) => plain(text(strTeam)) === plain(short)) ?? teams[0];
    const id = Number(team?.idTeam);
    if (!team || !id) throw new Error("No such team was found.");
    const next = await this.json(`${api}/eventsnext.php?id=${id}`);
    const answer = {
      source: "TheSportsDB", team: text(team.strTeam), sport: text(team.strSport),
      next: list(next.events).slice(0, 3).map(record).map(event => `${text(event.strEvent)} (${text(event.strLeague)}): ${this.when(event)}`),
      note: "next empty: none is listed yet, say so. Scores and past matches are not here; say that if they ask.",
    };
    this.matches.set(key, { at: Date.now(), answer });
    return answer;
  }

  /** The source writes UTC without saying so; a late match in Spain is already the next day in India. */
  private when(event: Record<string, unknown>): string {
    const stamp = text(event.strTimestamp), at = new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(stamp) ? stamp : `${stamp}Z`);
    if (!stamp || Number.isNaN(at.getTime()) || stamp.includes("T00:00:00")) return `${text(event.dateEvent)}, time not given`;
    return `${at.toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", hour12: true, timeZone: this.zone })}, the user's own time`;
  }

  private async news(about: string) {
    const feeds = await Promise.allSettled(["world/asia/india", "world"].map(async feed => (await this.get(`https://feeds.bbci.co.uk/news/${feed}/rss.xml`)).text()));
    const inside = (item: string, tag: string) => text(new RegExp(`<${tag}>(?:<!\\[CDATA\\[)?([^]*?)(?:\\]\\]>)?</${tag}>`).exec(item)?.[1], 260);
    const all = feeds.flatMap(feed => feed.status === "fulfilled" ? [feed.value.split("<item>").slice(1).map(item => ({ title: inside(item, "title"), what: inside(item, "description"), at: inside(item, "pubDate") })).filter(({ title }) => title)] : []);
    if (!all.length) throw new Error("The news source did not answer.");
    const words = plain(about).match(/[\p{L}\p{N}]{3,}/gu) ?? [];
    const items = words.length ? all.flat().filter(({ title, what }) => words.every(word => plain(`${title} ${what}`).includes(word))) : all.flatMap(feed => feed.slice(0, 5));
    const recent = items.filter(({ at }) => !(Date.parse(at) < Date.now() - 7 * 86_400_000));
    return { source: "BBC News", headlines: [...new Map(recent.map(item => [item.title, item])).values()].slice(0, 8), ...(recent.length ? {} : { note: "Nothing about this is in the BBC's headlines now. Say so." }) };
  }

  private async fact(about: string) {
    const ask = () => this.json(`https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=3&prop=extracts&exintro=1&explaintext=1&exchars=1200&exlimit=3&gsrsearch=${encodeURIComponent(about)}`);
    let answer = await ask();
    // Too many questions at once come back as an error inside a good answer; the next moment it works.
    if (answer.error) { await new Promise(resolve => setTimeout(resolve, 500)); answer = await ask(); }
    if (answer.error) throw new Error("The source is busy.");
    const pages = Object.values(record(record(answer.query).pages)).map(record);
    const found = pages.sort((a, b) => Number(a.index) - Number(b.index)).map(page => ({ title: text(page.title), text: text(page.extract, 1_200) })).filter(page => page.text);
    if (!found.length) throw new Error("Wikipedia has no page about this.");
    return { source: "Wikipedia", found, today: new Date().toLocaleDateString("en-CA", { timeZone: this.zone }), note: "Say only what stands here, and check that its year is the one they mean: \"last year\" is the year before today's. If the answer is not in it, look once more with other words or say that you did not find it; never from memory." };
  }
}
