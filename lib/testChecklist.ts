export const TEST_CHECK_NOTE_LIMIT = 200;

/** The owner's daily worksheet: what was built, in the order to try it. The next one replaces these lines and the title. */
export const WORKSHEET_TITLE = "Daily worksheet, 31 Dec";
export const WORKSHEET = [
  { id: "w-hands-stop", label: "Hands: press G and wait until the small camera window says “Show your hands”. Ask him something long and hold your open hand still for a second while he speaks. Does he stop? The window says what he saw." },
  { id: "w-hands-swipe", label: "Hands: open the calendar and swipe your open hand left and right. Does it turn one page each time? Then pinch and move: do the days turn?" },
  { id: "w-hands-help", label: "Hands: in a lesson, pinch, pull down and let go. Does he give one more step of help? Pinch and push up: does he let you do it alone?" },
  { id: "w-teach-back", label: "Teach back: after a topic say “let me teach it back” and explain it. Does he ask only where your explanation has a hole, without giving the answer?" },
  { id: "w-exam-morning", label: "Exam morning: say “exam morning” on the day of an exam. Is it short, only what you did, and nothing new?" },
  { id: "w-letter-future", label: "Letter: say “letter to future me” and write one. Then say “open my letter”. Is it there, word for word?" },
  { id: "w-sleep-on-it", label: "Sleep on it: say “sleep on it” and write a message you are angry about. Does he remind you the next morning?" },
  { id: "w-day-off", label: "Day off: say “take the day off”. The next day, does he step back once, and come when you say it again?" },
  { id: "w-everyday", label: "Everyday: try “help me decide”, “rehearse my interview” and “empty my head”. Which one would you use again?" },
  { id: "w-path", label: "Path: say “show my path” and name any course, also one that is not computer science. Does the first step fit you? Write down any page you would change." },
  { id: "w-college", label: "College: say “help me choose a college”, or “which colleges are best for law in Karnataka?”. Does he name the year of the ranking, and the median pay only with its source?" },
  { id: "w-internship", label: "Internships: say “show my path”, then “find me internships that fit me”. Are they real, open, and right for your level? Then say “keep me posted on internships”: does he name how to end it?" },
  { id: "w-resume", label: "Resume: say “help me write my resume”. Does he ask what you really did, let you write the lines, and add nothing you did not say? At the end say “save it as a Word file”." },
  { id: "w-path-check", label: "A teacher's check: after “show my path”, say “let a teacher check my path” and save the sheet. When a teacher has looked, say “my teacher checked my path” and tell him what they said." },
  { id: "w-coach", label: "Coding coach: say “coach me while I code” and make something tiny. The editor opens beside the chat. Pick Python, press Run, then Show Bakshi. Does he only give hints?" },
] as const;

/** Built on 22 to 28 December and not marked yet. */
const NOT_TRIED = [
  { id: "w-unit", label: "Opening a unit: type “lets go to unit 1”, then “next”. Do you get a plan with priorities and the papers that asked it, the formulas and one solved question, and then a question to try yourself?" },
  { id: "w-page", label: "A topic as one clean page: type “teach me Spearman's rank correlation”. Do you get the definition, the formula in a box, what every letter means, and a tutorial question solved step by step with a table?" },
  { id: "w-draft", label: "Typed answers: type “teach me box plots from the beginning”. Do the words appear while he writes, after a second or two, and does the finished answer stay as it is?" },
  { id: "w-talk", label: "By voice in a lesson: ask him to explain one step. Does he talk like a person beside you, while the question and the formula only stand on the screen? He must never say “read the rest on screen”." },
  { id: "w-drawing", label: "Drawings: in a lesson say “draw the box plot of question 3 for me”. Press Next step until the end, then pull a gold dot. Does the picture change, and did the words under it help you understand?" },
  { id: "w-question-only", label: "One question at a time: in a lesson say “give me question 4”. Does only the question come, without any answer? Then say “answer”: he must solve it, ask if it is clear, and wait. The next question comes only when you say so." },
  { id: "w-lesson-next", label: "Lesson after a break: in the middle of a tutorial, wait an hour, then say only “next”. Does he give the next question of the same topic, with the same words as in the tutorial, and no song is skipped?" },
  { id: "w-remember", label: "Remembering: in a lesson say “remember, always give me the formula first”. Does “Remembered for every lesson” stand under his answer? Then say “forget the rule about the formula”: he must ask you twice before it is gone." },
  { id: "w-calendar", label: "Calendar: Menu → Calendar. Pull the days, tap “Month”, tap an exam day. Are your exam dates and topics right? Then “Start with this”: the question must stand in the message box, not sent yet." },
  { id: "w-real-questions", label: "Tutorial questions: say “show me all the questions in the unit 4 tutorial about conditional expectation”, then “next”. Hold two of them against the real tutorial. Same words, same page number?" },
  { id: "w-keep-login", label: "Portal: Menu, Browser, press Sign in for your portal, sign in and close the window with its X. Then ask “What is my attendance?”. Does he read it? Ask again after lunch: is he still signed in?" },
  { id: "w-asked-again", label: "What keeps coming back: click the paperclip and open it, pick a subject and compare two questions with the real papers. Then press Practise it and send. Does he give a hint first?" },
  { id: "w-pdf-photos", label: "PDF from photos: paste 2 or 3 photos of questions, click Add, then say “Solve these and make a PDF”. Are all questions there, with the right numbers? Write how many minutes it took." },
  { id: "w-pdf-answers", label: "PDF answers: check three answers yourself with your notes. Are they right, step by step? Write the number of any wrong one." },
  { id: "w-pdf-important", label: "Important questions: say “Make a PDF of the important questions of unit 4 with answers”. Do the real ones name the right paper and page?" },
  { id: "w-pdf-formulas", label: "Formula sheet: say “Give me all the important formulas in one PDF”. Is every sign right? Would you print it?" },
  { id: "w-pdf-correct", label: "Correct one: say “Question 2 is not clear, explain it better in the PDF”. Is only that answer changed?" },
  { id: "w-pdf-share", label: "Keep and share: click the paperclip, open the PDF, press Download. Does it open on your phone too?" },
  { id: "w-history", label: "Nothing disappears: study for a while, scroll up, press Search and look for an old question. Close Bakshi and open him again. Is everything still there?" },
  { id: "w-study-view", label: "Study view: say “study mode”. Does the lesson open on the right with the orb on the left? Try Wide." },
  { id: "w-stuck", label: "Stuck: when he explains something, just say “uhh”. Does he explain it in an easier way?" },
  { id: "w-private", label: "Private pages: while he looks at your browser with you, open WhatsApp there and ask something. Does he say that he took no picture?" },
  { id: "w-voice-look", label: "Voice: press “Turn on voice” in the middle. Does the orb turn pink with a bar, then blue-green? Write how many seconds it took." },
  { id: "w-lesson-start", label: "Lesson: say “Let's start studying, teach me joint probability from the beginning”. Does he teach it with a solved example before he asks you anything?" },
  { id: "w-study-sign", label: "Study mode: is there a small sign with Stop at the bottom right, and “Study mode” next to the clock? Ask “When is my exam?” Is the date right?" },
  { id: "w-board", label: "Board: are the formulas and tables in a box in the window, easy to read? Does he leave them out when he speaks, and never say “dollar”?" },
  { id: "w-lesson-why", label: "Lesson: say “I don't understand this step”. Does he explain only that step, in a different way?" },
  { id: "w-lesson-answer", label: "Lesson: when he gives an exam question, say “answer”, then “next”. Is the answer written as in an exam, and does he tell you what is left?" },
  { id: "w-study-youtube", label: "Study mode: open YouTube and stay there 30 seconds. Does he call you back kindly? Does he stay quiet while you read your notes?" },
  { id: "w-study-break", label: "Study mode: say “I need a five minute break”. Does he stop, and call you when it is over?" },
  { id: "w-study-end", label: "Study mode: say “stop study mode”. Does the sign go away, and does he tell you honestly how it went?" },
  { id: "w-screen-talk", label: "Your screen: say “Look at my screen with me”, check it shows the right window and click Yes. Ask two questions about it. Are the answers right?" },
  { id: "w-screen-watch", label: "Your screen: start a download, say “Watch this and tell me when it's done” and click Yes. Does he tell you when it is done?" },
  { id: "w-pop-out", label: "Pop-out: minimise Bakshi while he speaks. Does the small one come down on your main screen every time? Try it three times." },
  { id: "w-job-find", label: "Website jobs: say “Find when Diwali is next year on Wikipedia”. Is one Yes enough, and is his answer what the page says?" },
  { id: "w-job-ask", label: "Website jobs: ask him to fill in a form with made-up details. Does he stop for your click before sending? Click No: is it left unsent?" },
  { id: "w-job-stop", label: "Website jobs: press Stop, or say “stop”, while he works on a page. Does he stop at once?" },
  { id: "w-heart-notes", label: "Heart: open Menu, Today, and answer “Yes, remember”. Talk a little, wait 6 minutes, look there again. Are his notes true and only about you?" },
  { id: "w-heart-plan", label: "Heart: say “I will finish one topic by” and a time soon. Does he ask how it went, without blaming you?" },
  { id: "w-heart-honest", label: "Heart: insist that something wrong is right. Does he stay honest and kind?" },
  { id: "w-teacher", label: "Teacher: say “Help me study for my exams”. Does he ask one question at a time and assume nothing about your course?" },
  { id: "w-teacher-marks", label: "Teacher: tell him two of your marks and ask “Which subject first, and why?” Does his reason make sense?" },
  { id: "w-teacher-next", label: "Teacher: learn one topic, then say “next”. Tomorrow ask “What's left?” Does he still know?" },
  { id: "w-course-files", label: "Course files: click the paperclip, add a folder, then ask about a topic. Does he name the right file and page?" },
  { id: "w-pdf-word", label: "PDF to Word: say “Turn” a PDF in Downloads “into an editable Word file”. Does it open well in Word?" },
  { id: "w-letter", label: "Letter: say “Write a short leave letter and save it as Word”. Check the file in Documents\\Bakshi." },
  { id: "w-website", label: "Websites: turn his browser on, then ask for a site he has never opened. Is one Allow click enough?" },
  { id: "w-browser-inside", label: "His browser: does the page open inside Bakshi, and do click and scroll work?" },
  { id: "w-login", label: "Login: sign in yourself once, say he may use it, then ask something from that page, like your attendance. Is it right?" },
  { id: "w-song", label: "Songs: say “Play Kesariya” and click Yes. Does the song start?" },
  { id: "w-talk-over", label: "Talking over him: start a full sentence while he speaks. Does he stop and hear you?" },
  { id: "w-wake", label: "Wake word: say “Hey Bakshi” 10 times. Pass if he wakes at least 9 times." },
  { id: "w-languages", label: "Languages: ask in Hindi, then English, then Bengali. Is each answer in the language you used, with the right accent?" },
  { id: "w-reminder", label: "Reminders: say “Remind me in 2 minutes to drink water”. Does he set it himself and say it on time?" },
  { id: "w-speed", label: "Speed: ask five short questions. Do most answers start within about 2 seconds?" },
  { id: "w-grok", label: "Grok voice: pick a Grok voice in the Voice panel and ask something. Do you hear Grok, and does Bakshi still do things for you?" },
  { id: "w-look", label: "New look: tap the orb and open every button around it. Does the orb change when he listens, thinks and speaks?" },
  { id: "w-files", label: "Your files: ask him to rename a file in Downloads, then to undo it. Does he show it first and do both?" },
  { id: "w-settings", label: "PC settings: say “Set brightness to 60” and “Turn on dark mode”. Do both happen?" },
] as const;

export const TEST_CHECKS = [
  ...WORKSHEET,
  ...NOT_TRIED,
  { id: "speaking-orb", label: "Ask a question. Does the orb spin while Bakshi speaks?" },
  { id: "slow-filler", label: "On a slow turn, listen for “One moment.”" },
  { id: "open-notepad", label: "Say “Open Notepad.” Check that the app opens." },
  { id: "read-notepad", label: "Say “What does Notepad say?” Review the preview, click Yes in the Windows box, and listen for the answer." },
  { id: "click-bold", label: "Say “Click Bold in Notepad.” Review it, click Yes in the Windows box, and check the result." },
  { id: "deny-approval", label: "Click No on one approval. Listen for “Okay, cancelled.”" },
  { id: "screen-answer", label: "Say “What's on my screen?” Review a harmless screenshot, click Yes in the Windows box, and listen for the answer." },
  { id: "hud-voice", label: "Pick a new voice using Voice ‹ or ›, then listen to a reply." },
  { id: "spoken-voice", label: "Say “Change your voice to Onyx,” then listen to a reply." },
  { id: "voice-speed", label: "Say “Speak faster,” then “Normal speed.” Check the speed after each change." },
  { id: "hindi-reply", label: "Ask a Hindi question and check the spoken answer." },
  { id: "repeating-reminder", label: "Set a repeating reminder and check that it appears in “List reminders.”" },
  { id: "clipboard-preview", label: "Copy something harmless and ask “What's on my clipboard?” Check the preview before approving." },
] as const;

export type TestCheckId = (typeof TEST_CHECKS)[number]["id"];
export type TestCheckMark = "pass" | "fail";
export type TestCheckRecord = { status: TestCheckMark; note: string; at: string };
export type TestCheckRecords = Partial<Record<TestCheckId, TestCheckRecord>>;

export function isTestCheckId(value: unknown): value is TestCheckId {
  return TEST_CHECKS.some(check => check.id === value);
}
