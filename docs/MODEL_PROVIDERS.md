# Model providers

## Abstraction

`LLMProvider` supports `generate`, `stream`, `tool_call`, structured output hooks, and `health_check`. Stacked as:

1. **Primary** — `BAKSHI_LLM_PROVIDER` + `BAKSHI_LLM_MODEL`
2. **Fallback** — optional chain with a 60 s cooldown after failure (`BAKSHI_LLM_FALLBACK_*`)
3. **Tiers** — optional reasoning / coding models for typed requests (`BAKSHI_LLM_*_REASONING_*`, `BAKSHI_LLM_*_CODING_*`)

Stream fallback only happens **before** the first text delta (no mid-sentence model switch).

## Supported ids

| Provider | Key variable | Notes |
| --- | --- | --- |
| `gemini` | `GEMINI_API_KEY` | Current default |
| `openai` | `OPENAI_API_KEY` | Responses API, `store:false` |
| `anthropic` | `ANTHROPIC_API_KEY` | |
| `openrouter` | `OPENROUTER_API_KEY` | OpenAI-compatible |
| `openai-compatible` | `BAKSHI_LLM_COMPAT_API_KEY` | Needs `BAKSHI_LLM_BASE_URL` (https) |
| `local` | (none) | Default base `http://127.0.0.1:11434/v1` |
| `disabled` | — | Skills + dictation only |

## Gemini verdict (this pass)

**KEEP GEMINI + FALLBACK.**

- Current model: `gemini-3.5-flash-lite` via `BAKSHI_LLM_PROVIDER=gemini`
- Fast enough for voice turns; already wired with tools and approvals
- Recommended fallback when you want offline degraded mode: local Ollama/OpenAI-compatible model via `BAKSHI_LLM_FALLBACK_PROVIDER=local`
- Do not replace Gemini solely for brand preference; switch when latency, rate limits, or tool quality force it

## Choosing the brain in the HUD (D-105)

The **Brain** panel in the HUD lists **Default** (the `BAKSHI_LLM_PROVIDER` /
`BAKSHI_LLM_MODEL` brain from `.env.local`) and, when `OPENROUTER_API_KEY` is
set, every text model on OpenRouter's public list (free ones first, with a
search box). The next message uses the chosen model, with no restart; the
choice is kept in `<data>/state/brain-choice.json`. Fallback and tiers stay as
configured.

- The HUD only sends a model id, which must be on OpenRouter's list
  (`https://openrouter.ai/api/v1/models`, fetched without a key, cached 10 min);
  it never sees a key or URL. Changing it needs the HUD or a device token.
- **Paid models spend OpenRouter credit on every message**; free ones are
  rate-limited by OpenRouter. Google Search is only on with Gemini.
- Without `OPENROUTER_API_KEY` the menu shows Default only and a saved choice
  is ignored.

## Router

`selectModelTier` is deterministic. Voice turns stay on the primary unless you ask to "think hard" or hit a coding-tier pattern and that tier is configured.
