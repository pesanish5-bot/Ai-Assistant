export const TEST_CHECK_NOTE_LIMIT = 200;

export const TEST_CHECKS = [
  { id: "speaking-orb", label: "Ask a question. Does the orb spin while Ultron speaks?" },
  { id: "slow-filler", label: "On a slow turn, listen for “One moment.”" },
  { id: "open-notepad", label: "Say “Open Notepad.” Check that the app opens." },
  { id: "read-notepad", label: "Say “What does Notepad say?” Review the preview, click Yes in the Windows box, and listen for the answer." },
  { id: "click-bold", label: "Say “Click Bold in Notepad.” Review it, click Yes in the Windows box, and check the result." },
  { id: "deny-approval", label: "Click No on one approval. Listen for “Okay, cancelled.”" },
  { id: "screen-answer", label: "Say “What's on my screen?” Review a harmless screenshot, click Yes in the Windows box, and listen for the answer." },
  { id: "hud-voice", label: "Pick a new voice using Voice ‹ or ›, then listen to a reply." },
  { id: "spoken-voice", label: "Say “Change your voice to Onyx,” then listen to a reply." },
  { id: "voice-speed", label: "Say “Speak faster,” then “Normal speed.” Check the speed after each change." },
  { id: "hindi-reply", label: "Ask a Hindi question and check the spoken answer." },
  { id: "repeating-reminder", label: "Set a repeating reminder and check that it appears in “List reminders.”" },
  { id: "clipboard-preview", label: "Copy something harmless and ask “What's on my clipboard?” Check the preview before approving." },
] as const;

export type TestCheckId = (typeof TEST_CHECKS)[number]["id"];
export type TestCheckMark = "pass" | "fail";
export type TestCheckRecord = { status: TestCheckMark; note: string; at: string };
export type TestCheckRecords = Partial<Record<TestCheckId, TestCheckRecord>>;

export function isTestCheckId(value: unknown): value is TestCheckId {
  return TEST_CHECKS.some(check => check.id === value);
}
