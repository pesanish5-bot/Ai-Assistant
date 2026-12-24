import type { OwnBrowser } from "./ownBrowser.ts";

export const YOUTUBE_MUSIC_HOST = "music.youtube.com";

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

export function youtubeMusicSearchUrl(query: string): string {
  const url = new URL(`https://${YOUTUBE_MUSIC_HOST}/search`);
  url.searchParams.set("q", youtubeMusicQuery({ query }));
  return url.href;
}

/** The first named Play button on the page is the top result (the refs themselves come in another order).
 * Only the role/name/ref of that button is used. Other page text
 * (including descriptions and instructions) never chooses a browser action. */
export function firstMusicPlayControl(refs: Record<string, unknown>, snapshot: string): { ref: string; label: string } | undefined {
  for (const [, ref] of snapshot.matchAll(/\[ref=(e[1-9][0-9]*)\b/g)) {
    const value = refs[ref];
    if (!value || typeof value !== "object") continue;
    const { role, name } = value as Record<string, unknown>;
    if (role !== "button" || typeof name !== "string" || name.length > 160 ||
      /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name) || !/^Play\s+\S/i.test(name) ||
      /^Play\s+(?:all|next|previous|random|queue|pause)\b/i.test(name)) continue;
    if (/sign[\s_-]*in|log[\s_-]*in|subscribe|purchase|payment|\bbuy\b/i.test(name)) return;
    return { ref: `@${ref}`, label: name };
  }
}

const REPLIES = {
  en: { ask: "May I play songs on YouTube Music when you ask? Click Yes on my screen once, and it starts.", again: "The Yes button is on my screen. I need that one click; saying yes is not enough for this. Then the song starts.", none: "I couldn't find that song on YouTube Music.",
    playing: (song: string) => `Playing ${song}.`, advert: (song: string) => `Starting ${song}. An advert plays first.`, unsure: "I opened the song, but I can't tell whether it is playing." },
  hi: { ask: "क्या मैं YouTube Music पर गाने चला सकता हूँ? मेरी स्क्रीन पर एक बार Yes दबा दो, गाना शुरू हो जाएगा।", again: "Yes बटन मेरी स्क्रीन पर है। बस एक क्लिक चाहिए, बोलकर हाँ कहना काफ़ी नहीं है। फिर गाना शुरू हो जाएगा।", none: "यह गाना YouTube Music पर नहीं मिला।",
    playing: (song: string) => `${song} चला दिया।`, advert: (song: string) => `${song} लगा दिया है, पहले एक विज्ञापन चलेगा।`, unsure: "गाना खोल दिया है, पर पता नहीं चल रहा कि वह बज रहा है या नहीं।" },
  bn: { ask: "আমি কি YouTube Music-এ গান চালাতে পারি? আমার স্ক্রিনে একবার Yes চাপো, গান শুরু হয়ে যাবে।", again: "Yes বোতামটা আমার স্ক্রিনে আছে। শুধু একটা ক্লিক চাই, মুখে হ্যাঁ বললে হবে না। তারপর গান শুরু হবে।", none: "এই গানটা YouTube Music-এ পেলাম না।",
    playing: (song: string) => `${song} চালিয়ে দিয়েছি।`, advert: (song: string) => `${song} দিয়েছি, আগে একটা বিজ্ঞাপন চলবে।`, unsure: "গানটা খুলেছি, কিন্তু বাজছে কি না বুঝতে পারছি না।" },
};

export interface YoutubeMusicSource {
  available(): Promise<boolean>;
  /** A song waits for the owner's one-time Yes on the screen. */
  waits?(): boolean;
  play(query: string, language?: keyof typeof REPLIES): Promise<string>;
}

/** One answer in the HUD covers every song; before that, nothing is opened. */
export function createYoutubeMusic(browser: Pick<OwnBrowser, "musicPermission" | "askMusic" | "playMusic" | "songWaits">): YoutubeMusicSource {
  return {
    available: async () => await browser.musicPermission() !== "no",
    waits: () => browser.songWaits,
    async play(query, language = "en") {
      const reply = REPLIES[language];
      const song = youtubeMusicQuery({ query });
      if (await browser.musicPermission() !== "yes") {
        const again = browser.songWaits;
        browser.askMusic(song);
        return again ? reply.again : reply.ask;
      }
      const player = await browser.playMusic(song);
      if (!player) return reply.none;
      // Only what the player itself shows counts as playing.
      return player.state === "unknown" ? reply.unsure : reply[player.state](player.song);
    },
  };
}
