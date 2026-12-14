# Bakshi Student Mode preview

Run this app from `student-web/` on Node 24. In an owner setup with dependencies
installed, copy `.env.example` to `.env.local` and supply the Gemini API key and
a long, unique preview password. `GEMINI_MODEL` is optional. The default is
[`gemini-3.8-flash`](https://aistudio.google.com/docs/models/gemini-3.8-flash).
Keep all preview credentials in local or hosting environment settings.

Run `npm run dev` from `student-web/` and open the URL it prints. Use `owner` as
the username when the browser prompts and enter the configured preview password.
Use HTTPS for hosted previews because the browser sends an HTTP Basic credential
with requests. Use only made-up students and sample work for the owner preview.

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
   client assets from `npm run build` for the Gemini key and Gemini request
   header. The HTTP Basic credential belongs to the preview gate.

Node 24 can run `npm test` here with no installed app dependencies. The route
tests use a mocked Gemini endpoint. For a hosted build rooted at `student-web/`,
make the two prompt files under the repo's `docs/student-mode/` available to the
build. `next.config.mjs` includes them in file tracing for `/api/chat`.

The chat keeps the conversation in the current page. Each request sends up to
25 recent messages, including the latest attached photo while it remains in
that window.
