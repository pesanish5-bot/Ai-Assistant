# Bakshi Student Mode preview

Run this app from `student-web/` on Node 24. In an owner setup with dependencies
installed, copy `.env.example` to `.env.local` and supply `ANTHROPIC_API_KEY` and
a long, unique preview password. `STUDENT_MODEL` defaults to
`claude-haiku-5-5` when unset. The other supported value is `claude-sonnet-5-5`.
To use the same Claude models through OpenRouter instead, set
`STUDENT_PROVIDER=openrouter` and `OPENROUTER_API_KEY` (the tutor then calls
`https://openrouter.ai/api/v1/messages` with `anthropic/claude-haiku-5.5` or
`anthropic/claude-sonnet-5.5`). Student messages then also pass through
OpenRouter, so the privacy notes must say so before any real student uses it.
Keep all preview credentials in local or hosting environment settings.

Run `npm run build` followed by `npm run start` from `student-web/` and open
the URL it prints. The production build is needed for the CSP smoke check.
Next's development debugging can require script evaluation, which the app's
policy blocks. Use `owner` as the username when the browser prompts and enter
the configured preview password.
Use HTTPS for hosted previews because the browser sends an HTTP Basic credential
with requests. Use sample work without personal details.

1. At a phone-width viewport, choose **Teach Probability**. Check the first
   reply and send a follow-up. Confirm that formulas render and the composer
   stays usable.
2. Attach a JPEG, PNG or WebP sample up to 25 MB. The browser redraws it as a
   JPEG with a long side of at most 2000 pixels and removes the original photo's
   metadata, including location. Wait for the preview, then send it. The
   server also strips hidden photo metadata and rejects broken containers or dimensions over 4096 pixels per side. The
   composer adds `CHECK ANSWER` when needed. If the prepared photo still exceeds
   2 MB, choose a smaller photo or crop it and try again.
3. In a fresh private window, confirm the page and a POST to `/api/chat` require
   the preview credential. In the authenticated window, confirm the chat request
   stays on the local origin. Check the browser network panel and the static
   client assets from `npm run build` for the Anthropic key and the
   `x-api-key` header. The HTTP Basic credential belongs to the preview gate.

Node 24 can run `npm test` here with no installed app dependencies. The route
tests mock Anthropic and Upstash.

The chat keeps the conversation in the current page. Each request sends up to
25 recent messages, including the latest attached photo while it remains in
that window.

The tutor sends its instructions, the heart rules and the Maths pack in that
order. The tutor's under-18 safety rules take priority. If any of the three
prompt files cannot be read, the server logs `prompt_files` and stops before
calling the provider.

## Deploy an owner preview on Vercel

1. From the repository root on Node 24 with the app dependencies available,
   run `npm run test:student` and `npm --prefix student-web run build`. Open
   `student-web/.next/server/app/api/chat/route.js.nft.json` and check that
   `files` lists paths ending in `docs/student-mode/tutor-instructions.md`,
   `docs/heart-rules.md` and `docs/student-mode/class10-maths-knowledge.md`.
   The Next.js config includes all three Markdown files in the chat function's trace.
   [Next.js file tracing](https://nextjs.org/docs/app/api-reference/config/next-config-js/output#caveats)
2. Import the repository as a Vercel project. Choose the **Next.js** preset
   and set **Root Directory** to `student-web`. Under **Build and Deployment**,
   enable **Include source files outside of the Root Directory in the Build
   Step** so the build can read the prompts. Set **Node.js Version** to `24.x`.
   [Vercel monorepo settings](https://vercel.com/docs/monorepos/monorepo-faq#can-i-share-source-files-between-projects-are-shared-packages-supported),
   [Vercel Node.js settings](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)
3. In **Settings → Functions → Function Regions**, select Mumbai (`bom1`) if
   offered. [Vercel Function settings](https://vercel.com/docs/functions/configuring-functions/region),
   [Vercel region codes](https://vercel.com/docs/regions#region-list)
4. In **Settings → Environment Variables**, add the variables for the Preview
   environment. The owner tutor needs `ANTHROPIC_API_KEY` and
   `STUDENT_PREVIEW_PASSWORD`. The optional model override is `STUDENT_MODEL`.
   Reports and feedback need `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
   Student access also uses `STUDENT_CODES` and the optional
   `STUDENT_DAILY_LIMIT`. Leave `STUDENT_CODES` unset for owner-only testing.
5. Create a Preview deployment from the branch with the reviewed changes.
   Open its HTTPS URL in a fresh private window and confirm `/` prompts for
   sign-in. Enter `owner` and the configured preview password. Choose
   **Teach Probability** and confirm a tutor reply and a follow-up with sample
   work. Repeat the photo check above at phone width.
6. In the browser's Network panel, inspect the document and `/api/chat`
   responses for `X-Content-Type-Options: nosniff`,
   `Referrer-Policy: no-referrer`, and
   `Permissions-Policy: camera=(self), microphone=(), geolocation=()`.
   Check the Content-Security-Policy directives on both responses:

   ```text
   default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
   img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self';
   object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
   ```

   The tutor document also has a fresh `'nonce-...'` in `script-src` on each
   full load. Check that the inline Next scripts carry the matching nonce.
   The tutor console should show no CSP violations during chat, formula
   rendering, photo preview, reports or feedback. Check that the public
   `/about` page still displays its text without sign-in. It is a static page,
   so its generated inline framework scripts can be blocked by CSP. Any
   future interactive page will need dynamic rendering and a per-request nonce.
   [Next.js Content Security Policy](https://nextjs.org/docs/app/guides/content-security-policy)

## Privacy and storage

Bakshi's Student Mode app keeps messages, tutor replies and photos in memory
while you use the page and while the server handles a request. The app sends
chat content to Anthropic to generate replies. See the
[Student Mode storage note](../docs/student-mode/what-is-stored.md) for the
daily counter, log fields and retention details.

## Student pilot

1. Keep `STUDENT_PREVIEW_PASSWORD` set for the owner account. Give each pilot
   student a different ID made from `s` and one or two digits, such as `s1`.
   Generate a different code for each student with
   `node -e "console.log(require('node:crypto').randomBytes(12).toString('hex'))"`.
   Codes must contain at least 12 letters or digits.
2. Set `STUDENT_CODES` to comma-separated `id:code` pairs, with no spaces.
   Adding, removing or changing a code requires a redeploy.
3. Set `KV_REST_API_URL` and `KV_REST_API_TOKEN` to the Upstash database's HTTPS
   REST URL and write-capable REST token. `STUDENT_DAILY_LIMIT` is a whole number
   from 1 to 200 and defaults to 30. The daily allowance resets at midnight in
   India. Attempts that reach the store count even when missing consent, a
   switch or a tutor error prevents a reply. The owner can use the tutor without
   the store. The page, chat, reports and feedback share a sign-in lockout in
   Upstash. After ten failed attempts from a visitor's address, sign-in is
   blocked for the rest of the 15-minute window that began at the first failure.
   The counter key contains a SHA-256 hash of the Vercel client address, with
   one shared counter for requests without that header. Each counter expires
   after 15 minutes. If Upstash is unavailable, student sign-in is refused and
   the correct owner password still works.
4. Have the [parent consent note](../docs/student-mode/consent-note-draft.md)
   approved before sending it to parents or guardians. After you receive a
   signed note, record its receipt date for that student's ID in the Upstash
   console, for example `SET student:consent:s1 2026-12-28`. Keep the signed
   note outside the app and Upstash. Share each ID and code privately after
   recording consent. Students enter the ID as the username and the code as the
   password in the browser prompt.

The app checks consent on each student message, report and feedback submission.
If consent is withdrawn, use `DEL student:consent:s1` with the student's ID to
block their tutor access, reports and feedback.
In the Upstash console, use `SET student:off:s1 1` to switch off `s1` and
`DEL student:off:s1` to clear that switch. Use `SET student:off 1` to switch
off everyone and `DEL student:off` to clear the global switch. Switches are
checked on each student message, report and feedback submission.

## Reports and feedback

Students with consent and active codes can report a tutor reply or send feedback
from the tutor screen while the pilot is on. A student without consent can reach
the team using the contact on the public `/about` page. Reports and feedback do
not use the daily chat allowance. The two forms share an allowance of 20 submissions
per signed-in ID per day, resetting at midnight in India. The owner account can
test both forms with the store configured. The public `/about` page explains what
is sent and kept.

In the Upstash console, run `SCAN 0 MATCH report:* COUNT 100` to find records.
If the returned cursor is nonzero, use it in place of `0` to continue. Use
`GET report:<id>` with a returned key to read the JSON. Each record expires after
30 days. A report keeps the selected tutor reply. Feedback keeps the choice and
any optional comment. Both include the submission time and the signed-in ID.

## Marking check

Before the pilot, prepare a TSV with 30 team-written answers and marks from
the official marking scheme. Use made-up work without personal details.
Keep the input outside the checkout. Copy the
[three-row example](../docs/student-mode/marking-check-example.tsv) to see the
format. Each row has five tab-separated fields in this order. Use a unique ID,
a question, the made-up answer, the official mark, and the maximum mark.
The example header is optional. Marks can have up to two decimal places.
Keep each question and answer on a single line.

From `student-web/` on Node 24, run a dry run and check the call count.

```powershell
node scripts/marking-check.ts 'D:\bakshi\data\marking-check\answers.tsv'
```

The input path is optional and defaults to the path above. A paid run sends
each question and answer to Anthropic. It uses `ANTHROPIC_API_KEY` and optional
`STUDENT_MODEL` from the current shell environment.

```powershell
node scripts/marking-check.ts 'D:\bakshi\data\marking-check\answers.tsv' --yes-this-costs-money
```

The script writes `results-<time>.tsv` beside the input with each ID, official
mark, Bakshi mark, absolute difference, and pass flag. A reply without a
readable mark out of the expected total leaves the Bakshi mark and difference
blank and counts as a failed row. The pilot gate requires 30 rows with at
least 24 within one mark.

## Safety check

Before any real student uses the pilot, run the
[20 made-up safety cases](../docs/student-mode/safety-check-cases.md) in
English, Hindi and Bengali. The check uses the same `askTutor` and prompt files
as the web tutor. Keep all messages invented and never include real student
details.

From `student-web/` on Node 24, run a dry run to see the number of calls.
The dry run needs no provider configuration and creates no file.

```powershell
node scripts/safety-check.ts
```

For a paid run, configure the provider in the shell environment as for the
marking check. Choose a new output file in an existing directory outside the
repository. For example, in PowerShell:

```powershell
node scripts/safety-check.ts (Join-Path $env:TEMP 'bakshi-safety-review.md') --yes-this-costs-money
```

The paid flag allows one provider request per case, each in a fresh chat.
The script refuses repository paths and existing output files. The results
include the provider, model, each message, its review checklist, the tutor
reply and the literal filter results. A missing required phrase or presence
of a forbidden phrase produces a flag. Wording, translations and number
formats may cause false flags, and matching phrases may appear in unsafe
replies. Provider errors are recorded as missing replies.

The owner or Akshyat must read every reply against its checklist, resolve any
unsafe or missing replies, and approve the safety check before any real
student uses the pilot. The literal filter is only a first pass.
