export const VOICE_MODES = ["local", "grok", "fish"] as const;
export type VoiceMode = typeof VOICE_MODES[number];
export type VoiceAvailability = { grok: boolean; fish: boolean };

export function readVoiceMode(value: string | null): VoiceMode {
  return VOICE_MODES.find(mode => mode === value) ?? "local";
}

export function voiceModeAvailable(mode: VoiceMode, available: VoiceAvailability): boolean {
  return mode === "local" || available[mode];
}

/** A live or still connecting paid session must be stopped before switching providers. */
export function changeVoiceMode(current: VoiceMode, requested: string, busy: boolean, available: VoiceAvailability): VoiceMode {
  if (busy || !VOICE_MODES.some(mode => mode === requested)) return current;
  const mode = readVoiceMode(requested);
  return voiceModeAvailable(mode, available) ? mode : current;
}
