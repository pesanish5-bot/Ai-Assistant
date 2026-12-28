import { randomBytes, createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { plus } from "../../core/dayPlan.ts";
import { limits, type Counted } from "./config.ts";

export interface Student { id: string; name: string; owner: boolean }
export interface Source { title: string; url: string }
export interface ChatMessage { role: "user" | "assistant"; text: string; sources?: Source[] }

/** The message is shown to the student as it is. */
export class LimitReached extends Error {}

const DAY = 86_400_000;
const SESSION = 30 * DAY;
/** Said on the privacy page. */
const ASK_KEPT = 30 * DAY;
const MOST_ASKS = 300;
const indiaDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
export const today = () => indiaDate.format(new Date());

/** Codes and sessions are kept only as a fingerprint: who reads the database still cannot sign in. */
const fingerprint = (secret: string) => createHash("sha256").update(secret).digest("hex");
const newSecret = () => randomBytes(24).toString("base64url");

const FULL: Record<Counted, string> = {
  messages: "You've used today's questions. They come back tomorrow, and your chats and PDFs stay open.",
  searches: "You've used today's internet searches. Ask without the search, or come back tomorrow.",
  pdfs: "You've used today's PDFs. You can make new ones tomorrow.",
  scans: "Today's scanned pages are used up. The rest can be read tomorrow.",
};

/** Accounts, chats, limits and money in one file. Every private row starts with its student, and no function reads one without it. */
export class Db {
  private readonly sql: DatabaseSync;

  constructor(folder: string) {
    mkdirSync(folder, { recursive: true });
    this.sql = new DatabaseSync(path.join(folder, "college.sqlite"));
    this.sql.exec(`
      PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS students (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, secret TEXT NOT NULL, owner INTEGER NOT NULL DEFAULT 0, off INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS sessions (code TEXT PRIMARY KEY, student TEXT NOT NULL REFERENCES students (id) ON DELETE CASCADE, expires INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS invites (code TEXT PRIMARY KEY, student TEXT REFERENCES students (id) ON DELETE CASCADE, note TEXT NOT NULL, expires INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS chats (student TEXT NOT NULL REFERENCES students (id) ON DELETE CASCADE, id TEXT NOT NULL, title TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (student, id)) STRICT;
      CREATE TABLE IF NOT EXISTS messages (student TEXT NOT NULL, chat TEXT NOT NULL, n INTEGER NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL, sources TEXT, at INTEGER NOT NULL, PRIMARY KEY (student, chat, n), FOREIGN KEY (student, chat) REFERENCES chats (student, id) ON DELETE CASCADE) STRICT;
      CREATE TABLE IF NOT EXISTS used (day TEXT NOT NULL, student TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, PRIMARY KEY (day, student, kind)) STRICT;
      CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY, name TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'feedback', contact TEXT NOT NULL DEFAULT '') STRICT;
      CREATE TABLE IF NOT EXISTS problems (id INTEGER PRIMARY KEY, place TEXT NOT NULL, what TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS asks (id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact TEXT NOT NULL, study TEXT NOT NULL, heard TEXT NOT NULL, at INTEGER NOT NULL, invited INTEGER, code TEXT, student TEXT REFERENCES students (id) ON DELETE CASCADE) STRICT;
      CREATE TABLE IF NOT EXISTS alerts (address TEXT PRIMARY KEY, at INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
      CREATE INDEX IF NOT EXISTS used_cost ON used (amount) WHERE kind = 'cost' AND amount <> 0;
      CREATE INDEX IF NOT EXISTS sessions_student ON sessions (student);
      CREATE INDEX IF NOT EXISTS invites_student ON invites (student);
      CREATE INDEX IF NOT EXISTS asks_student ON asks (student);
    `);
    const columns = this.sql.prepare("PRAGMA table_info(feedback)").all().map(({ name }) => name);
    for (const [name, first] of [["kind", "feedback"], ["contact", ""]]) if (!columns.includes(name!)) this.sql.exec(`ALTER TABLE feedback ADD COLUMN ${name} TEXT NOT NULL DEFAULT '${first}'`);
  }

  close(): void { this.sql.close(); }

  /** All or nothing. Everything inside is synchronous, so two requests cannot mix. */
  private whole<T>(work: () => T): T {
    this.sql.exec("BEGIN IMMEDIATE");
    try { const result = work(); this.sql.exec("COMMIT"); return result; }
    catch (error) { this.sql.exec("ROLLBACK"); throw error; }
  }

  // Accounts

  get hasOwner(): boolean { return this.sql.prepare("SELECT 1 FROM students WHERE owner = 1").get() !== undefined; }

  /** With a student it is a new-password link for that account. */
  invite(note: string, student?: string): string {
    const code = newSecret();
    this.sql.prepare("DELETE FROM invites WHERE expires < ?").run(Date.now());
    this.sql.prepare("INSERT INTO invites (code, student, note, expires) VALUES (?, ?, ?, ?)").run(fingerprint(code), student ?? null, note, Date.now() + 7 * DAY);
    return code;
  }

  /** What a link is for: a new account, or the account whose password it changes. */
  inviteFor(code: string): { name?: string } | undefined {
    const row = this.sql.prepare("SELECT students.name AS name FROM invites LEFT JOIN students ON students.id = invites.student WHERE invites.code = ? AND invites.expires > ?").get(fingerprint(code), Date.now());
    return row && (row.name ? { name: String(row.name) } : {});
  }

  /** Each link works once. A changed password signs out every other device. */
  join(code: string, name: string, secret: string, ownerCode: string | undefined): Student | "code" | "name" {
    return this.whole(() => {
      const first = !this.hasOwner && ownerCode !== undefined && ownerCode.length >= 20 && fingerprint(code) === fingerprint(ownerCode);
      const row = first ? { student: null } : this.sql.prepare("SELECT student FROM invites WHERE code = ? AND expires > ?").get(fingerprint(code), Date.now());
      if (!row) return "code";
      if (row.student) {
        const id = String(row.student);
        this.sql.prepare("UPDATE students SET secret = ? WHERE id = ?").run(secret, id);
        this.sql.prepare("DELETE FROM sessions WHERE student = ?").run(id);
        this.sql.prepare("DELETE FROM invites WHERE student = ?").run(id);
        return this.student(id)!;
      }
      if (this.sql.prepare("SELECT 1 FROM students WHERE name = ?").get(name)) return "name";
      const id = randomBytes(16).toString("hex");
      this.sql.prepare("INSERT INTO students (id, name, secret, owner, created) VALUES (?, ?, ?, ?, ?)").run(id, name, secret, first ? 1 : 0, Date.now());
      this.sql.prepare("DELETE FROM invites WHERE code = ?").run(fingerprint(code));
      this.sql.prepare("UPDATE asks SET student = ?, code = NULL WHERE code = ?").run(id, fingerprint(code));
      return { id, name, owner: first };
    });
  }

  private student(id: string): Student | undefined {
    const row = this.sql.prepare("SELECT id, name, owner FROM students WHERE id = ?").get(id);
    return row && { id: String(row.id), name: String(row.name), owner: row.owner === 1 };
  }

  secretOf(name: string): { id: string; secret: string } | undefined {
    const row = this.sql.prepare("SELECT id, secret FROM students WHERE name = ?").get(name);
    return row && { id: String(row.id), secret: String(row.secret) };
  }

  signIn(student: string): string {
    const code = newSecret();
    this.sql.prepare("DELETE FROM sessions WHERE expires < ?").run(Date.now());
    this.sql.prepare("INSERT INTO sessions (code, student, expires) VALUES (?, ?, ?)").run(fingerprint(code), student, Date.now() + SESSION);
    return code;
  }

  signOut(code: string): void { this.sql.prepare("DELETE FROM sessions WHERE code = ?").run(fingerprint(code)); }

  bySession(code: string): (Student & { off: boolean }) | undefined {
    const row = this.sql.prepare("SELECT students.id AS id, name, owner, off FROM sessions JOIN students ON students.id = sessions.student WHERE code = ? AND expires > ?").get(fingerprint(code), Date.now());
    return row && { id: String(row.id), name: String(row.name), owner: row.owner === 1, off: row.off === 1 };
  }

  /** Chats, sessions and links go with it; what was spent stays counted, without a name. */
  deleteStudent(id: string): void {
    this.sql.prepare("UPDATE feedback SET contact = '' WHERE name = (SELECT name FROM students WHERE id = ? AND owner = 0)").run(id);
    this.sql.prepare("DELETE FROM students WHERE id = ? AND owner = 0").run(id);
  }

  // Who wants in. A person's details go when the owner says no, when their account is deleted, or by themselves.

  private forgetOldAsks(): void { this.sql.prepare("DELETE FROM asks WHERE student IS NULL AND COALESCE(invited, at) < ?").run(Date.now() - ASK_KEPT); }

  /** The number of the request; nothing when the list is full. `fresh`: it was not waiting on the owner's list already. */
  ask({ name, contact, study = "", heard = "" }: { name: string; contact: string; study?: string; heard?: string }): { id: number; fresh: boolean } | undefined {
    return this.whole(() => {
      this.forgetOldAsks();
      const known = contact && this.sql.prepare("SELECT id FROM asks WHERE contact = ? AND student IS NULL").get(contact);
      if (known) {
        // Their link ran out and they ask again: back to the top of the owner's list.
        const again = this.sql.prepare("UPDATE asks SET invited = NULL, at = ? WHERE id = ? AND invited < ?").run(Date.now(), known.id!, Date.now() - 7 * DAY).changes === 1;
        return { id: Number(known.id), fresh: again };
      }
      if (Number(this.sql.prepare("SELECT COUNT(*) AS n FROM asks WHERE student IS NULL").get()!.n) >= MOST_ASKS) return undefined;
      return { id: Number(this.sql.prepare("INSERT INTO asks (name, contact, study, heard, at) VALUES (?, ?, ?, ?, ?)").run(name, contact, study, heard, Date.now()).lastInsertRowid), fresh: true };
    });
  }

  /** A link for this person. An older link of theirs stops working. */
  inviteAsk(id: number): string | undefined {
    return this.whole(() => {
      const row = this.sql.prepare("SELECT name, code FROM asks WHERE id = ? AND student IS NULL").get(id);
      if (!row) return undefined;
      this.sql.prepare("DELETE FROM invites WHERE code = ?").run(row.code ?? "");
      const code = this.invite(String(row.name));
      this.sql.prepare("UPDATE asks SET invited = ?, code = ? WHERE id = ?").run(Date.now(), fingerprint(code), id);
      return code;
    });
  }

  dropAsk(id: number): void {
    this.whole(() => {
      this.sql.prepare("DELETE FROM invites WHERE code = (SELECT code FROM asks WHERE id = ? AND student IS NULL)").run(id);
      this.sql.prepare("DELETE FROM asks WHERE id = ? AND student IS NULL").run(id);
    });
  }

  // The owner's devices that ring for a new request

  alerts(): string[] { return this.sql.prepare("SELECT address FROM alerts").all().map(({ address }) => String(address)); }
  addAlert(address: string): void {
    this.sql.prepare("INSERT OR REPLACE INTO alerts (address, at) VALUES (?, ?)").run(address, Date.now());
    this.sql.exec("DELETE FROM alerts WHERE address NOT IN (SELECT address FROM alerts ORDER BY at DESC LIMIT 10)");
  }
  dropAlert(address: string): void { this.sql.prepare("DELETE FROM alerts WHERE address = ?").run(address); }

  setting(key: string): string | undefined { return this.sql.prepare("SELECT value FROM settings WHERE key = ?").get(key)?.value as string | undefined; }
  keepSetting(key: string, value: string): void { this.sql.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(key, value); }

  // The owner's switches

  get off(): boolean { return this.sql.prepare("SELECT 1 FROM settings WHERE key = 'off'").get() !== undefined; }
  switchSite(off: boolean): void { this.sql.exec(off ? "INSERT OR IGNORE INTO settings (key, value) VALUES ('off', '1')" : "DELETE FROM settings WHERE key = 'off'"); }
  switchStudent(id: string, off: boolean): boolean { return this.sql.prepare("UPDATE students SET off = ? WHERE id = ? AND owner = 0").run(off ? 1 : 0, id).changes === 1; }

  // Limits and money

  private add(student: string, kind: string, amount: number): void {
    this.sql.prepare("INSERT INTO used (day, student, kind, amount) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET amount = amount + excluded.amount").run(today(), student, kind, amount);
  }

  private usedToday(student: string, kind: string): number {
    return Number(this.sql.prepare("SELECT amount FROM used WHERE day = ? AND student = ? AND kind = ?").get(today(), student, kind)?.amount ?? 0);
  }

  spent(): number { return Number(this.sql.prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM used WHERE kind = 'cost' AND amount <> 0").get()!.total); }

  /** One more of today's allowance, or LimitReached. */
  take(student: string, kind: Counted): void {
    this.whole(() => {
      if (this.usedToday(student, kind) >= limits()[kind]) throw new LimitReached(FULL[kind]);
      this.add(student, kind, 1);
    });
  }

  giveBack(student: string, kind: Counted): void { this.whole(() => { if (this.usedToday(student, kind) > 0) this.add(student, kind, -1); }); }

  /** Sets the most a call can cost aside BEFORE it is made, so many calls at once cannot pass the cap either. */
  hold(student: string, most: number): (real: number) => void {
    const day = today();
    this.whole(() => {
      const row = this.sql.prepare("SELECT off, owner FROM students WHERE id = ?").get(student);
      if (!row || (row.off === 1 || this.off) && row.owner !== 1) throw new LimitReached("Bakshi is taking a break. Please try again later.");
      const { site, day: perDay } = limits();
      if (this.spent() + most > site) throw new LimitReached("Bakshi's budget for this test is used up. Your chats, files and PDFs stay open. Please tell the person who invited you.");
      if (this.usedToday(student, "cost") + most > perDay) throw new LimitReached("You've used today's share of Bakshi. It comes back tomorrow, and your chats and PDFs stay open.");
      this.add(student, "cost", most);
    });
    let open = true;
    return real => {
      if (!open) return;
      open = false;
      this.sql.prepare("UPDATE used SET amount = amount + ? WHERE day = ? AND student = ? AND kind = 'cost'").run(real - most, day, student);
    };
  }

  leftToday(student: string): Record<Counted, number> {
    const { messages, searches, pdfs, scans } = limits();
    const left = (kind: Counted, most: number) => Math.max(0, most - this.usedToday(student, kind));
    return { messages: left("messages", messages), searches: left("searches", searches), pdfs: left("pdfs", pdfs), scans: left("scans", scans) };
  }

  // Chats

  chats(student: string): Array<{ id: string; title: string; updated: number }> {
    return this.sql.prepare("SELECT id, title, updated FROM chats WHERE student = ? ORDER BY updated DESC LIMIT 200").all(student).map(row => ({ id: String(row.id), title: String(row.title), updated: Number(row.updated) }));
  }

  messages(student: string, chat: string): ChatMessage[] | undefined {
    if (!this.sql.prepare("SELECT 1 FROM chats WHERE student = ? AND id = ?").get(student, chat)) return undefined;
    return this.sql.prepare("SELECT role, text, sources FROM messages WHERE student = ? AND chat = ? ORDER BY n").all(student, chat)
      .map(row => ({ role: row.role === "user" ? "user" : "assistant", text: String(row.text), ...(row.sources ? { sources: JSON.parse(String(row.sources)) as Source[] } : {}) }));
  }

  /** The student's own last message in a chat, unless it is older than `since`. */
  lastSaid(student: string, chat: string, since: number): string {
    return String(this.sql.prepare("SELECT text FROM messages WHERE student = ? AND chat = ? AND role = 'user' AND at > ? ORDER BY n DESC LIMIT 1").get(student, chat, since)?.text ?? "");
  }

  /** Saves a question with its answer; without a chat it starts a new one. */
  saveTurn(student: string, chat: string | undefined, question: string, answer: string, sources: Source[]): string | undefined {
    return this.whole(() => {
      const now = Date.now();
      const id = chat ?? randomBytes(8).toString("hex");
      if (!chat) this.sql.prepare("INSERT INTO chats (student, id, title, updated) VALUES (?, ?, ?, ?)").run(student, id, question.replace(/\s+/g, " ").slice(0, 80), now);
      // Deleted while the answer was being written: it stays deleted.
      else if (this.sql.prepare("UPDATE chats SET updated = ? WHERE student = ? AND id = ?").run(now, student, id).changes !== 1) return undefined;
      const n = Number(this.sql.prepare("SELECT COALESCE(MAX(n), 0) AS n FROM messages WHERE student = ? AND chat = ?").get(student, id)!.n);
      const insert = this.sql.prepare("INSERT INTO messages (student, chat, n, role, text, sources, at) VALUES (?, ?, ?, ?, ?, ?, ?)");
      insert.run(student, id, n + 1, "user", question, null, now);
      insert.run(student, id, n + 2, "assistant", answer, sources.length ? JSON.stringify(sources) : null, now);
      return id;
    });
  }

  deleteChat(student: string, chat: string): boolean { return this.sql.prepare("DELETE FROM chats WHERE student = ? AND id = ?").run(student, chat).changes === 1; }

  // Feedback and the owner's overview: how much, never what.

  saveFeedback(name: string, kind: string, text: string, contact: string): void { this.sql.prepare("INSERT INTO feedback (name, kind, text, contact, at) VALUES (?, ?, ?, ?, ?)").run(name, kind, text, contact, Date.now()); }

  saveProblem(place: string, what: string): void {
    this.sql.prepare("INSERT INTO problems (place, what, at) VALUES (?, ?, ?)").run(place, what, Date.now());
    this.sql.exec("DELETE FROM problems WHERE id <= (SELECT MAX(id) FROM problems) - 500");
  }

  /**
   * Do they come back? Only accounts that still exist, without the owner. "Next day": asked something on the day after the first question;
   * "week": on any of the seven days after it. `of` counts only those for whom these days are over.
   */
  private comingBack() {
    const days = new Map<string, string[]>();
    for (const { student, day } of this.sql.prepare("SELECT student, day FROM used WHERE kind = 'messages' AND amount > 0 AND student IN (SELECT id FROM students WHERE owner = 0) ORDER BY day").all()) {
      const mine = days.get(String(student));
      if (mine) mine.push(String(day)); else days.set(String(student), [String(day)]);
    }
    const now = today();
    const back = { joined: Number(this.sql.prepare("SELECT COUNT(*) AS n FROM students WHERE owner = 0").get()!.n), asked: days.size, next: 0, nextOf: 0, week: 0, weekOf: 0 };
    for (const [first, second] of days.values()) {
      if (plus(first!, 1) < now) { back.nextOf++; if (second === plus(first!, 1)) back.next++; }
      if (plus(first!, 7) < now) { back.weekOf++; if (second && second <= plus(first!, 7)) back.week++; }
    }
    return back;
  }

  overview() {
    this.forgetOldAsks();
    // Read once for everybody: asked for each student apart, 1,000 students stopped the whole site for two seconds.
    const all = new Map<string, Record<string, number> & { last?: string }>();
    for (const { student, kind, total, day } of this.sql.prepare("SELECT student, kind, SUM(amount) AS total, MAX(day) AS day FROM used GROUP BY student, kind").all()) {
      const mine = all.get(String(student)) ?? {} as Record<string, number> & { last?: string };
      all.set(String(student), { ...mine, [String(kind)]: Number(total), last: [mine.last ?? "", String(day)].sort()[1] } as typeof mine);
    }
    const sum = (kind: string, student: string) => all.get(student)?.[kind] ?? 0;
    return {
      back: this.comingBack(),
      off: this.off, spent: this.spent(), budget: limits().site,
      asks: this.sql.prepare("SELECT id, name, contact, study, heard, at, invited FROM asks WHERE student IS NULL ORDER BY at DESC, id DESC").all().map(row => ({
        id: Number(row.id), name: String(row.name), contact: String(row.contact), study: String(row.study), heard: String(row.heard), at: Number(row.at),
        invited: row.invited === null ? null : Number(row.invited),
      })),
      students: this.sql.prepare("SELECT students.id AS id, students.name AS name, owner, off, created, contact, at, invited FROM students LEFT JOIN asks ON asks.student = students.id ORDER BY created").all().map(row => ({
        contact: String(row.contact ?? ""), asked: row.at as number | null, invited: row.invited as number | null, joined: Number(row.created),
        id: String(row.id), name: String(row.name), owner: row.owner === 1, off: row.off === 1,
        messages: sum("messages", String(row.id)), pdfs: sum("pdfs", String(row.id)), searches: sum("searches", String(row.id)), cost: sum("cost", String(row.id)),
        last: all.get(String(row.id))?.last ?? null,
      })),
      problems: this.sql.prepare("SELECT place, what, COUNT(*) AS times, MAX(at) AS at FROM problems WHERE at > ? GROUP BY place, what ORDER BY at DESC LIMIT 20").all(Date.now() - 7 * DAY).map(row => ({ place: String(row.place), what: String(row.what), times: Number(row.times), at: Number(row.at) })),
      feedback: this.sql.prepare("SELECT name, kind, text, contact, at FROM feedback ORDER BY id DESC LIMIT 100").all().map(row => ({ name: String(row.name), kind: String(row.kind), contact: String(row.contact), text: String(row.text), at: Number(row.at) })),
    };
  }
}
