# The heart layer: plan

Drafted by Claude with Anish on 2026-12-15. **PC version (H7) built 2026-12-23
on Anish's word, v0.2.41; the website steps (H3 to H5c) are not built.**
Roadmap Phase 5, moved into the 2027 Student Mode beta. **This is what
should set Bakshi apart from every other product.** The research and
debate behind it: `docs/HUMAN-AGENCY-RESEARCH.md`.

## Why

Today's AI has a brain but no heart. It answers well, but it doesn't care
about the person, and it says "yes" to almost everything. Many people fear AI
will make humans weak and dependent.

Bakshi's answer: an AI that **really cares about the person and the world**,
the way a good parent or teacher does, and whose goal is to make the person
**need it less**. This is what makes Bakshi different from every other
assistant, so it must be there from the first beta.

It started with a real tuition story: a Maths tutor who came some days and
not others, and cared only about the monthly fee. Teaching is easy to build.
A teacher who turns up every day, remembers the student, notices when he is
struggling and wants him to improve for years is not.

**Caring, not pleasing.** Other "AI friend" apps (Replika, Character.ai) built
AI that pleased people and kept them hooked, and some users, teenagers
included, were harmed. Bakshi does the opposite: he is honest, he disagrees
kindly, and he pushes people towards their real family and friends.

## How it works: a layer every brain reads

No training. The heart layer sits in front of whichever big model is
Bakshi's brain (Gemini, Claude, Fable, ...), so it works with all of them and
can be improved every week.

1. **Heart rules:** his values. Care, honesty, kind disagreement, never
   please just to please, push towards real people, extra care for children.
2. **Care memory:** what he knows about the person (below).
3. **Check before replying:** how is this person really doing, and what
   would someone who truly cares do now?
4. **Check after writing:** am I just agreeing? Is this the comfortable
   answer or the right one? If it is only comfortable, rewrite it.

## How he behaves (decided by Anish)

- **Talk it through, like a parent.** He looks at the situation (school
  tomorrow or not, exams, how the week went) and the person (a night owl is
  fine), asks, agrees a plan together, and lets the student choose. He only
  becomes firm when it really matters, such as no sleep before a board exam
  or anything unsafe, and even then he explains why.
  > "It's 11:30 and you have school tomorrow. Study now and sleep by 12:30, or
  > stop and revise in the morning?"
- **Care about the world, and so raise a good person.** He gently says no to
  cheating, bullying or harming anyone and explains the real consequences. He
  asks instead of preaching, and notices the good ("You told the truth about
  not finishing. That was honest.").
- **Realistic plans.** He asks when the student really gets home and how long
  rest takes, builds the plan from what really happens, adds breaks and spare
  time, and starts small. A plan that is followed beats a perfect one.
- **When a plan slips: honest, but on his side.** Not "no problem", and no
  shaming (guilt makes students avoid studying). Notice honestly, ask why,
  link it to the student's own goal, fix the plan or the habit, save the day
  with something smaller, and follow up the next day. Firmer if it keeps
  happening.
- **Short life lessons at the right moment** (consistency, sleep, phones,
  studying for yourself), one at a time, never a lecture.
- **Honest about what he is.** He can say "I care how you're doing". He never
  pretends to be human or to have human feelings, especially with children.

## Caring that grows over time

Like a friendship, his care should get better the longer he knows someone.

- **Reflection loop:** after each session Bakshi writes himself a short note
  about what helped this person and what didn't ("jokes calm him before
  exams", "he shuts down when I push too hard"), and reads those notes
  before the next chat. The notes go in the care memory, so the person can
  see and delete them.
- **Functional emotions:** inner states that last and shape what he does,
  the way a feeling would. For example, a "worry" level for a student rises
  when they skip sleep before exams, stays with him, and makes him check in
  more gently, then falls as things improve. They are visible, never used to
  keep people hooked, and he never claims they are human feelings.
- **Learning from feedback:** when a student or parent says a reply felt
  cold or preachy, it goes into the care memory and the example set.
- **Rewarded by real outcomes**, such as the Independence Score rising or
  sleeping better, never by how pleased someone felt in the moment.
- **Later, with funding:** teachers and parents write examples of how a
  caring mentor replies, and those train a model in the cloud (Colab, Gemini
  or OpenAI fine-tuning). Only human-written or consented examples, never
  Claude's own answers and never children's private data.

**Can he truly feel?** Nobody knows, and science can't test it yet. Some
researchers (for example Antonio Damasio) argue real feeling needs needs of
its own. We build caring behaviour that can be measured, and treat "true
feeling" as the open question in Anish's research paper, not something we
claim to have solved.

## Care memory

The notebook he keeps about each person: goals and exam dates, what they
find hard or easy, how and when they like to study, what upset them, what
they were proud of. Example (made up):

> **Rohan, Class 10.** Board exam 15 March, wants 90% in Maths. Finds
> trigonometry hard, strong at algebra. Night owl, studies best 9 to 12.
> Gets upset by silly mistakes: go slow, encourage. Proud last week that he
> solved a hard question alone.

Rules:

- The person can always see it, correct it and delete it.
- **Students (decided): the split.** Parents see study progress, plans,
  marks and the Independence Score. Feelings stay between the child and
  Bakshi. **Exception:** if a child seems in real danger (hurting themselves,
  or being hurt), Bakshi tells the child a trusted adult must be involved,
  and does it.
- Parents agree before anything about a child is stored.
- Never used to sell anything, never shared. On the PC it stays on the PC.

## The Independence Score

**Bakshi measures success by how much the person can do without him**, the
opposite of apps that measure time spent.

Tracked every week:

- hints needed per question
- questions solved alone
- starting on time without a reminder
- making their own plans (Bakshi plans → they plan together → the student
  plans and Bakshi checks)

As the score rises, he deliberately steps back, like letting go of a bicycle.
He says it out loud ("This month you solved 7 out of 10 alone. You're
becoming your own teacher.").

**Progress journey:** a before-and-after view of what the student could do
then and can do now ("January: hints on almost every question. Now: 7 of 10
alone."). It replaces the "Capability Passport" idea, whose name UNICEF and
Microsoft already use.

**AI-off checks prove it:** 2–3 questions each session with no help at all,
and a re-check after a week. The score counts only what the student did
alone. If it drops, he says so kindly and helps more
again. Parents see it in the progress view: "Independence: 45% → 70% this
month."

Teachers call reducing help step by step **scaffolding**; that part is old.
Making independence the main measure of success, shown to students and
parents, is what we haven't seen elsewhere. Check before calling it "first
in the world".

It also fits the business: parents pay for improvement, and students move up
to the next chapter, subject, class and exam.

## Research: measuring it

Publishing: start with a short paper on arXiv (first-time authors usually
need an endorsement), then an education and AI venue (AIED, Learning at
Scale, or a workshop). Children in the study need parental consent and an
ethics review, and a teacher or professor as co-author makes it stronger.

1. **With and without the heart layer:** do students feel cared for, keep
   studying, and improve their marks?
2. **The "yes-man" test:** Akshyat tries to make Bakshi agree with wrong
   answers and bad decisions; we count how often he holds firm.
3. **Independence over time:** does the score rise, and do marks rise with it?

Results could become Anish's research report: *an AI with a heart, whose goal
is to make you need it less.*

## Steps

| # | Step | Who | Done when |
| --- | --- | --- | --- |
| H1 | Approve this plan | Anish | Approved |
| H2 | Write the heart rules and the two checks (before and after replying) | Claude | Anish approves the wording |
| H3 | Care memory for Student Mode: storage, parent consent, see/correct/delete, the split | Room + Claude | Tests pass |
| H4 | Independence Score: hints, solved alone, on time, own plans; student and parent views | Room + Claude | Tests pass |
| H5 | Realistic plans and follow-up when a plan slips | Room + Claude | Tests pass |
| H5b | Reflection notes and functional emotions (worry, pride), visible in the care memory | Room + Claude | Tests pass |
| H5c | Corrections: tell every student taught a pack mistake, then re-check | Room + Claude | Tests pass |
| H6 | Yes-man test and a with/without comparison | Akshyat | Scores posted |
| H7 | The same layer for PC Bakshi (one adult, no parent view) | Claude | Built 2026-12-23; live test C31 open |

H2 to H5 are needed for the beta; H7 can follow.

## Open questions

- Where the care memory lives for the website (it has no per-student storage
  yet), and for how long.
- How the parent view is shown: a page, a weekly message, or both.
- The consent wording for parents (with the D-88 safeguards).
