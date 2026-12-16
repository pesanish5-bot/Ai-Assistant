# What Student Mode stores

Bakshi's Student Mode app keeps messages, photos and tutor replies in the open
page's memory. The server processes them in memory for each request. The app
does not save this content to files, browser storage, Upstash or app logs.
Chat replies tell browsers and intermediaries not to cache them. There are no
app-saved copies of chats or photos to delete after the pilot.

- **Daily message count.** Upstash stores a count for each student ID and India
  calendar date. Each update asks Upstash to expire that count 48 hours later.
  If the expiry fails, chat stops for that request and the count may already
  have been updated. The owner can also set access switches in Upstash. They
  stay there until the owner removes them.
- **Operational logs.** Successful tutor calls log the model and token counts
  (numbers that measure model usage). Errors log the route, a reason code and,
  when available, the provider's HTTP status. The app sets no retention period
  for these logs. Retention depends on the hosting or log collection settings.
- **Sign-in protection.** The server counts failed attempts in memory by network
  address when available. A count stops applying after 15 minutes. Expired entries
  are cleared during later sign-in checks, and a restart clears the counts.

Anthropic receives the messages and attached photo in the recent chat history
to generate a reply. Anthropic says it normally deletes API inputs and outputs
within 30 days, with exceptions for legal obligations, policy enforcement,
different agreements and services with longer retention.
[Anthropic's commercial data retention policy](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data)
