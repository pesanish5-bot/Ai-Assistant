# Student Mode research brief

Use this workflow when the owner requests research for a new subject. **Nothing
goes live or reaches students without explicit owner approval.**

Use only the requested board's hosts in [sources.json](sources.json). If the
board has no entry, report that research is blocked. Start with the listed
URLs and follow HTTPS links only when the destination hostname matches a
listed host or its `www.` form exactly. Check each redirect before following it.

1. **Confirm the syllabus first.** Record the requested board, class, subject,
   and academic session. Use the board's official syllabus for that session to
   confirm the subject name and code, including the variant if there is one.
   For CBSE, start at a listed CBSE Academic sample-paper URL and follow the
   site's Home and Curriculum links. If the syllabus, session, or code cannot
   be confirmed, report the gap to the owner and stop before drafting the pack.

2. **Gather and record official sources.** Gather the matching sample paper and
   marking scheme, relevant past papers and their schemes, and textbooks as
   needed. Check the class, subject code or variant, and year or session on each
   document before using it. Save each source file, including the syllabus,
   with its title, exact URL, publication date if shown, session or exam year
   where applicable, and the date you accessed it. Record an absent publication
   date as unknown.

3. **Draft the student pack.** Follow [PACK-FORMAT.md](../../tools/student-mode/PACK-FORMAT.md)
   for the UTF-8 Markdown layout and required headings. Use the confirmed
   syllabus and exam materials for scope, format, marks, and time limit. Build
   the chapter priorities, study plans, teaching notes, marking guidance, and
   key facts or formulas from the evidence. Put the sources used under
   `Official sources`, with their links and dates.

4. **Label every question and keep its answer private.** Put the label in the
   first table cell and include a pointer to the saved source where applicable.
   - `VERIFIED PYQ` requires a match to an official past paper. Include the
     exam year or session, paper or set where applicable, and question number.
   - `OFFICIAL SQP` requires a match to an official sample paper. Include the
     year or session and question number.
   - `PYQ-BASED` is for an original adaptation that names the past question it
     draws from.
   - `EXPECTED QUESTION` is for a prediction with a stated reason.
   - `practice` is for other original practice.

   Put answers to pack questions, their solutions, and any private rubrics
   only in a separate answers file accessible to the owner and never to
   students. Match entries to the pack's labels and question pointers.

5. **Run a separate verification pass.** Match official question labels,
   pointers, and marks against the saved papers. Check the reasons and source
   references for the other labels. Re-solve Maths and Science answers and
   check other answers against the relevant source or marking scheme. Review
   the student pack for answer leaks and run
   `node tools/student-mode/check-pack.mjs <draft-pack-path>` from the repo
   root. If a source is missing, a page will not load, or a claim cannot be
   verified, record the item, any attempted URL and access date, and why it
   could not be checked. Never guess or silently substitute another year.
   Omit unsupported claims and question attributions. Use `practice` only
   for an original question.

6. **Submit for owner review.** Send the draft, source records, list of
   unverified items, and validator result to the owner in the admin research
   queue. Keep the answers file private. Leave the pack in draft and withhold
   student access and notifications until the owner explicitly approves it.
