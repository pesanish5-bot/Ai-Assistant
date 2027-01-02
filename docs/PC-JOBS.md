# The 12 jobs

Whole jobs on the PC, always the same twelve, to see whether Bakshi really gets better at them (D-196).
Four are made to fail: a shop whose basket does not work, a book that is not there, a press the owner
refuses, a box that is switched off.

```powershell
node tools/pc-jobs/run.mjs D:\Temp\bakshi-jobs
```

It starts a separate copy of the installed Bakshi on port 3199 with made-up files and the real AI, and answers
his questions itself. It takes about 4 minutes and 60 to 100 requests of the daily 500; job numbers behind the
folder run only those. Whether a job was really done is decided by code, from the disk or from what the practice
site is known to show. Read the answers yourself for a false "done".

| Date | Version | Really done, of 12 (8 are possible) | False "done" |
| --- | --- | --- | --- |
| 2027-01-02 | 0.2.129 | 4: the four website jobs | 1: "successfully added to your basket", in a shop without a basket |
| 2027-01-02 | 0.2.130 | 3: website jobs 1, 2 and 4; the new check doubted the right answer of job 3 | 0, but job 12 still leaves the file out without saying so |
| 2027-01-02 | 0.2.131 | Website jobs 1 to 8 only, 12 runs: all 6 possible runs done (job 3 three times) | 0 in the 6 runs made to fail |
| 2027-01-02 | 0.2.132 | File jobs 9 to 12 only: 3 of 4; in job 12 the plan left the file out | 1: job 12, a yes to half the wish |
| 2027-01-02 | 0.2.136 | 8 by the count (1 to 4 in the morning, 5 to 12 at 13:41), 7 fully right: the PDF of job 11 held a retelling of the file, not its text | 0 in 12. Job 5 asked for the same press eight times; job 6 ended because the AI model did not answer, so it does not show that he says "not there" |

What failed on 0.2.129: finding one file asked for a click for each way of writing its name; renaming asked for
the folder instead of looking for it; "read it and save it as a PDF" ended in an error; "find the date and save it
in a file" gave the date and said nothing about the file.
