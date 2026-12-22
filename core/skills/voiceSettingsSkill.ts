import type { SkillDefinition, SkillResult } from "./types.ts";
import {
  END_SILENCE_MS,
  TTS_SPEED,
  TTS_VOICES,
  readVoiceTuning,
  voiceTuningPath,
  writeVoiceTuning,
  type TalkLanguage,
  type TtsVoiceId,
} from "../voiceTuning.ts";

export interface VoiceSettingsData {
  changed: "speed" | "wait" | "voice" | "language" | null;
  ttsSpeed: number;
  endSilenceMs: number;
  ttsVoice: TtsVoiceId;
}

const SPEED_STEP = 0.1;
const WAIT_STEP_MS = 200;

const FASTER = ["speak faster", "talk faster", "speak a bit faster", "speak quicker", "speed up", "थोड़ा तेज़ बोलो", "तेज़ बोलो", "তাড়াতাড়ি বলো", "तेज बोलो", "tez bolo", "thoda tez bolo", "jaldi bolo", "taratari bolo"];
const SLOWER = ["speak slower", "talk slower", "speak more slowly", "speak a bit slower", "slow down", "धीरे बोलो", "आराम से बोलो", "আস্তে বলো", "धीरे-धीरे बोलो", "dheere bolo", "dhire bolo", "aaram se bolo", "aste bolo", "aaste bolo"];
const NORMAL_SPEED = ["normal speed", "reset your speed", "speak normally", "speak at normal speed"];
const VOICE = ["change your voice", "change voice", "switch your voice", "switch voice", "use a british voice",
  "use the british voice", "use an american voice", "next voice", "different voice", "another voice"];
const WAIT_LONGER = ["wait longer", "don't cut me off", "dont cut me off", "give me more time", "wait a bit longer"];
const WAIT_SHORTER = ["answer quicker", "answer faster", "wait less", "don't wait so long", "dont wait so long"];

/** "Talk to me in Hindi" fixes the language for listening and answering until "auto language". */
const LANGUAGES: Record<TalkLanguage, { phrases: string[]; reply: string }> = {
  hi: { reply: "ठीक है, अब से मैं हिंदी में ही बात करूँगा।", phrases: [
    ...["Hindi"].flatMap((name) => [`speak ${name}`, `speak in ${name}`, `talk in ${name}`, `talk to me in ${name}`, `speak to me in ${name}`, `let's talk in ${name}`, `answer me in ${name}`]),
    "hindi mein baat karo", "hindi me baat karo", "mujhse hindi mein baat karo", "हिंदी में बात करो", "हिन्दी में बात करो",
    "मुझसे हिंदी में बात करो", "मुझसे हिन्दी में बात करो", "तुम मुझसे हिंदी में बात करो", "हिंदी में बोलो", "हिन्दी में बोलो", "হিন্দিতে কথা বলো", "হিন্দিতে বলো"] },
  bn: { reply: "ঠিক আছে, এখন থেকে আমি বাংলাতেই কথা বলব।", phrases: [
    ...["Bengali", "Bangla"].flatMap((name) => [`speak ${name}`, `speak in ${name}`, `talk in ${name}`, `talk to me in ${name}`, `speak to me in ${name}`, `let's talk in ${name}`, `answer me in ${name}`]),
    "banglay kotha bolo", "বাংলায় কথা বলো", "বাংলাতে কথা বলো", "আমার সাথে বাংলায় কথা বলো", "বাংলায় বলো", "बंगाली में बात करो", "बांग्ला में बात करो", "बंगाली में बोलो"] },
  en: { reply: "Okay, I'll stick to English from now on.", phrases: [
    "speak english", "speak in english", "talk in english", "talk to me in english", "speak to me in english", "let's talk in english", "answer me in english",
    "english mein baat karo", "अंग्रेजी में बात करो", "अंग्रेज़ी में बात करो", "इंग्लिश में बात करो", "ইংরেজিতে কথা বলো", "ইংলিশে কথা বলো"] },
  auto: { reply: "Okay, I'll follow whichever language you speak.", phrases: [
    "auto language", "automatic language", "follow my language", "any language", "ऑटो लैंग्वेज", "ऑटो भाषा", "অটো ল্যাঙ্গুয়েজ", "অটো ভাষা"] },
};

const withEnding = (phrase: string) => ["", " please", " now", " only", " from now on", " bro", " ना", " না"].map((ending) => phrase + ending);

/**
 * Lower-case, NFC, punctuation to spaces. Keeps combining marks (\p{M}):
 * Hindi and Bengali vowel signs and the nukta are marks, so dropping them
 * turned "तेज़ बोलो" into "त ज ब ल" and no Indic phrase ever matched.
 */
function normalizeCommand(value: string): string {
  return value.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s']/gu, " ").replace(/\s+/g, " ").trim();
}

function includesAny(text: string, phrases: string[]): boolean {
  return phrases.some((phrase) => text.startsWith(normalizeCommand(phrase)));
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

/**
 * "Speak faster", "use the Onyx voice", "wait longer": the same settings as
 * the HUD Voice panel, changed by voice or text without a model call. The
 * voice host reads them for every sentence, so this reply already uses them.
 */
export function createVoiceSettingsSkill(path: () => string = () => voiceTuningPath()): SkillDefinition<VoiceSettingsData> {
  return {
    id: "voice-settings",
    name: "Voice settings",
    description: "Change Bakshi's speaking speed, voice, or how long it waits after you stop.",
    priority: 9,
    routes: [{ phrases: [...FASTER, ...SLOWER, ...NORMAL_SPEED, ...VOICE, ...WAIT_LONGER, ...WAIT_SHORTER], weight: 14 },
      // Whole sentences only: "speak Hindi words for hello" is a question, not a setting.
      { phrases: Object.values(LANGUAGES).flatMap((language) => language.phrases.flatMap(withEnding)), weight: 14, exact: true }],
    async execute(context): Promise<SkillResult<VoiceSettingsData>> {
      const file = path();
      const text = normalizeCommand(context.message);
      const current = readVoiceTuning(file);
      const speed = current.ttsSpeed ?? TTS_SPEED.default;
      const wait = current.endSilenceMs ?? END_SILENCE_MS.default;
      const voice: TtsVoiceId = current.ttsVoice ?? "michael";
      let summary: string;
      let changed: VoiceSettingsData["changed"] = null;
      let next = { ttsSpeed: speed, endSilenceMs: wait, ttsVoice: voice };

      const language = (Object.keys(LANGUAGES) as TalkLanguage[]).find((id) =>
        LANGUAGES[id].phrases.flatMap(withEnding).some((phrase) => text === normalizeCommand(phrase)));
      if (language) {
        writeVoiceTuning({ talkLanguage: language === "auto" ? null : language }, file);
        changed = "language";
        summary = LANGUAGES[language].reply;
      } else if (includesAny(text, FASTER) || includesAny(text, SLOWER) || includesAny(text, NORMAL_SPEED)) {
        const target = includesAny(text, NORMAL_SPEED) ? TTS_SPEED.default
          : Math.round(Math.min(TTS_SPEED.max, Math.max(TTS_SPEED.min, speed + (includesAny(text, FASTER) ? SPEED_STEP : -SPEED_STEP))) * 100) / 100;
        if (target === speed && !includesAny(text, NORMAL_SPEED)) {
          summary = includesAny(text, FASTER) ? "I'm already as fast as I go." : "I'm already as slow as I go.";
        } else {
          writeVoiceTuning({ ttsSpeed: target === TTS_SPEED.default ? null : target }, file);
          changed = "speed";
          next = { ...next, ttsSpeed: target };
          summary = includesAny(text, NORMAL_SPEED) ? "Back to my normal speed."
            : `Okay, I'll speak ${target > speed ? "faster" : "slower"} (${target.toFixed(2)}×).`;
        }
      } else if (includesAny(text, WAIT_LONGER) || includesAny(text, WAIT_SHORTER)) {
        const longer = includesAny(text, WAIT_LONGER);
        const target = Math.min(END_SILENCE_MS.max, Math.max(END_SILENCE_MS.min, wait + (longer ? WAIT_STEP_MS : -WAIT_STEP_MS)));
        if (target === wait) {
          summary = longer ? "I'm already waiting as long as I can." : "I already answer as soon as I can.";
        } else {
          writeVoiceTuning({ endSilenceMs: target === END_SILENCE_MS.default ? null : target }, file);
          changed = "wait";
          next = { ...next, endSilenceMs: target };
          summary = `Okay, I'll wait ${seconds(target)} after you stop before answering.`;
        }
      } else {
        const ids = TTS_VOICES.map((option) => option.id);
        let chosen: TtsVoiceId | undefined = TTS_VOICES.find((option) => new RegExp(`\\b${option.id}\\b`).test(text))?.id;
        if (!chosen && /\bbritish\b/.test(text)) chosen = "george";
        if (!chosen && /\bamerican\b/.test(text)) chosen = "michael";
        if (!chosen && /\b(?:next|different|another)\b/.test(text)) chosen = ids[(ids.indexOf(voice) + 1) % ids.length];
        if (!chosen) {
          summary = `I don't have that voice. I can use: ${TTS_VOICES.map((option) => option.label.replace(/ \(British\)$/, "")).join(", ")}.`;
        } else {
          writeVoiceTuning({ ttsVoice: chosen === "michael" ? null : chosen }, file);
          changed = "voice";
          next = { ...next, ttsVoice: chosen };
          const label = TTS_VOICES.find((option) => option.id === chosen)!.label;
          summary = `Okay, this is my ${label} voice.`;
        }
      }
      return {
        skill: "voice-settings",
        timestamp: context.now.toISOString(),
        summary,
        sections: [],
        data: { changed, ...next },
        warnings: [],
      };
    },
  };
}
