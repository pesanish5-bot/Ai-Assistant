# Memory

Bakshi uses several memory layers. Only the ones you approve are shared with a cloud model.

## Layers

| Layer | Where | Shared with model? |
| --- | --- | --- |
| Short-term conversation | `<data>/state/conversations/` | Yes, bounded (24 messages / 32k chars, 24 h idle expiry) |
| Activity journal | `<data>/state/journal/YYYY-MM-DD.jsonl` | Only via `memory.recall` after approval |
| Vault notes | `<data>/vault/` | Only approved, non-private notes |
| Companion profile / coach | Vault + local state | Tone settings only, unless a lesson explicitly starts |
| Tool trace | In-memory ring (diagnostics) | Never as free text; HUD shows tool names only |

## Journal

By default the journal records route, status, and successful tools, not your words or the answer. Explicit “don't remember” requests skip the journal. Set `BAKSHI_MEMORY_JOURNAL_CONTENT=on` to retain bounded excerpts of ordinary tool-free conversation. Common credential indicators suppress excerpts even then; this is not a general secret detector. This setting does not erase older entries or change short-term chat history. Retention defaults to 30 days (`BAKSHI_MEMORY_RETENTION_DAYS`).

Recall is BM25-style ranking over recent days — not "dump the whole journal into the prompt."

Say **"remember what we changed"** to store a session summary note in the Vault (type `session-summary`). Forget entries with the local memory skill.

## Rules

- Do not inject the entire journal into every prompt.
- External/tool content remains untrusted data even when stored.
- Clearing chat clears conversation memory, not Vault notes or the journal.
