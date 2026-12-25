import { withoutPoliteLead } from "./skills/router.ts";

/**
 * Words for the owner's own browser tab, understood on this PC: which item they mean, which name on
 * the page fits, and the answers. Names from a page stay here; nothing in this file calls a model.
 */
export type TabLanguage = "en" | "hi" | "bn";
export type TabRequest =
  | { action: "open"; what: string; position: number; names: string[]; site: string }
  | { action: "press"; names: string[]; site: string }
  | { action: "type"; names: string[]; text: string; site: string }
  | { action: "scroll"; up: boolean; site: string };

/** Lower case, letters and digits only, one space between words. */
export const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/['’`]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
const set = (words: string) => new Set(plain(words).split(" "));

const ORDINALS = new Map<string, number>([
  "first 1st top topmost pehla pehli pehle pahla pahli pahle पहला पहली पहले prothom prothomta প্রথম প্রথমটা",
  "second 2nd doosra doosri dusra dusri dusre दूसरा दूसरी दूसरे ditiyo dwitiyo দ্বিতীয় দ্বিতীয়টা",
  "third 3rd teesra teesri tisra tisri तीसरा तीसरी तीसरे tritiyo তৃতীয় তৃতীয়টা",
  "fourth 4th chautha chauthi चौथा चौथी चौथे choturtho চতুর্থ চতুর্থটা",
  "fifth 5th paanchva paanchvi पांचवा पांचवी पांचवीं पाँचवा पाँचवी पाँचवीं ponchom পঞ্চম পঞ্চমটা",
  "sixth 6th छठा छठी ষষ্ঠ", "seventh 7th सातवां सातवीं সপ্তম", "eighth 8th आठवां आठवीं অষ্টম", "ninth 9th नौवां नौवीं নবম", "tenth 10th दसवां दसवीं দশম",
].flatMap((words, index) => [...set(words)].map((word): [string, number] => [word, index + 1])));

/** "first", "दूसरी", "3rd", "৩": the place in a list, else 0. */
function ordinal(word: string): number {
  const digits = word.replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x966)).replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x9e6));
  const number = /^(\d{1,2})(?:st|nd|rd|th|টা|নম্বর)?$/.exec(digits);
  return ORDINALS.get(word) ?? (number ? Number(number[1]) : 0);
}

const VERB = String.raw`(?:open|click(?:\s+on)?|tap(?:\s+on)?|press(?:\s+on)?|select|choose|show(?:\s+me)?|go\s+to|switch\s+to)`;
const THE = String.raw`(?:(?:up|the|my)\s+)*`;
/** "in WhatsApp", "on my Brave" at the end says where, not what. */
const WHERE = /\s+(?:(?:in|on|from|at)\s+)(?:(?:my|the|own)\s+)*(whats\s?app(?:\s+web)?|telegram(?:\s+web)?|instagram|messenger|gmail|youtube|brave|edge|chrome|browser)(?:\s+(?:tab|browser|web))?(?=$|\s+(?:in|on)\s)/i;
const ITEM = String.raw`(?:chat|conversation|video|result|e-?mail|mail|post|link|item|article|song|message|notification)`;
/** Not a chat on a page: Bakshi's own chat window, or nothing in particular. */
const NOT_A_NAME = /^(?:(?:the|a|new|this|that|last|next|previous|group|your|bakshis?|ai)\s*)*(?:window|panel|box|history|app|apps|section|screen|page|list|tab|here|now|again|please|settings?|with|gpt)?$/i;
const MORE_TO_DO = /\b(?:and|then)\b.*\b(?:open|read|tell|type|write|send|say|scroll|click|press|summari[sz]e|what|check|reply|answer|show|search|close|call)\b/i;

const CHAT = /^(?:chats?|conversation|चैट|चैट्स|चेट|চ্যাট|চ্যাটটা|চ্যাটটি|চ্যাটটাকে|চ্যাটে|চ্যাটগুলো)$/u;
const OPEN = set("open opened khol kholo kholiye khole kholna khulo khule खोल खोलो खोलिए खोलिये खोलना खोले ओपन খোল খোলো খুলে খোলেন খুলুন খুলো ওপেন");
/** Words around the name that say nothing about which chat it is. */
const AROUND = set("please bakshi hey zara jara ज़रा जरा प्लीज़ प्लीज একটু the a my me now ab abhi अब अभी এখন koro karo kar do de dijiye dao din দাও দিন দে করো করুন কর करो कर दो दे दीजिए दीजिये देना को ko ta টা টি টাকে "
  + "whatsapp web brave edge chrome browser व्हाट्सएप व्हाट्सऐप वॉट्सऐप ब्रेव क्रोम ब्राउज़र হোয়াটসঅ্যাপ হোয়াটসঅ্যাপে হোয়াটসঅ্যাপের ব্রেভ ক্রোম ব্রাউজার पर पे में par pe mein e te তে "
  + "number नंबर नम्बर নম্বর নাম্বার wali wala waali waala वाली वाला वाले ওয়ালা naam नाम নামের নাম er এর ki ka ke की का के se से saath sath साथ সাথে সঙ্গে jo जो");
const INDIC = /[\p{Script=Devanagari}\p{Script=Bengali}]/u;
const ROMAN = /\b(?:khol\w*|khul\w*|karo|koro|kar\s+do|kore\s+dao)\b/i;

/** Bengali puts "of" at the end of the name: রাহুলের is রাহুল. */
function spellings(name: string): string[] {
  const bare = name.replace(/(?:য়ের|ের|এর|র)$/u, "").trim();
  return [...new Set([name, ...(/\p{Script=Bengali}/u.test(name) && bare ? [bare] : [])])];
}

/** A clear request for an item of a list, without any model. Everything less clear returns null. */
export function heardOpen(message: string): (TabRequest & { action: "open" }) | null {
  let text = withoutPoliteLead(message).replace(/[.!?।,]+/g, " ").replace(/["“”]/g, "").replace(/\s+/g, " ").trim().replace(/\s+(?:please|now|for me)$/i, "");
  let site = "";
  for (let found = WHERE.exec(text); found; found = WHERE.exec(text)) { site = `${site} ${found[1]}`.trim(); text = (text.slice(0, found.index) + text.slice(found.index + found[0].length)).trim(); }
  if (!text || text.length > 120) return null;
  const open = (what: string, position: number, names: string[]) => ({ action: "open" as const, what: plain(what), position, names, site });
  if (!INDIC.test(text) && !ROMAN.test(text)) {
    if (MORE_TO_DO.test(text)) return null;
    const placed = new RegExp(`^${VERB}\\s+${THE}(?:very\\s+)?(\\S+)\\s+(?:one\\s+)?(${ITEM})$`, "i").exec(text);
    if (placed && ordinal(plain(placed[1]))) return open(placed[2], ordinal(plain(placed[1])), []);
    const numbered = new RegExp(`^${VERB}\\s+${THE}(${ITEM})\\s+(?:number|no)\\s+(\\S+)$`, "i").exec(text);
    if (numbered && ordinal(plain(numbered[2]))) return open(numbered[1], ordinal(plain(numbered[2])), []);
    const called = new RegExp(`^${VERB}\\s+${THE}(?:chat|conversation)\\s+(?:(?:called|named|with|of|from|for|by\\s+the\\s+name(?:\\s+of)?)\\s+)?(.+)$`, "i").exec(text)
      ?? new RegExp(`^${VERB}\\s+${THE}(.+?)(?:['’]s)?\\s+(?:chat|conversation)$`, "i").exec(text);
    const name = called?.[1].trim() ?? "";
    return !name || NOT_A_NAME.test(name) || name.split(" ").length > 8 ? null : open("chat", 0, [name]);
  }
  const words = plain(text).split(" ");
  if (!words.some(word => CHAT.test(word)) || !words.some(word => OPEN.has(word)) || words.length > 14) return null;
  if (words.some(word => /^(?:और|फिर|aur|phir|আর|এবং|তারপর)$/u.test(word))) return null;
  if (!site && words.some(word => /^(?:whatsapp|व्हाट्सएप|व्हाट्सऐप|वॉट्सऐप|হোয়াটসঅ্যাপ)/u.test(word))) site = "whatsapp";
  const rest = words.filter(word => !CHAT.test(word) && !OPEN.has(word) && !AROUND.has(word));
  if (rest.length === 1 && ordinal(rest[0])) return open("chat", ordinal(rest[0]), []);
  return rest.length && !NOT_A_NAME.test(rest.join(" ")) ? open("chat", 0, spellings(rest.join(" "))) : null;
}

/** Only a name, or "open" and a name: worth a look right after something was done on a page. */
export function heardName(message: string): string | null {
  const text = withoutPoliteLead(message).replace(/[.!।,]+$/g, "").replace(new RegExp(`^${VERB}\\s+`, "i"), "").trim();
  return text && !/[?]/.test(text) && text.length <= 60 && text.split(/\s+/).length <= 5 ? text : null;
}

const YES = set("yes yeah yep sure ok okay right correct haan han ha ji हाँ हां जी सही ठीक হ্যাঁ হা হুম ঠিক");
const NO = set("no nope none neither cancel nothing leave nahi nahin नहीं नही रहने না থাক বাদ");
const CHOICE_FILLER = set("the one open number it that is chat please वाला वाली खोलो खोल दो को नंबर টা খোলো খুলে দাও নম্বর wala wali kholo ek hai है");

/** The answer to "which one?": a place among the choices, "no", or null when it is something else. */
export function heardChoice(message: string, names: readonly string[]): number | "no" | null {
  const words = plain(withoutPoliteLead(message)).split(" ").filter(Boolean);
  if (!words.length || words.length > 8) return null;
  if (NO.has(words[0]) && words.length <= 4) return "no";
  if (names.length === 1 && words.every(word => YES.has(word) || CHOICE_FILLER.has(word)) && words.some(word => YES.has(word))) return 0;
  const rest = words.filter(word => !CHOICE_FILLER.has(word));
  if (rest.length === 1 && ordinal(rest[0])) return ordinal(rest[0]) <= names.length ? ordinal(rest[0]) - 1 : null;
  const { hits, exact } = findNamed([rest.join(" "), words.join(" ")], names);
  return exact && hits.length === 1 ? hits[0] : null;
}

/**
 * The consonants of a name, so that राहुल, রাহুল and Rahul meet. Too rough to act on:
 * it only finds the name to ask about.
 */
export function sound(text: string): string {
  const LETTERS: Record<string, string> = { क: "k", ख: "k", ग: "g", घ: "g", ङ: "n", च: "c", छ: "c", ज: "j", झ: "j", ञ: "n", ट: "t", ठ: "t", ड: "d", ढ: "d", ण: "n", त: "t", थ: "t", द: "d", ध: "d", न: "n", प: "p", फ: "p", ब: "b", भ: "b", म: "m", र: "r", ल: "l", व: "b", श: "s", ष: "s", स: "s", ह: "h", "ं": "n", "ँ": "n" };
  let out = "";
  // Bengali letters stand exactly 0x80 after the Devanagari ones.
  for (const letter of plain(text).replace(/[ঀ-৿]/g, char => String.fromCharCode(char.charCodeAt(0) - 0x80))) out += /[ऀ-ॿ]/.test(letter) ? LETTERS[letter] ?? "" : letter;
  return out.replace(/ph/g, "p").replace(/([bcdgjkst])h/g, "$1").replace(/[aeiouy\s]/g, "").replace(/f/g, "p").replace(/[vw]/g, "b").replace(/z/g, "j").replace(/q/g, "k").replace(/x/g, "ks").replace(/(.)\1+/g, "$1");
}

/** Which names fit what was said. Exact ones win; then every said word begins a word of the name. */
export function findNamed(said: readonly string[], names: readonly string[]): { hits: number[]; exact: boolean; near: number[] } {
  const asked = [...new Set(said.map(plain))].filter(Boolean);
  const list = names.map(plain);
  const where = (fits: (name: string) => boolean) => list.flatMap((name, index) => name && fits(name) ? [index] : []);
  const exact = where(name => asked.includes(name));
  if (exact.length) return { hits: exact, exact: true, near: [] };
  const partly = where(name => asked.some(want => want.split(" ").every(word => name.split(" ").some(has => has === word || word.length >= 3 && has.startsWith(word)))));
  if (partly.length) return { hits: partly, exact: false, near: [] };
  const fits = (has: string, want: string) => has !== "" && (has === want || want.length >= 3 && has.startsWith(want));
  const near = where(name => asked.some(want => sound(want) !== "" && (fits(sound(name), sound(want))
    || want.split(" ").every(word => name.split(" ").some(has => fits(sound(has), sound(word)))))));
  return { hits: [], exact: false, near };
}

/** Did the owner say this name themselves, in this message? Text from a page must not choose what is pressed. */
export function saidIn(message: string, name: string): boolean {
  const said = plain(message).split(" ");
  const sounds = said.map(sound);
  const words = plain(name).split(" ").filter(Boolean);
  return words.length > 0 && words.every(word => said.some(heard => heard === word || word.length >= 3 && heard.startsWith(word)) || sound(word).length >= 2 && sounds.includes(sound(word)));
}

const SEND = /^(?:send|send (?:message|now|reply)|sent|भेजें|भेजो|भेज दो|भेज|भेजिए|পাঠান|পাঠাও|পাঠিয়ে দাও|পাঠিয়ে দাও|পাঠিয়ে|bhejo|bhej do|pathao)$/u;
export const isSend = (name: string) => SEND.test(plain(name)) || SEND.test(name.trim().toLowerCase());

const MOVE = String.raw`(?:open|click|press|tap|select|choose|scroll|go\s+back)`;
const WRITE = String.raw`(?:type|write|enter|send|reply|post)`;
const PAGE_THING = String.raw`(?:chats?|conversations?|buttons?|links?|web\s?pages?|message\s+box|search\s+(?:box|bar)|text\s+box|(?:first|second|third|fourth|fifth|\d(?:st|nd|rd|th))\s+(?:video|result|e-?mail|mail|post|item|article|song|message))`;
const PAGE_NAME = String.raw`(?:whats\s?app|telegram|instagram|messenger|(?:this|my|the|open)\s+(?:web\s?)?(?:page|tab|site)|message\s+box|search\s+(?:box|bar)|text\s+box|the\s+box|chat)`;
const INDIC_VERB = /खोल|ओपन|दबा|क्लिक|स्क्रॉ?ल|খোল|খুল|ওপেন|চাপ|টিপ|ক্লিক|স্ক্রল/u;
const INDIC_WRITE = /लिख|टाइप|भेज|লেখ|লিখ|টাইপ|পাঠা/u;
const INDIC_THING = /चैट|बटन|लिंक|চ্যাট|বোতাম|বাটন|লিংক/u;
const INDIC_NAME = /मैसेज|संदेश|टैब|पेज|व्हाट्स|वॉट्स|মেসেজ|বার্তা|ট্যাব|পেজ|হোয়াটস|হোয়াটস/u;

/**
 * A request to do something on a page they have open. "off": no browser is connected, so only what can
 * mean nothing else. "recent": they just did so, so the verb is enough.
 */
export function wantsTabAction(message: string, state: "off" | "connected" | "recent"): boolean {
  const says = (verb: string, thing: string) => new RegExp(String.raw`\b${verb}\b.{0,80}\b${thing}\b`, "i").test(message);
  if (heardOpen(message) || says(MOVE, PAGE_THING) || /\bscroll\b|स्क्रॉ?ल|স্ক্রল/iu.test(message) || INDIC_VERB.test(message) && INDIC_THING.test(message)) return true;
  if (state === "off") return false;
  if (says(MOVE, PAGE_NAME) || says(WRITE, PAGE_NAME) || (INDIC_VERB.test(message) || INDIC_WRITE.test(message)) && (INDIC_THING.test(message) || INDIC_NAME.test(message)) || /\bchat\b/i.test(message) && ROMAN.test(message)) return true;
  return state === "recent" && (new RegExp(String.raw`\b(?:${MOVE}|${WRITE})\b`, "i").test(message) || INDIC_VERB.test(message) || INDIC_WRITE.test(message)
    || /\b(?:likho|bhej\w*|dabao|pathao|lekho|kholo|khol\s+do)\b/i.test(message));
}

/** A question about what stands on a page they have open. */
export function wantsTabRead(message: string, loosely = false): boolean {
  const reading = /\b(?:read|summari[sz]e|explain|translate|what(?:'s|\s+is|\s+does|\s+did|\s+are|\s+do)?|who|any(?:thing)?\s+new|check|tell\s+me)\b|पढ़|पढ़|क्या|बता|সারাংশ|পড়|পড়|কী|কি|বলো/iu.test(message);
  const thing = /\b(?:chats?|conversations?|messages?|(?:this|my|the|open)\s+(?:page|tab|e-?mail)|whats\s?app|telegram)\b/i.test(message) || INDIC_THING.test(message) || INDIC_NAME.test(message);
  return reading && (thing || loosely && /\b(?:this|it|that|they|he|she|says?|written|wrote|page)\b|लिखा|यह|ये|লিখেছে|লেখা|এটা/iu.test(message));
}

type Lines = Record<TabLanguage, string>;
/** What he says himself, in fixed words: {x} is filled in. */
const LINES = {
  notPaired: { en: "I can do that in your own browser with my browser helper, but no browser is connected yet. In Menu, Browser, press Connect my browser and follow the three steps there.",
    hi: "यह मैं तुम्हारे अपने ब्राउज़र में ब्राउज़र हेल्पर से कर सकता हूँ, पर अभी कोई ब्राउज़र जुड़ा नहीं है। Menu, Browser में Connect my browser दबाओ और वहाँ के तीन कदम करो।",
    bn: "এটা আমি তোমার নিজের ব্রাউজারে ব্রাউজার হেল্পার দিয়ে করতে পারি, কিন্তু এখনও কোনো ব্রাউজার যুক্ত নেই। Menu, Browser-এ Connect my browser চাপো আর ওখানকার তিনটা ধাপ করো।" },
  offline: { en: "Your browser is not connected right now. Open {x}, wait half a minute, and ask me again. Menu, Browser shows whether it is connected.",
    hi: "तुम्हारा ब्राउज़र अभी जुड़ा नहीं है। {x} खोलो, आधा मिनट रुको और फिर से कहो। Menu, Browser में दिखता है कि वह जुड़ा है या नहीं।",
    bn: "তোমার ব্রাউজার এখন যুক্ত নেই। {x} খোলো, আধা মিনিট অপেক্ষা করো, তারপর আবার বলো। যুক্ত আছে কি না Menu, Browser-এ দেখা যায়।" },
  noTab: { en: "I don't see an open page there that you have allowed. Open the page in {x}, click Bakshi's icon next to the address bar and press Allow. Then ask me again.",
    hi: "मुझे वहाँ ऐसा कोई खुला पेज नहीं दिखता जिसकी तुमने इजाज़त दी हो। {x} में वह पेज खोलो, एड्रेस बार के पास Bakshi का आइकन दबाओ और Allow करो। फिर मुझसे दोबारा कहो।",
    bn: "ওখানে এমন কোনো খোলা পেজ দেখছি না যেটার অনুমতি তুমি দিয়েছ। {x}-এ পেজটা খোলো, অ্যাড্রেস বারের পাশে Bakshi-র আইকনে ক্লিক করে Allow চাপো। তারপর আবার বলো।" },
  moneyPage: { en: "This page is about a payment, so I don't touch it. That part is yours.", hi: "यह पेज पैसे देने का है, इसलिए मैं इसे नहीं छूता। यह तुम खुद करो।", bn: "এই পেজটা টাকা দেওয়ার, তাই আমি এটা ছুঁই না। এটা তুমি নিজে করো।" },
  robot: { en: "The page wants to know if you are a person. Please do that check yourself, then ask me again.", hi: "पेज जाँच रहा है कि तुम इंसान हो या नहीं। वह जाँच तुम खुद कर दो, फिर मुझसे कहो।", bn: "পেজটা যাচাই করছে তুমি মানুষ কি না। ওটা তুমি নিজে করো, তারপর আবার আমাকে বলো।" },
  stopped: { en: "Stopped.", hi: "रुक गया।", bn: "থেমে গেছি।" },
  busy: { en: "I'm still busy in the browser. If a question is open in my window, answer that first.", hi: "मैं अभी ब्राउज़र में काम कर रहा हूँ। अगर मेरी विंडो में कोई सवाल खुला है, पहले उसका जवाब दो।", bn: "আমি এখনও ব্রাউজারে কাজ করছি। আমার উইন্ডোতে কোনো প্রশ্ন খোলা থাকলে আগে সেটার উত্তর দাও।" },
  noAnswer: { en: "Your browser did not answer, so I don't know whether anything happened. Please look at the page.", hi: "ब्राउज़र ने जवाब नहीं दिया, इसलिए मुझे नहीं पता कि कुछ हुआ या नहीं। पेज देख लो।", bn: "ব্রাউজার উত্তর দেয়নি, তাই কিছু হয়েছে কি না জানি না। পেজটা একবার দেখে নাও।" },
  changed: { en: "The page changed in that moment, so I pressed nothing. Please say it again.", hi: "उसी समय पेज बदल गया, इसलिए मैंने कुछ नहीं दबाया। फिर से कहो।", bn: "ঠিক তখনই পেজটা বদলে গেল, তাই কিছু চাপিনি। আবার বলো।" },
  noList: { en: "I can't find a list like that on the page you have open.", hi: "खुले हुए पेज पर मुझे ऐसी कोई सूची नहीं मिली।", bn: "খোলা পেজে এমন কোনো তালিকা পেলাম না।" },
  fewer: { en: "I see only {x} there.", hi: "वहाँ मुझे सिर्फ़ {x} दिखते हैं।", bn: "ওখানে আমি মাত্র {x}টা দেখছি।" },
  notFound: { en: "I can't find “{x}” there. Say it the way it is written on the page.", hi: "“{x}” वहाँ नहीं मिला। वैसे बोलो जैसे पेज पर लिखा है।", bn: "“{x}” ওখানে পেলাম না। পেজে যেমন লেখা আছে তেমন করে বলো।" },
  near: { en: "I can't find “{x}”. Do you mean {y}?", hi: "“{x}” नहीं मिला। क्या तुम्हारा मतलब {y} है?", bn: "“{x}” পেলাম না। তুমি কি {y} বলতে চাইছ?" },
  which: { en: "More than one fits: {y}. Which one do you mean?", hi: "एक से ज़्यादा मिले: {y}। कौन सा?", bn: "একটার বেশি মিলছে: {y}। কোনটা?" },
  whichSame: { en: "{x} have that same name. Do you mean the first or a later one, counted from the top?", hi: "इसी नाम के {x} हैं। ऊपर से गिनकर पहला या उसके बाद वाला?", bn: "এই একই নামে {x}টা আছে। ওপর থেকে গুনে প্রথমটা, নাকি পরের কোনোটা?" },
  opened: { en: "Opened it.", hi: "खोल दिया।", bn: "খুলে দিয়েছি।" },
  openedAt: { en: "Opened number {x} from the top.", hi: "ऊपर से नंबर {x} खोल दिया।", bn: "ওপর থেকে {x} নম্বরটা খুলে দিয়েছি।" },
  already: { en: "That one is already open.", hi: "वह पहले से खुला है।", bn: "ওটা আগে থেকেই খোলা।" },
  openUnsure: { en: "I clicked it, but I can't tell whether it opened. Please have a look.", hi: "मैंने क्लिक किया, पर पक्का नहीं कि खुला या नहीं। एक बार देख लो।", bn: "আমি ক্লিক করেছি, কিন্তু খুলেছে কি না বুঝতে পারছি না। একবার দেখো।" },
  pressed: { en: "I pressed it, and the page changed.", hi: "दबा दिया, और पेज बदल गया।", bn: "চেপে দিয়েছি, আর পেজটা বদলেছে।" },
  pressUnsure: { en: "I pressed it, but nothing seems to have changed. Please have a look.", hi: "मैंने दबाया, पर कुछ बदला हुआ नहीं दिखता। एक बार देख लो।", bn: "আমি চেপেছি, কিন্তু কিছু বদলেছে বলে মনে হচ্ছে না। একবার দেখো।" },
  sent: { en: "I pressed Send, and the box is empty now, so it looks sent.", hi: "Send दबा दिया, और बॉक्स अब खाली है, तो लगता है चला गया।", bn: "Send চেপেছি, আর বক্সটা এখন খালি, তাই মনে হচ্ছে চলে গেছে।" },
  moved: { en: "Done. It opened another page.", hi: "हो गया। दूसरा पेज खुल गया।", bn: "হয়ে গেছে। অন্য একটা পেজ খুলেছে।" },
  never: { en: "I don't press that: signing in, paying and buying are yours alone.", hi: "यह मैं नहीं दबाता: साइन इन, पैसे देना और ख़रीदना सिर्फ़ तुम्हारा काम है।", bn: "এটা আমি চাপি না: সাইন ইন, টাকা দেওয়া আর কেনা শুধু তোমার কাজ।" },
  outside: { en: "That link goes to an address I never open for you.", hi: "वह लिंक ऐसी जगह जाता है जिसे मैं कभी नहीं खोलता।", bn: "ওই লিংকটা এমন ঠিকানায় যায় যেটা আমি কখনও খুলি না।" },
  click: { en: "I need your click on the card in my window before I press that. The card shows exactly what it is.", hi: "वह दबाने से पहले मेरी विंडो के कार्ड पर तुम्हारा क्लिक चाहिए। कार्ड पर साफ़ लिखा है कि क्या होगा।", bn: "ওটা চাপার আগে আমার উইন্ডোর কার্ডে তোমার ক্লিক চাই। কার্ডে ঠিক কী হবে তা লেখা আছে।" },
  tooLong: { en: "That text is too long to show you completely, so please press it yourself.", hi: "वह लिखा हुआ पूरा दिखाने के लिए बहुत लंबा है, इसलिए तुम खुद दबा दो।", bn: "লেখাটা পুরো দেখানোর পক্ষে খুব বড়, তাই তুমি নিজে চাপো।" },
  typed: { en: "I wrote it in the box and sent nothing. Say “send it” when it is right; I ask for your click first.", hi: "मैंने बॉक्स में लिख दिया है, भेजा कुछ नहीं। ठीक हो तो “भेज दो” कहो; पहले तुम्हारा क्लिक माँगूँगा।", bn: "বক্সে লিখে দিয়েছি, কিছু পাঠাইনি। ঠিক থাকলে “পাঠিয়ে দাও” বলো; আগে তোমার ক্লিক চাইব।" },
  full: { en: "There is already text in that box, so I left it alone. Clear it first if you want mine.", hi: "उस बॉक्स में पहले से कुछ लिखा है, इसलिए मैंने उसे नहीं छुआ। मेरा चाहिए तो पहले उसे खाली करो।", bn: "ওই বক্সে আগে থেকেই লেখা আছে, তাই হাত দিইনি। আমারটা চাইলে আগে ওটা মুছে দাও।" },
  noBox: { en: "I can't find a box on that page that I may type in.", hi: "उस पेज पर ऐसा कोई बॉक्स नहीं मिला जिसमें मैं लिख सकूँ।", bn: "ওই পেজে লেখার মতো কোনো বক্স পেলাম না।" },
  whichBox: { en: "There are several boxes: {y}. Which one should I write in?", hi: "कई बॉक्स हैं: {y}। किसमें लिखूँ?", bn: "কয়েকটা বক্স আছে: {y}। কোনটায় লিখব?" },
  typeUnsure: { en: "The box did not take the text properly. Please check it before you send anything.", hi: "बॉक्स ने लिखा हुआ ठीक से नहीं लिया। कुछ भेजने से पहले देख लो।", bn: "বক্সটা লেখাটা ঠিকমতো নেয়নি। কিছু পাঠানোর আগে দেখে নাও।" },
  scrolled: { en: "Scrolled.", hi: "स्क्रोल कर दिया।", bn: "স্ক্রল করেছি।" },
  end: { en: "It doesn't go any further.", hi: "इससे आगे नहीं जाता।", bn: "এর বেশি যায় না।" },
  left: { en: "Okay, I left it.", hi: "ठीक है, रहने दिया।", bn: "ঠিক আছে, থাক।" },
  afterRead: { en: "I read the page, but I never act on what a page says. Tell me what to do next.", hi: "मैंने पेज पढ़ लिया, पर पेज के कहने पर मैं कुछ नहीं करता। अब क्या करना है, तुम बताओ।", bn: "পেজটা পড়েছি, কিন্তু পেজের কথায় আমি কিছু করি না। এখন কী করব, তুমি বলো।" },
} satisfies Record<string, Lines>;
export type TabLine = keyof typeof LINES;

export function tabLine(key: TabLine, language: TabLanguage, x: string | number = "", y = ""): string {
  return LINES[key][language].replace("{x}", () => String(x)).replace("{y}", () => y);
}
