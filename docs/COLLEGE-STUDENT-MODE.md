# College Student Mode: what is there, what is not, and why

Owner's requirements of 2026-12-24, from how he and his friends really use
ChatGPT and Claude before exams: a teacher, important questions, notes, solved
papers, formula sheets, and PDFs to share. This page is the honest state after
v0.2.53. "Checked" means by tests or by eye with made-up pages. **No answer in a
PDF has been judged with the real Gemini yet**; that needs the owner's first try.

## What works today

| Capability | State | Where / what is missing |
| --- | --- | --- |
| Read PDF, Word, PowerPoint, photos, code, zip | Works, used by the owner | `core/integrations/studyReader.ts` |
| Handwriting, scanned formulas | Partly | Windows reads the text; the vision model looks once at each scanned page. Quality on handwriting not measured |
| Diagrams | Partly | Described in words when read; never drawn in a PDF |
| Several files together, whole subject, one unit | Works, tested | `material()` in `core/studyFiles.ts`, about 90 pages per PDF; what did not fit is named |
| Copy the questions, keep numbers and marks | Built, tested with a pretend model | `copyQuestions` in `core/studyPapers.ts`; a question not found on its page gets a red note |
| Solve and check | Built, tested with a pretend model | Every answer is worked out a second time; doubt is printed, not hidden |
| Real A4 PDF: formulas, tables, code, page numbers | Works, checked by eye | `core/studyPage.ts`, `core/integrations/pdfPrinter.ts` |
| Important questions, formulas, notes, revision, guide, mock exam | Built, tested with a pretend model | Practice questions are always called practice |
| One PDF per unit | Built, tested | At most 8 at once |
| Correct one answer, keep the rest and the old version | Built, tested | Merging two PDFs, or "make it shorter" for a whole PDF: not yet, ask for a new one |
| Kept, opened again, downloaded | Works | Under the paperclip; deleting is one click |
| Share | By hand | Download, then send it yourself. Bakshi never sends one |
| Whole conversation, scroll back, search, restart | Works, tested | `core/conversationMemory.ts`; until "Clear" |
| Orb left, lesson right, PDF beside it | Works, checked at four sizes (large, small laptop, tablet, phone) | `components/hud/HudShell.tsx`, `PdfView.tsx` |
| Subject workspaces, progress and weakness packs, several students | Missing | Next steps below |

## How a PDF is made

1. The pages are chosen on this PC (subject, unit, file name, or "just added").
2. Scanned pages are looked at once and kept, so the next PDF does not pay again.
3. The model copies the questions; the same question in two papers becomes one
   with two sources. The PC checks each one against the page it names.
4. It solves three at a time, with the closest pages of the student's own notes.
5. A new request works each answer out again: right, corrected (and checked once
   more), or unsure (a red note in the PDF).
6. Edge, which is part of Windows, prints it; no new package. The page can load
   nothing and run nothing, and all file and model text is escaped.
7. The PDF is read back: missing questions or formula code are reported.

The model answers in a simple text form (`=== 1a | 5 | file | page`), not JSON:
JSON eats the backslashes of formulas. The source is kept next to the PDF
(`study/made/<id>/paper.json`), so one answer can be redone without the rest.

## Cost

Steps 1, 6 and 7 are free. Each PDF stores the real number of requests and
tokens (`usage`), so cost will be measured, not guessed. By design: 9 questions
from 3 pages take about 7 requests, plus one per scanned page. That is a count
of steps, not a measured price. At most 70 requests per PDF. The prompts use the
normal small model; no larger model is used by itself.

## The layout, and why

The owner proposed: orb left, study space right. That is right, for one reason:
reading needs a fixed, calm column, and the orb shows listening and thinking
without words. The chat view already had this shape, so it was improved instead
of building a second one:

- It opens by itself when study mode starts. Whoever goes back to the big orb
  stays there.
- **Changed from the proposal:** when a PDF is open, it takes the left side and
  the orb moves up small. The lesson stays where it was, so the eyes do not jump.
- "Wide" gives the room to the lesson, or to the open PDF. A free divider was
  left out: two good sizes are easier than one to adjust.
- On a phone the orb is small on top, the talk below, and a PDF fills the screen.

## Rules

- Pages go to Gemini only when the student asks for something made from them; the
  paperclip card says so.
- Never "this will come". Real past questions carry file and page.
- No name, college or account in the PDF. The names of source files are printed:
  look at them before sharing.
- A student sends their own work as their own only where the college allows help.
- School Student Mode stays frozen; nobody under 18 without a guardian's yes.

## Next

1. The owner's own check with real pages (Checks panel), then fix what it shows.
2. Subject spaces: files, PDFs, progress and talk of one subject together.
3. Weakness pack from marked attempts (`save_study` already keeps them).
4. Diagrams; merge; shorter or longer for a whole PDF.
5. Knowledge kept per subject for many students, with sources (needs the website
   and its database, so after the decision about them).

Earlier GitHub repositories: the only ones recorded in this project are the
three "Brahma" ones (the video reviews in `docs`), some voice projects and airllm
(`docs/AIRLLM_ASSESSMENT.md`); none of these notes is about study PDFs. If
another one was meant, its link is needed.
