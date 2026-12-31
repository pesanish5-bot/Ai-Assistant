import type { Together } from "../together.ts";
import type { SkillDefinition } from "./types.ts";

/** Private things that no model should see: a letter to oneself, a message kept until morning, his day off. The runtime asks Together first, so nothing is routed by phrase alone. */
export function createTogetherSkill(together: Together): SkillDefinition<{ cloudUsed: false }> {
  return {
    id: "together",
    name: "Between us",
    description: "Keeps a letter to yourself and a message until morning on this PC, and takes a day off.",
    routes: [{ phrases: ["letter to future me", "sleep on it", "open my letter", "show my message", "take the day off"], weight: 12, exact: true }],
    async execute({ message, now }) {
      return { skill: "together", timestamp: now.toISOString(), summary: await together.command(message), sections: [], data: { cloudUsed: false }, warnings: [] };
    },
  };
}
