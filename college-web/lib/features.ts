/** What Bakshi can do on the website: one list, shown under Features and told to the model, so he knows himself. `open`: the part of the menu it is in. */
export const FEATURES = [
  { name: "Talking", what: "Speak with me in English, Hindi or Bengali, and I answer aloud.", open: "voice" },
  { name: "Web pages", what: "Give me the address of a public page, and I read it with you.", open: "browser" },
  { name: "Your files", what: "Add notes, slides and old papers. I answer from them and say the page.", open: "files" },
  { name: "Photo of a question", what: "The camera button beside the message box. I solve what is on the picture." },
  { name: "Exam PDFs", what: "Formula sheets, important questions, notes and mock exams from your files.", open: "files" },
  { name: "Exam plan", what: "Your exams, topics and free days become a plan, day by day.", open: "plan" },
  { name: "3D calendar", what: "The same plan as days you can pull.", open: "days" },
  { name: "What keeps coming back", what: "Questions that were asked again and again in old papers.", open: "again" },
] as const;

/** A website cannot reach into someone's computer, so these stay with Bakshi for Windows. */
export const PC_ONLY = ["Opening apps and arranging windows", "Seeing your screen", "Clicking and typing in other apps", "Finding and changing files on the computer", "Working in your signed-in browser", "Playing music, brightness and other PC settings", "Reminders", "“Hey Bakshi” and clapping to wake me"] as const;
