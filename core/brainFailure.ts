import { brainCompany } from "../lib/brainPrivacy.ts";

/** What Bakshi says, on screen and aloud, when no answer came: what happened and what to do, in plain words. */
export function brainFailureMessage(code: string, provider: string | undefined, keyName: string): string {
  const local = provider === "local";
  const company = local ? "The AI on this PC" : brainCompany(provider).replace(/^the/, "The");
  if (code === "rate_limit") return `${company} is busy right now, or I asked too much in one minute. Wait a minute and ask me again. If it still does not work, today's limit may be used up; then it works again tomorrow.`;
  if (code === "timeout") return "The answer took too long, so I stopped waiting. Ask me again, or ask for a smaller part first.";
  if (code === "unavailable") return local
    ? "The AI on this PC is not running. Start it, then ask me again. Your tasks and notes still work."
    : `I cannot reach ${brainCompany(provider)} right now. Check the internet, then ask me again. Your tasks and notes still work.`;
  if (code === "authentication") return local
    ? "The AI on this PC did not let me in. Check its settings in the file .env.local, then restart me."
    : `${company} did not accept my key. Put a working ${keyName} in the file .env.local, then restart me.`;
  if (code === "configuration") return `${company} did not accept that question. Ask me in other words. If it happens every time, the name of the AI model in the file .env.local is probably wrong.`;
  if (code === "approval_missing") return "I did not send or change anything, because the Windows question was not answered with Yes in time. Ask me again, then click Yes.";
  return "Something went wrong and I could not finish. If you asked me to do something, check whether it happened before you ask again.";
}
