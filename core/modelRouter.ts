import type { ModelTier } from "./llm.ts";

export interface TierDecision {
  tier: ModelTier;
  /** Stable machine-readable reason, logged with every routed turn. */
  reason:
    | "default"
    | "voice_latency"
    | "explicit_depth_request"
    | "hard_question"
    | "code_content"
    | "analysis_request"
    | "long_request"
    | "tier_not_configured";
}

const EXPLICIT_DEPTH = /\b(?:think\s+(?:hard|deeply|carefully|it\s+through)|deep\s+(?:dive|analysis)|reason\s+(?:through|step\s+by\s+step)|take\s+your\s+time|(?:strong(?:er)?|big(?:ger)?)\s+brain)\b|(?:सोच\s*(?:के|कर|समझ\s*(?:के|कर))|ध्यान\s+से\s+सोच)|(?:ভেবে|চিন্তা\s+করে)\s+(?:বল|দেখ|উত্তর)/iu;

/** Maths a fast model often gets wrong; worth the wait when spoken too. */
const HARD_QUESTION = /\b(?:prove|proof|theorem|derive|derivation|derivatives?|differentiate|integrals?|integrate|equations?|probability|matrix|matrices|determinant|eigenvalues?|time\s+complexity|recurrence\s+relation|truth\s+table|k-?map)\b|सिद्ध\s+कर|समीकरण|प्रायिकता|समाकलन|अवकलन|প্রমাণ\s+কর|সমীকরণ|সম্ভাব্যতা|সমাকলন|অন্তরীকরণ/iu;

const CODE_CONTENT = /```|\b(?:stack\s*trace|traceback|exception|compile\s+error|type\s+error|build\s+(?:is\s+)?(?:fail|broken)|failing\s+tests?|unit\s+tests?|refactor|debug|pull\s+request|merge\s+conflict|git\s+(?:diff|rebase|bisect)|typescript|javascript|python|rust|golang|sql\s+query|regex|regular\s+expression|api\s+endpoint|function|class\s+\w+|null\s+pointer|segfault)\b/i;

const ANALYSIS_REQUEST = /\b(?:analy[sz]e|compare|trade-?offs?|pros\s+and\s+cons|architecture|design\s+(?:a|an|the)|strategy|plan\s+(?:out|in\s+detail)|step[-\s]by[-\s]step|prove|derive|evaluate|root\s+cause)\b/i;

const LONG_REQUEST_CHARACTERS = 700;

/**
 * Pick a model tier for one turn. The rules are ordered and pure, so the same
 * message always routes the same way and the logged reason explains why.
 *
 * Spoken turns stay on the fast model unless the user asks for depth or for hard maths:
 * a slower model makes conversation feel broken long before it feels smarter.
 */
export function selectModelTier(
  message: string,
  source: "text" | "voice",
  available: { reasoning: boolean; coding: boolean },
): TierDecision {
  const configured = (tier: ModelTier, reason: TierDecision["reason"]): TierDecision => {
    if (tier === "reasoning" && !available.reasoning) return { tier: "fast", reason: "tier_not_configured" };
    if (tier === "coding" && !available.coding) {
      // Code questions are still better served by the reasoning model than the fast one.
      return available.reasoning ? { tier: "reasoning", reason } : { tier: "fast", reason: "tier_not_configured" };
    }
    return { tier, reason };
  };

  if (EXPLICIT_DEPTH.test(message)) return configured("reasoning", "explicit_depth_request");
  if (HARD_QUESTION.test(message)) return configured("reasoning", "hard_question");
  if (source === "voice") return { tier: "fast", reason: "voice_latency" };
  if (CODE_CONTENT.test(message)) return configured("coding", "code_content");
  if (ANALYSIS_REQUEST.test(message)) return configured("reasoning", "analysis_request");
  if (message.length > LONG_REQUEST_CHARACTERS) return configured("reasoning", "long_request");
  return { tier: "fast", reason: "default" };
}
