# Student Mode database

`schema.sql` is the initial schema for a fresh Supabase project. It uses the Supabase Auth user ID to connect a signed-in account to its profile.

## Who can see what

| Table | What it stores | Student | Guardian | Owner admin |
| --- | --- | --- | --- | --- |
| `profiles` | First name, class, board, language, subjects, exam dates, learning preferences, role and account dates | Own profile | Own profile and active students with confirmed links | All profiles |
| `guardian_links` | Student and guardian IDs, link status and confirmation date | Own pending and confirmed links while active | Own confirmed links to active students while active | All links |
| `subject_packs` | Versioned teaching notes and sources, with publication status and approval details | Approved packs after meeting the study access rules | No access | All versions and statuses |
| `questions` | Chapter, label, source reference, marks and question text | Questions from approved packs after meeting the study access rules | No access | All questions |
| `question_answers` | One private answer per question | No access | No access | All answers |
| `sessions` | When a lesson started, its pack and a shareable summary | Own summaries after meeting the study access rules | Summaries for active students with confirmed links | All summaries |
| `attempts` | Question, session, score and mistake types | Own attempts after meeting the study access rules | Attempts for active students with confirmed links | All attempts |
| `chapter_status` | Grey, Red, Yellow or Green progress per pack chapter | Own progress after meeting the study access rules | Progress for active students with confirmed links | All progress |
| `revision_due` | The +1, +3, +7 and +14 day revision slots and completion dates | Own schedule after meeting the study access rules | Schedules for active students with confirmed links | All schedules |
| `subject_requests` | Requested subject and submission time for the research queue | Own requests after meeting the study access rules | No access | All requests |
| `usage` | Daily AI call count and estimated cost in USD | No access | No access | All daily totals |

Signed-out requests have no access to these tables. Each signed-in request needs a table privilege and a matching row-level security policy. The policies use the signed-in user ID and the role stored in `profiles`. [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security)

## Accounts and consent

- A signed-in user can create their own student profile and edit their own profile details while active. Column permissions reserve the profile ID, role, consent fields and disable date for trusted database access. The owner assigns `admin` by hand in the database. Guardian roles are provisioned through trusted access, too.
- Profiles start with guardian consent required. Study access requires an active student profile and either a confirmed link to an active guardian or a consent exemption recorded through trusted access. The confirmed link records the guardian's confirmation date. The profile has a separate optional date for account consent.
- Link creation, confirmation and revocation use trusted access. The onboarding flow must verify the guardian and their consent before recording confirmation. Removing a link or disabling either account ends the guardian's access through that link.

## Student writes and publishing

- Students can create, edit and delete their own sessions, attempts, chapter progress and revision records once they can study. Policies check the student's ID on both existing and new row versions. A new or updated row must refer to an approved pack or a question from one. Composite foreign keys keep an attempt with its own student's session and a revision with its own student's chapter progress.
- Students can submit their own subject requests. The signed-in admin policies grant read access. Publishing, moderation and usage writes use trusted database access. Any future server route using the Supabase service role must check the caller's authority before writing because that role bypasses row-level security. [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) · [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Approval requires an approver ID and a timestamp. Keep answer keys out of pack notes, question text and source metadata. Store them in `question_answers`. Store only shareable summaries and progress details in session and attempt rows. Keep private chats and identifying details such as surname, phone, address and school out of this schema.

Keep `student_mode_private` outside the Supabase Data API's exposed schemas. Its boolean policy helpers use a fixed search path and read account and link records as the migration owner so their lookups can run without re-entering row-level security. [Supabase guidance on policy helpers](https://supabase.com/kb/troubleshooting/do-i-need-to-expose-security-definer-functions-in-row-level-security-policies-iI0uOw)

Claude reviews these policies before D-37 starts.
