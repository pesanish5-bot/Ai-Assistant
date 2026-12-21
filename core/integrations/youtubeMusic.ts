import { setTimeout as delay } from "node:timers/promises";
import type { PcPlanApproval, PcPlanView } from "../pcPlanApproval.ts";
import type { OwnBrowser } from "./ownBrowser.ts";
import { hostMatches, type BrowserSite } from "./browser.ts";
import type { BrowserPcPlanStep } from "../pcPlan.ts";

export const YOUTUBE_MUSIC_HOST = "music.youtube.com";

export function youtubeMusicAllowed(enabled: boolean, sites: readonly BrowserSite[]): boolean {
  return enabled && sites.some(site => hostMatches(YOUTUBE_MUSIC_HOST, site.domains));
}

export function youtubeMusicQuery(input: unknown): string {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
    Object.keys(input).length !== 1 || !Object.hasOwn(input, "query")) {
    throw new Error("Malformed YouTube Music query.");
  }
  const { query } = input as { query: unknown };
  if (typeof query !== "string" || !query.trim() || query.length > 200 || /\p{Cc}/u.test(query)) {
    throw new Error("YouTube Music needs a search query of 1 to 200 characters.");
  }
  return query.trim();
}

export function youtubeMusicSearchSteps(query: string): BrowserPcPlanStep[] {
  const url = new URL(`https://${YOUTUBE_MUSIC_HOST}/search`);
  url.searchParams.set("q", youtubeMusicQuery({ query }));
  return [{ kind: "browser_open", url: url.href }, { kind: "browser_snapshot", host: YOUTUBE_MUSIC_HOST }];
}

/** Only the role/name/ref of a named Play button is used. Other page text
 * (including descriptions and instructions) never chooses a browser action. */
export function firstMusicPlayControl(refs: Record<string, unknown>): Extract<BrowserPcPlanStep, { kind: "browser_click" }> | undefined {
  for (const [ref, value] of Object.entries(refs)) {
    if (!/^e[1-9][0-9]*$/.test(ref) || !value || typeof value !== "object") continue;
    const { role, name } = value as Record<string, unknown>;
    if (role !== "button" || typeof name !== "string" || name.length > 160 ||
      /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name) || !/^Play\s+\S/i.test(name) ||
      /^Play\s+(?:all|next|previous|random|queue|pause)\b/i.test(name)) continue;
    if (/sign[\s_-]*in|log[\s_-]*in|subscribe|purchase|payment|\bbuy\b/i.test(name)) return;
    return { kind: "browser_click", host: YOUTUBE_MUSIC_HOST, ref: `@${ref}`, label: name };
  }
}

/** The local player-bar receipt must supply both fields and a playing state.
 * Values from the page are bounded display data and never sent to the model. */
export function youtubeMusicReply(title: unknown, artist: unknown, playing: boolean): string {
  const track = displayText(title);
  const performer = displayText(artist);
  if (track && performer && playing) return `Playing ${track} by ${performer}.`;
  if (track) return `The player shows ${track}${performer ? ` by ${performer}` : ""}. Playback could not be confirmed.`;
  return "The player did not show a song title. Playback could not be confirmed.";
}

const NO_CONTROL = "No named Play control was found in the search results.";
const CONTROL = "First result: ";
const TITLE = "Player title: ";
const ARTIST = "Player artist: ";
const PLAYING = "Player state: Pause control visible";

function displayText(value: unknown): string {
  return typeof value === "string"
    ? value.replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, " ").trim().slice(0, 200) : "";
}

/** These lines are produced locally from checked snapshot refs and the player
 * bar. Each occupies its own entry, separate from the untrusted snapshot text. */
export function musicSnapshotLines(
  refs: Record<string, unknown>, searchPage: boolean,
  title: unknown, artist: unknown, playing: boolean,
): string[] {
  const target = searchPage ? firstMusicPlayControl(refs) : undefined;
  return [
    target ? `${CONTROL}${target.label} (${target.ref})` : NO_CONTROL,
    TITLE + displayText(title),
    ARTIST + displayText(artist),
    playing ? PLAYING : "Player state: Playback unconfirmed",
  ];
}

function readMusicSnapshot(lines: readonly string[]) {
  // PcPlanApproval.view() displays the step preview, untrusted notice, raw
  // snapshot (one string) and these four local lines. Never parse the raw text
  // for the local playback receipt.
  if (lines.length !== 7 || !lines[4]?.startsWith(TITLE) || !lines[5]?.startsWith(ARTIST)) return;
  const match = /^First result: (.+) \((@e[1-9][0-9]*)\)$/.exec(lines[3]!);
  const target = match && firstMusicPlayControl({ [match[2]!.slice(1)]: { role: "button", name: match[1] } });
  return {
    target: target || undefined,
    title: lines[4].slice(TITLE.length),
    artist: lines[5].slice(ARTIST.length),
    playing: lines[6] === PLAYING,
  };
}

export interface YoutubeMusicSource {
  available(): Promise<boolean>;
  play(query: string): Promise<string>;
}

/** Use the existing HUD plan approval for both phases. The second plan can be
 * proposed only once the first snapshot supplies an exact ref and label. */
export function createYoutubeMusic(options: {
  plans: Pick<PcPlanApproval, "propose" | "view" | "stop">;
  browser: Pick<OwnBrowser, "enabled" | "allowsMusic">;
  plansEnabled: () => boolean;
}): YoutubeMusicSource {
  const { plans, browser, plansEnabled } = options;
  let busy = false;
  const available = async () => plansEnabled() && browser.enabled && await browser.allowsMusic();

  async function approvedPlan(steps: BrowserPcPlanStep[], deadline: number): Promise<PcPlanView | undefined> {
    if (Date.now() >= deadline || !await available()) return;
    await plans.propose({ steps });
    const id = plans.view()?.id;
    if (!id) return;
    for (;;) {
      const view = plans.view();
      if (!view || view.id !== id) return;
      if (view.phase === "finished") {
        return view.outcomes.every(outcome => outcome?.status === "done") ? view : undefined;
      }
      if (view.phase === "cancelled" || view.phase === "expired") return;
      if (Date.now() >= deadline) {
        plans.stop(id);
        return;
      }
      await delay(50);
    }
  }

  return {
    available,
    async play(query) {
      if (!await available()) return "YouTube Music is unavailable in Bakshi's browser.";
      if (busy) return "Review or stop the current music plan first.";
      busy = true;
      const deadline = Date.now() + 120_000;
      try {
        const search = await approvedPlan(youtubeMusicSearchSteps(query), deadline);
        if (!search) return "The YouTube Music search did not complete.";
        const before = readMusicSnapshot(search.steps[1] ?? []);
        if (!before?.target) return NO_CONTROL;
        const playback = await approvedPlan([before.target, { kind: "browser_snapshot", host: YOUTUBE_MUSIC_HOST }], deadline);
        if (!playback) return "The YouTube Music play step did not complete.";
        const after = readMusicSnapshot(playback.steps[1] ?? []);
        const changed = before.title !== after?.title || before.artist !== after?.artist || !before.playing;
        // An old, already playing track is not evidence that the requested
        // result started playing. A title from the actual player is required.
        return youtubeMusicReply(after?.title, after?.artist, changed && after?.playing === true);
      } finally {
        busy = false;
      }
    },
  };
}
