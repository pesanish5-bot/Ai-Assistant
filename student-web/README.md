# Bakshi Student Mode preview

Run this app from `student-web/` on Node 24. In an owner setup with dependencies
installed, copy `.env.example` to `.env.local` and supply `ANTHROPIC_API_KEY` and
a long, unique preview password. `STUDENT_MODEL` defaults to
`claude-haiku-5-5` when unset. The other supported value is `claude-sonnet-5-5`.
Keep all preview credentials in local or hosting environment settings.

Run `npm run dev` from `student-web/` and open the URL it prints. Use `owner` as
the username when the browser prompts and enter the configured preview password.
Use HTTPS for hosted previews because the browser sends an HTTP Basic credential
with requests. Use sample work without personal details.

1. At a phone-width viewport, choose **Teach Probability**. Check the first
   reply and send a follow-up. Confirm that formulas render and the composer
   stays usable.
2. Attach a JPEG, PNG or WebP sample up to 25 MB. The browser redraws it as a
   JPEG with a long side of at most 2000 pixels and removes the original photo's
   metadata, including location. Wait for the preview, then send it. The
   composer adds `CHECK ANSWER` when needed. If the prepared photo still exceeds
   2 MB, choose a smaller photo or crop it and try again.
3. In a fresh private window, confirm the page and a POST to `/api/chat` require
   the preview credential. In the authenticated window, confirm the chat request
   stays on the local origin. Check the browser network panel and the static
   client assets from `npm run build` for the Anthropic key and the
   `x-api-key` header. The HTTP Basic credential belongs to the preview gate.

Node 24 can run `npm test` here with no installed app dependencies. The route
tests mock Anthropic and Upstash. For a hosted build rooted at `student-web/`,
make the two prompt files under the repo's `docs/student-mode/` available to the
build. `next.config.mjs` includes them in file tracing for `/api/chat`.

The chat keeps the conversation in the current page. Each request sends up to
25 recent messages, including the latest attached photo while it remains in
that window.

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
   the store.
4. Have the [parent consent note](../docs/student-mode/consent-note-draft.md)
   approved before sending it to parents or guardians. After you receive a
   signed note, record its receipt date for that student's ID in the Upstash
   console, for example `SET student:consent:s1 2026-12-28`. Keep the signed
   note outside the app and Upstash. Share each ID and code privately after
   recording consent. Students enter the ID as the username and the code as the
   password in the browser prompt.

The tutor checks consent on each student message. If consent is withdrawn,
use `DEL student:consent:s1` with the student's ID to stop their tutor access.
In the Upstash console, use `SET student:off:s1 1` to switch off `s1` and
`DEL student:off:s1` to clear that switch. Use `SET student:off 1` to switch
off everyone and `DEL student:off` to clear the global switch. Switches are
checked on each student message.

## Reports and feedback

Students can report a tutor reply or send feedback from the tutor screen.
The two forms share an allowance of 20 submissions per signed-in ID per day,
resetting at midnight in India. The owner account can test both forms with the
store configured. The public `/about` page explains what is sent and kept.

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
