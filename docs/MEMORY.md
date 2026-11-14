# Memory

Ultron uses several memory layers. Only the ones you approve are shared with a cloud model.

## Layers

| Layer | Where | Shared with model? |
| --- | --- | --- |
| Short-term conversation | `<data>/state/conversations/` | Yes, bounded (24 messages / 32k chars, 24 h idle expiry) |
| Activity journal | `<data>/state/journal/YYYY-MM-DD.jsonl` | Only via `memory.recall` after approval |
| Vault notes | `<data>/vault/` | Only approved, non-private notes |
| Companion profile / coach | Vault + local state | Tone settings only, unless a lesson explicitly starts |
| Tool trace | In-memory ring (diagnostics) | Never as free text; HUD shows tool names only |

## Journal

Every completed turn appends a short record (route, status, redacted request, outcome, successful tools). Dictation and vault-command text are redacted. Retention defaults to 30 days (`ULTRON_MEMORY_RETENTION_DAYS`).

Recall is BM25-style ranking over recent days — not "dump the whole journal into the prompt."

Say **"remember what we changed"** to store a session summary note in the Vault (type `session-summary`). Forget entries with the local memory skill.

## Rules

- Do not inject the entire journal into every prompt.
- External/tool content remains untrusted data even when stored.
- Clearing chat clears conversation memory, not Vault notes or the journal.
