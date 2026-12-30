/** The company behind the brain, as people know it. */
export function brainCompany(provider: string | undefined): string {
  return ({ gemini: "Google", openai: "OpenAI", anthropic: "Anthropic", openrouter: "OpenRouter" } as Record<string, string>)[provider ?? ""] ?? "the AI company";
}

/** Where the owner's questions go, in plain words: under the message box and in the Brain panel. */
export function brainPrivacy(provider: string | undefined): { short: string; long: string } | null {
  if (!provider || provider === "disabled") return null;
  if (provider === "local") return { short: "Answers are made on this PC.", long: "Your questions are answered on this PC and are not sent to an AI company." };
  const google = provider === "gemini";
  const company = brainCompany(provider);
  return {
    short: google ? "Goes to Google, where people may read it." : `Goes to ${company}.`,
    long: `What you ask, typed or spoken, goes to ${company} for the answer, with the last messages and what Bakshi needs from your notes. `
      + (google ? "With a free Google key, Google may use it to improve its products and people there may read it. " : "")
      + "So leave out passwords, ID numbers, health and anything you would not want read.",
  };
}
