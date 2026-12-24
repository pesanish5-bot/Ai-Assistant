# Bakshi for college (invite-only test website)

A private study website for a few invited friends (18+). Separate from the PC app and from `student-web/` (the school version). It reuses Bakshi's own PDF maker, file reader and teaching rules from `core/`.

**Try it on this PC, without a key and without spending anything:** `npm run try`, then open the link it prints. A pretend model answers, and the data goes to a throwaway folder.

## How it works

- One small server with a disk. Accounts, chats and limits are in one SQLite file (built into Node 24); each student has one folder, `students/<id>/`, for files and PDFs.
- The student always comes from the sign-in cookie, never from the request. Passwords, sessions and invite links are kept only as fingerprints.
- `lib/claude.ts` is the only place that asks the model. It sets the most a call can cost aside first (`Db.hold`), so the caps hold also when many ask at once.
- The owner's page (`/admin`) shows use, cost, problems and feedback, never chats, file names or PDFs. Whoever runs the server could open the disk; the invite page says so.
- Settings: `.env.example`.

## Before it goes online

1. Owner's OK for a host with a disk and for an API key with its own spending limit in the provider's console.
2. On Linux: `poppler-utils`, `chromium`, and fonts for maths and Indian languages. Reading scans and printing PDFs there is **not tested yet**; on Windows both work.
3. Only behind HTTPS (the cookie needs it), one server process, and a daily copy of the data folder.
4. A first check with a real model: answer quality and real cost.

## Known limits

- A PDF being made is lost when the server restarts; its place in today's limit stays used.
- Someone who knows a friend's name can block sign-in with that name for 15 minutes at a time.
- No subject spaces and no memory across chats yet.
