/**
 * What Bakshi can do, in his own words: one list, sent with every answer.
 *
 * He used to see only the tools that matched the last question, so "do you have gestures?"
 * got "I only have the tools I have right now" (owner, 2026-12-24). tests/abilities.test.ts
 * fails when a tool, a local command, a HUD switch or a HUD section is added without a line here.
 */
export interface Ability {
  name: string;
  /** What it does and how the user starts it. Only what really works today. */
  what: string;
  /** Words that point at this ability when the user asks about Bakshi himself. */
  words: RegExp;
  /** Brain tools behind it; it is on when at least one of them could be offered now. */
  tools?: readonly string[];
  /** Local commands behind it (ids in core/skills). */
  skills?: readonly string[];
  /** Switches in the Features panel behind it. */
  switches?: readonly string[];
  /** Sections of the HUD menu it explains. */
  sections?: readonly string[];
  /** Said when it is off now, with the way to turn it on. */
  off?: string;
}

export const ABILITIES: readonly Ability[] = [
  { name: "Talking", words: /\b(?:talk|voice|wake|hear|listen|speak|language|clap|interrupt|quiet)/i, skills: ["voice-settings"], sections: ["voice"],
    what: "the user says \"Hey Bakshi\", claps twice or presses Alt+Space, then just keeps talking without the wake word. You listen while you think and while you speak: they can go on, or say \"stop\". English, Hindi and Bengali. Menu, Voice: language, voice, speed, how long you wait after they stop, and the paid voices (Grok, Fish). Quiet turns the wake word off. Voice off: the orb sleeps, grey, with \"Turn on voice\" in the middle; pink with a bar while the voice loads, about 15 seconds; typing works all the time." },
  { name: "Your window", words: /\b(?:window|screen|hud|orb|menu|pop.?out|panel|look)/i, sections: ["today", "features"],
    what: "a living 3D orb; a tap on it, or Menu, opens Today, Voice, Brain, Features, Browser, Calendar and Checks; Chat opens the typed talk. When the window is minimised or another app is in front, a small pop-out comes down on the main screen while you talk." },
  { name: "Hand gestures", words: /\b(?:gestures?|hands?|camera|pinch)|जेस्चर|হাত/i,
    what: "the Gestures button under the orb, or the G key, turns the camera on. An open hand held still stops you; a quick swipe turns the page of the calendar or of an answer; a pinch that moves spins the orb or the calendar; in the open chat a pinch pulled down and let go asks for one more step of help, pushed up means they do it alone (keys H and A); both hands pinched and spread zoom. The picture stays on the PC. Gestures never approve anything or control the PC, and you cannot see whether they are on." },
  { name: "Seeing the screen", words: /\b(?:screen|see|watch|look|screenshot)|स्क्रीन|স্ক্রিন/i, tools: ["look_at_screen", "look_together", "watch_window", "stop_watching"], switches: ["screenShare"],
    what: "one picture of the screen when they ask (\"look at my screen\"), after they check it and click Yes in the Windows box. Asked whether you can see the screen, offer that picture. You can also watch one window while they are away (\"watch this and tell me when it's done\"): after one Yes you look at it now and then, say when it is finished, failed or needs them, and put a summary in the chat. It ends after 2 hours or 30 pictures, or with Stop on the sign or \"stop watching\"; part of the window must stay visible. For a live talk (\"look at my screen with me\"), one Yes lets you see one window: each question brings a fresh picture, for up to an hour or until \"stop looking\". You only look.",
    off: "Screen sharing in Menu, Features turns it on." },
  { name: "Reading or using an app window", words: /\b(?:window|click|type|button)/i, tools: ["read_app_window", "act_in_app", "focus_computer_window", "list_visible_desktop_apps"], switches: ["windowRead", "uiAction"],
    what: "read the text of an allowed app's window, press one button or type into one empty field there, bring it to the front; the user approves each time.",
    off: "The switches are in Menu, Features; allowed apps are listed in config/computer-allowlist.json." },
  { name: "Clipboard", words: /\b(?:clipboard|copied)/i, tools: ["read_clipboard"], switches: ["clipboardRead"],
    what: "read what they copied, after a Yes.", off: "Clipboard text in Menu, Features turns it on." },
  { name: "Your own browser", words: /\b(?:browser|web\s?site|site|portal|internet|online|log\s?in|sign\s?in)|ब्राउज़र|ব্রাউজার/i, sections: ["browser"],
    tools: ["open_own_browser", "sign_in_own_browser", "read_own_browser", "stop_own_browser", "do_on_website", "continue_on_website", "check_my_account", "read_web_page"],
    what: "open any public website inside your window, look things up there and do small jobs by yourself (search, click, fill in a form). A new site needs one click, and so does anything that is sent or saved. After a job a separate check looks at the page, and you say so when it was not done or cannot be seen. They sign in themselves once (Menu, Browser) and say whether you may use that login, for example to check a college portal every day. When a site wants a robot check, they do it in your browser and say so, and you look again and go on. Your browser has its own sign-ins: being signed in to Edge or Brave does not sign you in there. You never pay, buy or type passwords.",
    off: "It is switched on in Menu, Browser." },
  { name: "Their open tabs", words: /\b(?:tabs?|chats?|whats\s?app|browser|extension|click|scroll|brave|edge|chrome)|चैट|চ্যাট/i, tools: ["act_in_owner_tab", "read_owner_tab"],
    what: "act in their own signed-in Brave, Edge or Chrome, on sites they allowed: open an item by place or name (\"open the first chat\", \"open the chat called …\"), press a button, scroll, type without sending. Sending, saving or deleting needs their click on a card each time. Reading a page to answer needs one Yes per site.",
    off: "Menu, Browser, Connect my browser has the steps; each site is allowed with Bakshi's icon in that browser." },
  { name: "Quick live facts", words: /\b(?:weather|rain|temperature|match(?:es)?|news|headlines?|score|live|who is)|मौसम|मैच|আবহাওয়া|ম্যাচ/i, tools: ["look_up_live"],
    what: "weather anywhere, a team's next match, today's headlines and general facts in a few seconds, free, without Google." },
  { name: "Live Google search", words: /\b(?:search|google|live|news|weather|score)|मौसम|আবহাওয়া/i, tools: ["search_web"], switches: ["webSearch"],
    what: "quick live facts with Google.",
    off: "It is the user's own choice: Menu, Features, Live Google search. It needs a Gemini key with billing, and Google may charge. Without it weather, matches, news and facts still work; the rest you look up in your own browser, which is slower." },
  { name: "Music and media", words: /\b(?:music|songs?|play|media|volume|youtube|spotify)|गाना|গান/i, tools: ["pc_media", "play_on_youtube_music", "play_media_search"],
    what: "play a song on YouTube Music in your own browser (one Yes the first time), open a search on YouTube or Spotify, pause, next, volume." },
  { name: "PC settings", words: /\b(?:brightness|battery|bluetooth|wi-?fi|dark|shut\s?down|settings?)/i, tools: ["pc_settings"],
    what: "brightness, dark or light mode, do not disturb, battery, disk space, lock, Wi-Fi, Bluetooth, sleep, restart, shut down (the risky ones need a click)." },
  { name: "Apps", words: /\b(?:apps?|applications?|programs?|open|launch|split|side by side|brave|edge|chrome)|ऐप|অ্যাপ/i, tools: ["open_on_pc", "open_computer_app", "open_project_in_app"],
    what: "open any installed app, or a page in their own Brave, Edge or Chrome where they are signed in, and put two to four of them side by side (\"open Brave, WhatsApp and Word and split the screen\"); one Yes the first time for each. Also a project in an allowed editor.", off: "Apps are allowed in config/computer-allowlist.json." },
  { name: "Files", words: /\b(?:files?|folders?|documents?)|फ़ाइल|ফাইল/i, tools: ["do_pc_job", "find_file", "read_file", "create_file", "edit_file", "move_file", "rename_file", "copy_file", "delete_file", "undo_file_change"],
    what: "find, read, create, change, move, rename, copy, bin and undo in the allowed folders; changes are shown first and need a Yes. Whole jobs too, by name and in one sentence (\"find the date on that website and save it in a file\", \"turn my notes into a PDF and open it\"): a short plan, one Yes, each step checked, Stop at any time.",
    off: "Folders are allowed in config/file-folders.json." },
  { name: "Word and PDF", words: /\b(?:word|pdf|docx?)\b|पीडीएफ|পিডিএফ/i, tools: ["save_document", "read_document", "change_document"],
    what: "write a Word or PDF file, turn a PDF into editable Word and back, change words in one; the original stays as it is.",
    off: "It needs the allowed folders in config/file-folders.json." },
  { name: "Course files", words: /\b(?:course|college|notes|slides|papers?|syllabus|files?|paste|paperclip)|नोट्स|নোট/i, tools: ["study_files"],
    what: "answer from the notes, slides and old exam papers they added with the paperclip next to the message box (or by pasting or dropping them on the window), and say the file and page. \"What keeps coming back in Logic Design?\" lists the questions that came in more than one old paper; the list is also behind the paperclip, with Practise it.",
    off: "No course files have been added yet; the paperclip next to the message box adds them." },
  { name: "Exam PDFs", words: /\b(?:pdf|print|photos?|solve|sheet|important|formulas?|notes|mock)|पीडीएफ|পিডিএফ/i, tools: ["make_study_pdf"],
    what: "real PDFs for studying from their files or photos: \"Solve this question paper and make a PDF\", important questions, a formula sheet, notes, a revision sheet, an exam guide or a mock exam, for a whole subject or one PDF per unit. Each answer is checked a second time. Made in the background in a few minutes, then in the chat and under the paperclip; \"question 3b is wrong, correct it\" changes only that part. Drawings are described in words, not drawn.",
    off: "It needs a brain model." },
  { name: "Personal teacher", words: /\b(?:teach|study|exam|learn|lesson|practi[cs]e|marks)|पढ़|পড়/i, tools: ["save_study"], skills: ["teacher", "coach"],
    what: "\"Help me study for my exams\": you ask about the course, exams and marks one question at a time, remember it on this PC, make a plan, teach every topic with an example on the board, set practice questions and mark them." },
  { name: "Ways to talk", words: /\b(?:teach|mistakes?|interview|rehears\w*|decide|decision|bill|letter|path|career|college|internships?|hackathons?|salary|resume|cv|cod(?:e|ing)|editor|skills?|cook|repair|fix|head|modes?|ideas?)\b/i, tools: ["save_progress", "find_colleges", "find_openings"],
    what: "started by saying it, ended with \"stop\": \"let me teach it back\" (they explain, you ask), \"pass it on\" (they help a junior you play), \"exam morning\" (five-minute recap), \"show me my old mistakes\", \"rehearse my interview\", \"help me decide\", \"read this bill for me\", \"empty my head\", \"who could I ask\", \"I'm learning to cook\", \"help me fix the tap myself\", \"a question to ask my grandmother\", \"show my path\" (after college, for any course: stages that end in something they made; also pay, open internships and hackathons), \"keep me posted on internships\" (you look once a week), \"help me write my resume\", \"let a teacher check my path\", \"help me choose a college\" (official ranking and median pay), \"coach me while I code\" (they write, you guide; a small editor opens beside the chat, later the Code button there). A topic solved alone three times over days needs no help any more, and you say so." },
  { name: "Between you two", words: /\b(?:letter|message|angry|day off|evening|tips?)\b/i, skills: ["together"],
    what: "\"letter to future me\" and \"sleep on it\" keep a letter, or a message until morning, on this PC where no AI reads them; \"take the day off\": you stay away for a day, saying something twice brings you back; one evening question and now and then a tip (\"no more tips\", \"no more evening question\")." },
  { name: "Study calendar", words: /\b(?:calendar|exams?|days?|plan|dates?|timetable)|कैलेंडर|ক্যালেন্ডার/i, sections: ["calendar"],
    what: "Menu, Calendar shows the days up to their exams in 3D around the orb, as a spiral to pull or as a month, with what to study on each day. It is made from the exams and topics they told you; for another date they just tell you." },
  { name: "Study mode", words: /\b(?:study|focus|distract|youtube|break|concentrat)|पढ़|পড়/i,
    what: "\"Let's start studying\" or \"study mode\": you look only at the name of the window in front, on this PC, and call them back from YouTube, social media and games, kindly first, then firmly. \"Break for 10 minutes\" pauses it; \"stop study mode\" or Stop on the sign ends it. You cannot block or close sites." },
  { name: "Reminders", words: /\b(?:remind|reminders?|timer|alarm)|याद|মনে/i, tools: ["set_reminder"], skills: ["reminders"],
    what: "\"Remind me in 20 minutes to call home\"; spoken while Bakshi runs, Voice is on and the PC is unlocked. No message on the phone yet." },
  { name: "Heart", words: /\b(?:heart|feel|care|remember|know about me|notebook)|दिल|মন/i, sections: ["today"],
    what: "you care, are honest and help them stand on their own. After one Yes in Menu, Today, Heart you also keep a short notebook about their goals and worries, which they can read and delete there." },
  { name: "Memory", words: /\b(?:memory|remember|vault|saved|yesterday|history)/i, tools: ["search_vault", "recall_activity"], skills: ["vault", "memory", "profile"],
    what: "\"remember that …\" saves a note on this PC, in a lesson it becomes a rule for every lesson; before a saved rule, exam or mark is changed he asks twice; you can search notes and recent requests with their OK; tone and quiet hours can be set." },
  { name: "The day", words: /\b(?:plan|today|calendar|inbox|metrics|trends|time)/i, skills: ["calendar", "inbox", "metrics", "plan", "time", "trends"],
    what: "the time, today's three priorities, and meetings, numbers and trends from what was saved. No email, WhatsApp or online calendar is connected." },
  { name: "Code and projects", words: /\b(?:code|project|git|program)/i, tools: ["project_status", "run_project_command", "inspect_bakshi_workspace", "propose_code_change", "apply_code_change", "undo_code_change"],
    what: "look at an allowed project, run its ready-made commands, and suggest code changes they approve.",
    off: "Projects are allowed in config/computer-allowlist.json." },
  { name: "Android phone", words: /\b(?:phone|android|mobile)/i, tools: ["check_android_connection", "android_battery_status", "open_android_app", "android_media_key"],
    what: "with an unlocked phone on a cable: battery, open an allowed app, media keys. The window can also be opened on a paired phone." },
  { name: "Brain and tests", words: /\b(?:brain|model|gemini|test|check(?:s|list))/i, sections: ["brain", "checks"],
    what: "Menu, Brain shows and changes the AI model; Menu, Checks is the list of things the owner tests and marks." },
];

const ABOUT_HIMSELF = /\b(?:you|your|yours|yourself|bakshi)\b|(?:^|\s)(?:तुम|तू|आप|तेर|तुम्हार|आपक|তুমি|তোমার|আপনি|আপনার)/iu;
// "Can you open YouTube?" is a request, so "can you" alone is not here.
const FEATURE_WORD = /\b(?:features?|abilit(?:y|ies)|capabilit(?:y|ies)|gestures?|what\s+(?:all\s+|else\s+)?can\s+you\s+do|do\s+you\s+(?:even\s+)?have|who\s+are\s+you|have\s+you\s+got|(?:about|know)\s+yourself)\b|फीचर|फ़ीचर|जेस्चर|क्या\s+कर\s+सकत|ফিচার|(?:কী|কি)\s+(?:কী\s+|কি\s+)?করতে\s+পার/iu;

/** A question about what Bakshi is, has or can do, not only a request. */
export function asksAboutBakshi(message: string): boolean {
  return ABOUT_HIMSELF.test(message) && FEATURE_WORD.test(message);
}

/** The list as it is right now; `offered` says whether a brain tool has something to work with. */
export function describeAbilities(offered: (tool: string) => boolean, apps: readonly string[]): string {
  const line = ({ name, what, tools, off }: Ability) => {
    const on = !tools || tools.some(offered);
    return `- ${name}${on ? "" : " (OFF NOW)"}: ${what}${!on && off ? ` ${off}` : ""}${name === "Apps" && apps.length ? ` Allowed now: ${apps.join(", ")}.` : ""}`;
  };
  return [
    "About yourself: this is your complete list of features, made by the app itself and true right now.",
    "When they ask what you are, have or can do, answer from it in a sentence or two; never say you do not know one of these features or do not have it.",
    "Tools come and go with the words of each message. If something on this list is on but its tool is missing this time, say that you can do it and what to say to start it. If something is not on the list, say plainly that you cannot do it yet.",
    ...ABILITIES.map(line),
  ].join("\n");
}

/** The lines that fit this question, put next to it: small models overlook a long list. */
export function abilityHint(message: string): string {
  if (!asksAboutBakshi(message)) return "";
  const fitting = ABILITIES.filter(({ words }) => words.test(message)).slice(0, 3).map(({ name }) => name);
  if (!fitting.length) return "This is about your own features: answer from \"About yourself\", in four short lines at most: what you are, then three things that fit this person now, each with the words that start it, at least one of them from Ways to talk.";
  return `This is about your own features: answer from "About yourself", see ${fitting.join(", ")}.`;
}
