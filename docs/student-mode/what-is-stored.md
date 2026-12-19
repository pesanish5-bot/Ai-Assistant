# What Student Mode stores

Bakshi's Student Mode app keeps messages, photos and tutor replies in the open
page's memory. The server processes ordinary chats in memory for each request.
For ordinary chat requests, the app does not save messages, photos or tutor
replies to files, browser storage, Upstash or app logs. Chat replies tell
browsers and intermediaries not to cache them. The app saves content from
reports and feedback as described below.

## Records in Upstash

- **Daily message count** (`student:count:<date>:<id>`). Upstash counts chat
  attempts for each student ID and India calendar date to enforce the daily
  message limit. Each update asks Upstash to expire that count 48 hours later.
  If the expiry fails, chat stops for that request and the count may already
  have been updated.
- **Consent marker** (`student:consent:<id>`). The owner records the date the
  signed parent or guardian consent note was received. The app checks this
  marker before allowing student chat, reports or feedback. It stays until the
  owner deletes it. The signed note is kept outside the app and Upstash.
- **Access switches** (`student:off` and `student:off:<id>`). Each key holds a
  marker to pause the pilot for everyone or for one student ID. Each marker
  stays until the owner deletes it.
- **Reports and feedback** (`report:<uuid>`). Each record holds the submission
  type, selected choice, signed-in ID and submission time. A report includes
  the selected tutor reply. Feedback includes any optional comment. This text
  may contain quoted schoolwork or personal details. The team uses it to
  review problems and improve the tutor. Records expire after 30 days.
- **Daily report and feedback count** (`student:report-count:<date>:<id>`).
  Upstash counts submissions for each signed-in ID and India calendar date to
  enforce the shared limit of 20 per day. Each update sets a 48-hour expiry.
- **Sign-in protection** (`student:preview-failures:<visitor>`). Upstash counts
  failed sign-in attempts by a SHA-256 hash of the visitor's network address.
  Requests without the address header use a shared counter. This protects the
  sign-in against repeated guesses. The count expires 15 minutes after the
  first failure, and further attempts do not extend that window.

## Other records

- **Operational logs.** Successful tutor calls log the model and token counts
  (numbers that measure model usage). Errors log a reason code and, when
  available, the route and provider's HTTP status. These logs help the team
  track usage and diagnose errors. The app sets no retention period for them.
  Retention depends on the hosting or log collection settings.

## AI providers

The server strips hidden photo metadata (including GPS EXIF and XMP) and rejects broken containers or dimensions over 4096 pixels per side before sending a photo.
Anthropic receives the messages and attached photo in the recent chat history
to generate a reply. Anthropic says it normally deletes API inputs and outputs
within 30 days, with exceptions for legal obligations, policy enforcement,
different agreements and services with longer retention.
Anthropic may keep messages and replies flagged for usage policy violations
for up to 2 years.
[Anthropic's commercial data retention policy](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data)

If the owner sets `STUDENT_PROVIDER=openrouter`, messages also pass through
OpenRouter. The owner must approve and publish this storage note before real
students use the app.
