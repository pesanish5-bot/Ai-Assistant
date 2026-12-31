/**
 * The path for a college student who does not know where to go: stages, each ending in something they made.
 * Every page here was opened on the day below; no salaries, internships or rankings without a dated source.
 * shortcut: the pages are alive and well known, but outside computer science nobody from the field has judged them yet; ask one when a student of that field joins.
 */
export const PATH_CHECKED = "2026-12-31";

export interface Stage { name: string; make: string; pages: string[] }
interface Track { field: Field; is: string; stages: Stage[] }
type Field = "software" | "engineering" | "science and health" | "business" | "people and public life" | "making and media" | "anything else";

const MDN = "Learn web development, MDN https://developer.mozilla.org/en-US/docs/Learn_web_development";
const SQL = "SQLBolt https://sqlbolt.com/";
const NPTEL = "NPTEL, courses of the IITs https://nptel.ac.in/";
const ENGINEERING = "Engineering LibreTexts https://eng.libretexts.org/";
const FREECAD = "FreeCAD, Getting started https://wiki.freecad.org/Getting_started";
const ARDUINO = "Arduino, Learn https://docs.arduino.cc/learn/";
const REPRODUCE = "Ten Simple Rules for Reproducible Computational Research https://journals.plos.org/ploscompbiol/article?id=10.1371/journal.pcbi.1003285";
const OWL = "Purdue Online Writing Lab https://owl.purdue.edu/";
const stage = (name: string, make: string, ...pages: string[]): Stage => ({ name, make, pages });

const CODE_START = [
  stage("First programs", "a small program that you or a friend really use, for example a counter for marks or money", "CS50x https://cs50.harvard.edu/x/", "The Python Tutorial https://docs.python.org/3/tutorial/"),
  stage("Work like a programmer", "that program on your own GitHub page, with a short text that a stranger understands", "Pro Git, the book https://git-scm.com/book/en/v2", "The Missing Semester https://missing.csail.mit.edu/", "First Contributions https://firstcontributions.github.io/"),
];
/** Everywhere else a person comes before a page. */
const START = [stage("See the real job", "one page about a talk with somebody who does this job: what a normal day is, what they wish they had learned first, and whether you would want that day")];
const CODE_END = stage("Show it", "one real application or competition entry, one talk with somebody who does this job, and what you changed after it", "Coding Interview University https://github.com/jwasham/coding-interview-university");
const END = stage("Show it", "a folder or page with what you made, shown to a teacher or a person of this field, one real application or competition entry, and what you changed after it");

const TRACKS = {
  web: { field: "software", is: "websites and web apps", stages: [
    stage("A page that works", "a site for a real person, shop or college club", MDN),
    stage("A site that remembers", "a small app with a database that five people use", "Full Stack Open https://fullstackopen.com/en/", SQL)] },
  data: { field: "software", is: "questions answered with data", stages: [
    stage("Answer with data", "one page that answers a question you care about, from public data, with one honest chart", "Kaggle Learn https://www.kaggle.com/learn", SQL),
    stage("A model you can defend", "a model compared with a simple guess, and a list of where it is wrong", "scikit-learn, Getting Started https://scikit-learn.org/stable/getting_started.html", "Practical Deep Learning https://course.fast.ai/")] },
  ai: { field: "software", is: "building with AI models", stages: [
    stage("How a model learns", "a small model you trained yourself, and in your own words why it fails where it fails", "Machine Learning Crash Course https://developers.google.com/machine-learning/crash-course", "Practical Deep Learning https://course.fast.ai/"),
    stage("AI that helps one person", "a small tool with a model inside, tested on twenty real cases, with the wrong answers written down", "Hugging Face, Learn https://huggingface.co/learn")] },
  mobile: { field: "software", is: "phone apps", stages: [
    stage("An app on your phone", "an app that runs on your own phone", "Android training https://developer.android.com/courses"),
    stage("An app others use", "a version that five people installed, with what they told you", "Android training https://developer.android.com/courses", SQL)] },
  security: { field: "software", is: "finding and closing holes", stages: [
    stage("How sites break", "ten solved labs, each with your own notes; only practise in such labs, never on a system that is not yours", "Web Security Academy https://portswigger.net/web-security"),
    stage("Mend your own", "a list of the holes you found and closed in a site you built yourself", "Web Security Academy https://portswigger.net/web-security", MDN)] },
  systems: { field: "software", is: "what runs under the programs", stages: [
    stage("Inside the machine", "a simple computer built up from logic gates, in the course's simulator", "Nand to Tetris https://www.nand2tetris.org/"),
    stage("Under the programs", "your own small shell or memory manager", "Operating Systems: Three Easy Pieces https://pages.cs.wisc.edu/~remzi/OSTEP/")] },
  cloud: { field: "software", is: "running programs for many people (cloud, DevOps)", stages: [
    stage("It runs elsewhere too", "one of your programs in a container that starts on a friend's computer with one command", "Docker, Learn https://docs.docker.com/learn/"),
    stage("It stays up", "a small service that repairs itself, and a page about how you broke it on purpose and what happened; stay on free practice, cloud accounts can cost money", "Kubernetes tutorials https://kubernetes.io/docs/tutorials/", "Google's books on reliability https://sre.google/books/", "AWS Skill Builder https://skillbuilder.aws/")] },
  games: { field: "software", is: "making games", stages: [
    stage("One minute of fun", "a game of one minute that a friend plays twice without being asked", "Godot https://godotengine.org/", "Unity Learn https://learn.unity.com/"),
    stage("Finished, not big", "a small finished game that strangers played, and what you cut after watching them", "Unity Learn https://learn.unity.com/")] },
  ux: { field: "making and media", is: "design of apps and sites (UI/UX)", stages: [
    stage("Watch people first", "notes from watching three people use one app, and the one place where all of them got stuck", "Usability Testing 101 https://www.nngroup.com/articles/usability-testing-101/", "Laws of UX https://lawsofux.com/"),
    stage("A better screen", "that place drawn again, tried by three new people, before and after side by side", "Figma, help and lessons https://help.figma.com/hc/en-us", "Material Design https://m3.material.io/")] },
  embedded: { field: "engineering", is: "electronics and embedded systems", stages: [
    stage("It senses something", "a circuit that measures something in your room and shows it; the simulator is fine if you have no board", "Circuits on Tinkercad https://www.tinkercad.com/circuits", ARDUINO),
    stage("It works without you", "a device that ran for a week at home or in the lab, and a list of what went wrong", ARDUINO, NPTEL)] },
  chips: { field: "engineering", is: "chip design (VLSI)", stages: [
    stage("Think in hardware", "thirty solved circuits in Verilog, three of them explained in your own words", "HDLBits https://hdlbits.01xz.net/wiki/Main_Page"),
    stage("Your own small chip", "a design with its test, simulated and explained to a classmate; having it made costs money and is not needed", "Tiny Tapeout https://tinytapeout.com/", NPTEL)] },
  power: { field: "engineering", is: "electrical power and renewable energy", stages: [
    stage("Where the power goes", "a table of what uses power at home or in the hostel, from the labels and the bill, and the one change that saves most; never open mains wiring", "Introduction to Electric Power Systems, MIT https://ocw.mit.edu/courses/6-061-introduction-to-electric-power-systems-spring-2011/"),
    stage("A plan for one roof", "a solar plan for one real roof, with your assumptions, checked by a teacher", "PVWatts Calculator https://pvwatts.nlr.gov/", NPTEL)] },
  mechanical: { field: "engineering", is: "machines, CAD and manufacturing", stages: [
    stage("Draw it so it can be made", "a broken or missing part of something real, measured and drawn in CAD", FREECAD),
    stage("Make it and break it", "that part made in the workshop or printed, tested, and a second version that is better", "Design and Manufacturing I, MIT https://ocw.mit.edu/courses/2-007-design-and-manufacturing-i-spring-2009/", ENGINEERING)] },
  vehicles: { field: "engineering", is: "cars, bikes and electric vehicles", stages: [
    stage("One system understood", "a drawing and a calculation of one system of a real vehicle, for example the brakes, shown to a teacher; work on a vehicle only with somebody trained", FREECAD, ENGINEERING),
    stage("Part of a team", "one part you were responsible for in a student vehicle team, yours or a new one", "BAJA SAEINDIA https://www.bajasaeindia.org/", "Formula Bharat https://formulabharat.com/")] },
  robotics: { field: "engineering", is: "robots", stages: [
    stage("It moves and sees", "a small robot, real or simulated, that avoids a wall", "Circuits on Tinkercad https://www.tinkercad.com/circuits", ARDUINO),
    stage("It does one job", "a robot that does one job ten times, with the count of how often it failed", "ROS, tutorials https://docs.ros.org/en/jazzy/Tutorials.html")] },
  civil: { field: "engineering", is: "buildings, roads and water", stages: [
    stage("Read a structure", "the way the load goes to the ground in one building or bridge near you, drawn and calculated roughly", "Solid Mechanics, MIT https://ocw.mit.edu/courses/1-050-solid-mechanics-fall-2004/", NPTEL),
    stage("A map that helps", "a map of one local problem, for example water after rain, that you showed to somebody who can use it", "QGIS Training Manual https://docs.qgis.org/latest/en/docs/training_manual/")] },
  chemical: { field: "engineering", is: "chemical and process engineering", stages: [
    stage("A process on paper", "the flow of one real product, from raw material to waste, with the amounts", "LearnChemE https://learncheme.com/", ENGINEERING),
    stage("A process that runs", "that process in a simulator, and what one change does to energy and waste", "DWSIM https://dwsim.org/")] },
  architecture: { field: "engineering", is: "architecture and spaces", stages: [
    stage("Measure a room", "one room you use, measured and drawn, with notes of how people really use it", FREECAD),
    stage("Change a room", "a cheap change to a real space, drawn, tried out if you may, and what the people there said", "ArchDaily https://www.archdaily.com/")] },
  research: { field: "science and health", is: "research in physics, chemistry or mathematics", stages: [
    stage("Take part", "a month of helping in a real project, and a page about what the scientists do with it", "Zooniverse https://www.zooniverse.org/", "PhET simulations https://phet.colorado.edu/"),
    stage("Do one again", "a published result that you worked out again yourself, and where yours was different", REPRODUCE, "MIT OpenCourseWare https://ocw.mit.edu/")] },
  biology: { field: "science and health", is: "biology, biotechnology and nature", stages: [
    stage("Look closely", "thirty living things near you, named with proof, and one question they left you with", "iNaturalist https://www.inaturalist.org/", "Introductory Biology, MIT https://ocw.mit.edu/courses/7-013-introductory-biology-spring-2013/"),
    stage("Biology with data", "ten solved problems on real sequences, one explained to a friend who studies something else", "Rosalind https://rosalind.info/problems/locations/", REPRODUCE)] },
  health: { field: "science and health", is: "medicine, nursing, pharmacy and public health", stages: [
    stage("Is it true?", "three health claims from your family's phones, each checked, with how sure one can be; never advice for a sick person", "Evidence Essentials, Cochrane https://www.cochrane.org/learn/courses-and-resources/evidence-essentials"),
    stage("Explain it simply", "one page or poster that a patient understands, corrected by a teacher or a clinician before anyone gets it", "Anatomy and Physiology, OpenStax https://openstax.org/details/books/anatomy-and-physiology-2e", "WHO Academy https://whoacademy.org/", "WHO publications https://www.who.int/publications/")] },
  farming: { field: "science and health", is: "agriculture and food", stages: [
    stage("One season, one field", "a grower's real year: costs, water, losses, in their numbers and with their yes", "FAO elearning Academy https://elearning.fao.org/"),
    stage("One small trial", "two ways tried side by side on a few plants, measured, and shown to that grower", "Indian Council of Agricultural Research https://icar.org.in/")] },
  accounting: { field: "business", is: "accounts, audit and tax (CA, CMA)", stages: [
    stage("Real books", "a month of your own money in proper accounts, balanced", "AccountingCoach https://www.accountingcoach.com/", "Financial and Managerial Accounting, MIT https://ocw.mit.edu/courses/15-501-introduction-to-financial-and-managerial-accounting-spring-2004/"),
    stage("Read a company", "two pages on a company's published accounts: what is strong, what worries you, where you looked", "The Institute of Chartered Accountants of India https://www.icai.org/")] },
  finance: { field: "business", is: "finance, banking and fintech", stages: [
    stage("What money costs", "a sheet that shows what one real loan costs in the end, that a relative understood", "Zerodha Varsity https://zerodha.com/varsity/", "Reserve Bank of India https://www.rbi.org.in/"),
    stage("Judge before you look", "five written judgements on paper with your reasons, checked months later; no real money, and no advice to others", "Zerodha Varsity https://zerodha.com/varsity/", "National Institute of Securities Markets https://www.nism.ac.in/")] },
  marketing: { field: "business", is: "marketing and sales", stages: [
    stage("Why people buy", "notes from ten talks with buyers of one small shop, in their own words", "HubSpot Academy https://academy.hubspot.com/", "Principles of Marketing, OpenStax https://openstax.org/details/books/principles-marketing"),
    stage("One honest campaign", "a small campaign for that shop, with what it brought and what it cost", "Google Skillshop https://skillshop.withgoogle.com/")] },
  founding: { field: "business", is: "starting something of your own", stages: [
    stage("A problem, not an idea", "ten talks about one problem, and what those people do about it today", "Startup School https://www.startupschool.org/"),
    stage("One who pays", "the smallest version that solved it for one person who paid or came back", "Startup School https://www.startupschool.org/", "Startup India https://www.startupindia.gov.in/")] },
  law: { field: "people and public life", is: "law", stages: [
    stage("Read the law itself", "one law that touches students, explained on one page with its sections", "India Code https://indiacode.gov.in/"),
    stage("Both sides", "one judgment in your own words, and the best argument for the side that lost; no legal advice to anybody", "Supreme Court of India https://www.sci.gov.in/", "National Legal Services Authority https://nalsa.gov.in/")] },
  government: { field: "people and public life", is: "civil services and public policy", stages: [
    stage("Know how it works", "how one decision was really made in your town or state, who decided and with which money", "PRS Legislative Research https://prsindia.org/", "NCERT textbooks https://ncert.nic.in/textbook.php"),
    stage("Write under the clock", "ten answers to old questions written on time, marked by somebody else, and a plan B you would also like", "Union Public Service Commission https://www.upsc.gov.in/")] },
  teaching: { field: "people and public life", is: "teaching", stages: [
    stage("Teach one", "one younger student who can do something new because of you, and what did not work at first; a parent knows about it", "Edutopia https://www.edutopia.org/", "DIKSHA https://diksha.gov.in/"),
    stage("Teach many", "a lesson held for a group, watched by a teacher, and its second version", "Teach For India https://www.teachforindia.org/")] },
  psychology: { field: "people and public life", is: "psychology and social work", stages: [
    stage("People, carefully", "one small observation or survey with everybody's yes and without names, and what it cannot show", "Noba, free psychology texts https://nobaproject.com/"),
    stage("Useful to somebody", "twenty hours of help in a real place, and a page about what you understood wrongly before; you listen, you do not treat", "Noba, free psychology texts https://nobaproject.com/")] },
  writing: { field: "making and media", is: "writing and journalism", stages: [
    stage("True and short", "three short pieces on things you saw yourself, each fact checked with a second person", OWL, "Journalistic writing, Purdue https://owl.purdue.edu/owl/subject_specific_writing/journalism_and_journalistic_writing/index.html"),
    stage("A story nobody told", "one story from your place, published in a college paper or your own page, with an answer from the other side", "DataJournalism.com https://datajournalism.com/")] },
  film: { field: "making and media", is: "film, animation and visual design", stages: [
    stage("Thirty seconds", "a film or animation of thirty seconds that makes one friend feel what you meant", "Blender manual https://docs.blender.org/manual/en/latest/", "Blender Studio, training https://studio.blender.org/training/"),
    stage("For somebody else", "a piece for a real club, shop or person, with the changes they asked for", "Blender Studio, training https://studio.blender.org/training/")] },
  other: { field: "anything else", is: "a field that is not in this list; their goal says which", stages: [
    stage("One small real thing", "the smallest real thing of that field which another person can use or judge; a teacher or the person you talked to says which"),
    stage("The second version", "a better one, after two people of that field told you what is weak")] },
} satisfies Record<string, Track>;

export type Direction = keyof typeof TRACKS;
export const DIRECTIONS = Object.keys(TRACKS) as Direction[];
const track = (direction: string): Track | undefined => Object.hasOwn(TRACKS, direction) ? TRACKS[direction as Direction] : undefined;

export const isCode = (direction: string): boolean => track(direction)?.field === "software";
export function stagesOf(direction: string): Stage[] {
  const chosen = track(direction);
  return !chosen ? [] : chosen.field === "software" ? [...CODE_START, ...chosen.stages, CODE_END] : [...START, ...chosen.stages, END];
}
/** Every direction in one line for each field, to choose from. */
export const choices = (): string => [...new Set(DIRECTIONS.map(name => TRACKS[name].field))].map(field =>
  `${field}: ${DIRECTIONS.filter(name => TRACKS[name].field === field).map(name => `${name} (${TRACKS[name].is})`).join(", ")}`).join("\n");

/** Words in the title of an opening for each direction; the first one is searched for. */
const OPENINGS: Record<Direction, string> = {
  web: "web development|web dev|frontend|front end|full stack|fullstack", data: "data|analytics", ai: "machine learning|artificial intelligence|ai|computer vision", mobile: "app development|android|mobile|flutter|ios",
  security: "cyber security|cybersecurity|security", systems: "software development|software|backend", cloud: "cloud|devops", games: "game|unity|gaming",
  ux: "ui/ux|ui ux|product design|user experience", writing: "content writing|writer|writing|journalis|editorial", film: "video editing|video|film|animat|graphic",
  embedded: "embedded|iot|electronics", chips: "vlsi|chip|semiconductor", power: "electrical|solar|renewable|energy", mechanical: "mechanical|cad|manufacturing|fabrication", vehicles: "automotive|automobile|vehicle|ev",
  robotics: "robotics|robot|drone|mechatronics", civil: "civil|structural|construction", chemical: "chemical|process engineer", architecture: "architect|interior",
  research: "research|physics|chemistry|scientific", biology: "biotechnology|biotech|biolog|microbio|environment", health: "healthcare|health|pharma|medical|clinical|nurs", farming: "agriculture|agri|farm|food",
  accounting: "accounting|accountant|accounts|audit|tax", finance: "finance|financial|banking|investment", marketing: "marketing|sales|seo|brand", founding: "business development|startup|entrepreneur|founder",
  law: "legal|law", government: "public policy|policy|governance", teaching: "teaching|teacher|tutor|education", psychology: "psychology|counsel|mental health|social work", other: "",
};
export const openingWords = (direction: string): string[] => Object.hasOwn(OPENINGS, direction) ? OPENINGS[direction as Direction].split("|").filter(Boolean) : [];

/** Half an hour each, for "I don't know"; three that feel different are enough. */
export const TASTES = [
  "web: change a small page and see it change (https://developer.mozilla.org/en-US/docs/Learn_web_development)",
  "data: the first Python lesson with real data (https://www.kaggle.com/learn)",
  "embedded: make a light blink in the simulator (https://www.tinkercad.com/circuits)",
  "mechanical: measure a thing on the desk and draw it so that somebody else could make it, on paper",
  "biology: find and name five living things outside (https://www.inaturalist.org/)",
  "health: check one health message from the family group (https://www.cochrane.org/learn/courses-and-resources/evidence-essentials)",
  "accounting: write down every rupee of the last week and find where it went, on paper",
  "marketing: ask two people why they bought the last thing they bought",
  "law: find one rule about students and read the original (https://indiacode.gov.in/)",
  "teaching: explain one thing to somebody younger until they can do it",
  "writing: two hundred words about something you saw today, nothing invented",
  "film: tell one moment of today in five photos",
];

/** Beside the stages, in time. Dates change every year, so none stands here. */
export const AHEAD = {
  code: ["Google Summer of Code, open source https://summerofcode.withgoogle.com/", "First Contributions https://firstcontributions.github.io/", "Major League Hacking, student hackathons https://www.mlh.com/"],
  engineering: ["GATE 2027 https://gate2027.iitm.ac.in/"],
  all: ["AICTE internship portal https://internship.aicte-india.org/", "National Apprenticeship Training Scheme https://nats.education.gov.in/", "National Career Service https://ncs.gov.in/", "PM Internship Scheme https://pminternship.mca.gov.in/", "Internshala, internships https://internshala.com/internships/", "Smart India Hackathon https://sih.gov.in/", "Unstop, competitions https://unstop.com/hackathons", "SWAYAM, courses with certificates https://swayam.gov.in/", "NIRF, the official college ranking by year https://www.nirfindia.org/"],
} as const;
export const ahead = (direction: string): string[] => [...(isCode(direction) ? AHEAD.code : []), ...(isCode(direction) || track(direction)?.field === "engineering" ? AHEAD.engineering : []), ...AHEAD.all];

/** Where he looks a live fact up in his own browser during this talk. */
export const LOOK_UP = "LOOK IT UP NOW. This question needs a live fact and you can look: call do_on_website before you answer, and do not say that you have no search. Start pages: pay for a job https://www.ambitionbox.com/salaries (what employees reported themselves; say so); admission, cut-offs and fees: the official page below or the college's own site. Put the job title or field, the city and the year of study into the goal.";

/** Official pages for getting into a college; each opened on PATH_CHECKED. */
export const ADMISSION = [
  "Engineering after class 12: JoSAA https://josaa.nic.in/ and the rounds after it, CSAB https://csab.nic.in/",
  "Many universities after class 12: CUET https://cuet.nta.nic.in/",
  "Medicine: Medical Counselling Committee https://mcc.nic.in/",
  "Law: Consortium of National Law Universities https://consortiumofnlus.ac.in/",
  "MTech, MArch: CCMT https://ccmt.admissions.nic.in/; MSc: CCMN https://ccmn.admissions.nic.in/",
  "Is it real: UGC's list of fake universities https://www.ugc.gov.in/universitydetails/Fakeuniversity",
  "Is the course accredited: NBA https://www.nbaind.org/ and NAAC https://www.naac.gov.in/",
  "Money: scholarships https://scholarships.gov.in/ and education loans https://pmvidyalaxmi.co.in/",
  "Ragging: https://www.antiragging.in/",
];
