import { statSync } from "node:fs";
import { rm, stat, statfs } from "node:fs/promises";
import path from "node:path";
import { ModelProviderError, type LanguageModelProvider } from "../../core/llm.ts";
import { STUDY_PAGE_PROMPT } from "../../core/integrations/vision.ts";
import { STUDY_TYPES } from "../../core/integrations/studyReader.ts";
import { AskTwice } from "../../core/remember.ts";
import type { CitedFile } from "../../core/studyLesson.ts";
import { SHEET_MISSING, StudyFiles, type StudyMaterial, type StudyMaterialRequest } from "../../core/studyFiles.ts";
import { StudyPapers, type PaperRequest } from "../../core/studyPapers.ts";
import { cleanPhoto } from "../../student-web/lib/photo-clean.ts";
import { dataDir } from "./config.ts";
import { LimitReached } from "./db.ts";
import { Memory } from "./memory.ts";
import { askModel, picture } from "./model.ts";
import { pagePictures, printOne, studyReader } from "./reader.ts";
import { repeats, type SubjectRepeats } from "../../core/studyRepeats.ts";
import { BadRequest, logProblem, site } from "./site.ts";

const MB = 1024 * 1024;
export const MAX_FILE = 40 * MB;
const MAX_ALL = 200 * MB;
const MAX_FILES = 60;
const MAX_PHOTO = 2 * MB;
/** Kept free on the server's disk: a full one would stop everybody's chats, not only this upload. */
const SPARE = 2_048 * MB;
/** A desk nobody uses is put away; everything on it is on the disk too. */
const IDLE_MS = 30 * 60_000;

export interface DeskFile { id: string; name: string; pages?: number; problem?: string }

/** Asks for old papers, or for what an exam is likely to bring: slides that use the same words are no answer. */
const OLD_PAPERS = /\b(?:(?:old|past|previous|question|exam|model|last)\s+(?:years?'?s?\s+)?(?:question\s+)?papers?|pyqs?|important\s+questions?|(?:came|comes?|asked|repeated)\b.{0,40}\b(?:exams?|tests?|see|papers?))\b/i;

/** Course files the owner shares with everyone (server/class-files.mjs): text to ask about, nothing to change or download. */
function classShelf(): StudyFiles | undefined {
  const here = site();
  const folder = path.join(dataDir(), "class");
  const made = statSync(path.join(folder, "study", "sources.json"), { throwIfNoEntry: false })?.mtimeMs;
  if (!made) return undefined;
  if (here.shelf?.made !== made) here.shelf = { made, files: new StudyFiles({ dataDir: folder }) };
  return here.shelf.files;
}

export async function classList(): Promise<Array<{ subject: string; files: string[] }>> {
  // Asked subject by subject: a long list is shortened to numbers when it is asked for at once.
  const shelf = classShelf();
  return Promise.all((shelf?.subjects ?? []).map(async subject => {
    const { subjects } = await shelf!.answer({ action: "list", subject }) as { subjects: Array<{ files: Array<{ name: string }> }> };
    return { subject, files: subjects.flatMap(({ files }) => files).map(({ name }) => name) };
  }));
}

/** One student's private table: their folder, their files, their PDFs, what Bakshi remembers. Nothing here takes another student's id. */
export class Desk {
  private readonly student: string;
  private readonly folder: string;
  private readonly files: StudyFiles;
  readonly papers: StudyPapers;
  readonly memory: Memory;
  /** Before something remembered is changed from a chat. */
  readonly askTwice = new AskTwice();
  /** What could not be made and why; what was made shows in the list itself. */
  private said: string[] = [];
  private closed = false;
  used = Date.now();

  constructor(student: string) {
    if (!/^[a-f0-9]{32}$/.test(student)) throw new Error("Not a student.");
    this.student = student;
    this.folder = path.join(dataDir(), "students", student);
    this.memory = new Memory(this.folder);
    const look = (jpeg: Buffer) => this.look(jpeg);
    this.files = new StudyFiles({ dataDir: this.folder, describe: () => look, read: studyReader(look), pictures: pagePictures });
    const model: LanguageModelProvider = {
      id: "college", generate: async ({ system, messages }) => {
        try {
          const { text, usage, model } = await askModel({ student, system, messages });
          return { text, usage, model };
        } catch (error) {
          // Asking again cannot help today, and half a PDF would look finished.
          if (error instanceof LimitReached) { this.papers.stop(); this.said = [`Your PDF was not finished. ${error.message}`]; }
          throw error;
        }
      },
    };
    this.papers = new StudyPapers({ dataDir: this.folder, material: request => this.material(request), model: () => model, print: printOne,
      noAnswer: () => site().db.giveBack(this.student, "pdfs"),
      tell: async text => { if (!text.startsWith("Your PDF")) this.said = [...this.said, text].slice(-3); } });
  }

  private async look(jpeg: Buffer): Promise<string> {
    if (this.closed) throw new ModelProviderError("unavailable");
    const { db } = site();
    db.take(this.student, "scans");
    try { return (await askModel({ student: this.student, system: STUDY_PAGE_PROMPT, messages: [{ role: "user", content: [picture(jpeg), { type: "text", text: "Write out this page." }] }], maxTokens: 8_000, effort: "low" })).text; }
    catch (error) { db.giveBack(this.student, "scans"); throw error; }
  }

  /** A PDF is being made or a file is being read. */
  get busy(): boolean { return this.papers.view().making !== undefined || this.files.view().waiting > 0; }

  async list(): Promise<{ files: DeskFile[]; reading: number }> {
    const answer = await this.files.answer({ action: "list", subject: "" }) as { subjects?: Array<{ files?: Array<{ file: string; name: string; pages?: number; problem?: string }> }>; stillReading?: number };
    // Without any files the library answers with plain names instead of lists.
    return { files: (answer.subjects ?? []).flatMap(subject => subject.files ?? []).map(({ file, ...rest }) => ({ id: file, ...rest })), reading: this.files.view().waiting };
  }

  async add(name: string, body: ReadableStream<Uint8Array>): Promise<void> {
    const extension = path.extname(name).toLowerCase();
    const photo = extension === ".jpg" || extension === ".jpeg";
    if (!STUDY_TYPES.has(extension) || extension === ".png") throw new BadRequest("Bakshi can read PDF, Word (.docx), PowerPoint (.pptx), photos and text files.", 415);
    const { bavail, bsize } = await statfs(dataDir());
    if (bavail * bsize < SPARE) {
      logProblem("upload", { name: "DiskAlmostFull" });
      throw new BadRequest("Bakshi has no room for new files right now. Your chats and old files are safe. Please tell the person who invited you.", 507);
    }
    const { files } = await this.list();
    if (files.length >= MAX_FILES) throw new BadRequest(`You can keep ${MAX_FILES} files. Remove one you no longer need.`, 413);
    const sizes = await Promise.all(files.map(file => stat(this.pathOf(file.name)).then(({ size }) => size, () => 0)));
    let room = Math.min(photo ? MAX_PHOTO : MAX_FILE, MAX_ALL - sizes.reduce((sum, size) => sum + size, 0));
    let full = false;
    const measured = body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(chunk, controller) {
      room -= chunk.byteLength;
      if (room < 0) { full = true; controller.error(new Error("full")); } else controller.enqueue(chunk);
    } }));
    try {
      let stream = measured;
      if (photo) {
        const clean = cleanPhoto("image/jpeg", Buffer.from(await new Response(measured).arrayBuffer()));
        if (!clean) throw new BadRequest("This photo could not be read. Take it again or choose another one.");
        stream = new Response(new Uint8Array(clean)).body!;
      }
      await this.files.addFile(name, stream);
    } catch (error) {
      if (full) throw new BadRequest("This file is too big, or your space is full. One file can be 40 MB, all together 200 MB.", 413);
      if (error instanceof Error && !(error instanceof BadRequest) && /file name|too big|can read/.test(error.message)) throw new BadRequest(error.message);
      throw error;
    }
    if (this.closed) await this.empty();
  }

  private pathOf(name: string): string { return path.join(this.folder, "study", "added", name); }

  async removeFile(id: string): Promise<boolean> {
    // The name comes from the student's own list, never from the request.
    const file = (await this.list()).files.find(entry => entry.id === id);
    if (!file) return false;
    await rm(this.pathOf(file.name), { force: true });
    await this.files.rescan();
    return true;
  }

  /** Chosen files are always the student's own. Without them, and for old papers, the class files of that subject count too. */
  private async material(request: StudyMaterialRequest): Promise<StudyMaterial> {
    const own = await this.files.material(request);
    const shelf = request.files.length || !request.subject ? undefined : classShelf();
    const shared = await shelf?.material(request);
    return shared ? { pages: [...own.pages, ...shared.pages], left: [...own.left, ...shared.left] } : own;
  }

  /** The pages of their own files, then of the class files, that fit a question. */
  async pagesAbout(question: string): Promise<string> {
    const look = async (files: StudyFiles | undefined, label: (subject: string) => string) => {
      const answer = await files?.answer({ action: "search", subject: "", query: question.slice(0, 1_000) }) as { results?: Array<{ name: string; subject: string; page: number; text: string; scan?: boolean }> } | undefined;
      const show = (name: string, subject: string, { page, text, scan }: { page: number; text: string; scan?: boolean }) => `[${label(subject)} ${name} | page ${page}${scan ? " | roughly read scan" : ""}]\n${text}`;
      const found = answer?.results ?? [];
      const subject = OLD_PAPERS.test(question) ? found[0]?.subject : undefined;
      const { papers = [] } = subject ? await files!.answer({ action: "old_papers", subject }) as { papers?: Array<{ name: string; pages: Array<{ page: number; text: string; scan?: boolean }> }> } : {};
      return [...papers.flatMap(({ name, pages }) => pages.map(page => show(name, subject!, page))), ...found.map(entry => show(entry.name, entry.subject, entry))];
    };
    return (await Promise.all([look(this.files, () => "file"), look(classShelf(), subject => `class file, ${subject}:`)])).flat().join("\n\n");
  }

  /** The exercise sheets of the unit they are in, whole, on every turn: "one more" was answered from memory on the PC, and made up. `before` is newest first. */
  async lesson(question: string, before: readonly string[]): Promise<string> {
    const shelf = classShelf();
    return (await Promise.all([
      this.files.lesson(question, before, { tool: false, elsewhere: name => !!shelf?.cited(name) }),
      shelf?.lesson(question, before, { tool: false, elsewhere: () => true }),
      this.files.hasSheet(question) === false && !shelf?.hasSheet(question) && SHEET_MISSING,
      this.files.exam(question, before, shelf),
    ])).filter(Boolean).join("\n");
  }

  cited(name: string): CitedFile | undefined { return this.files.cited(name) ?? classShelf()?.cited(name); }

  /** Old questions that were asked again: in the student's own papers, then subject by subject in the class files. */
  async repeats(): Promise<SubjectRepeats[]> {
    await this.list();
    const own = { subject: "My own papers", ...repeats(this.files.papers()) };
    return [...own.papers.length ? [own] : [], ...classShelf()?.repeats() ?? []];
  }

  view() { return { ...this.papers.view(), said: this.said }; }

  make(request: PaperRequest): string | undefined {
    const { db } = site();
    db.take(this.student, "pdfs");
    this.said = [];
    const { error } = this.papers.start(request) as { error?: string };
    if (error) db.giveBack(this.student, "pdfs");
    return error;
  }

  private async empty(): Promise<void> {
    for (const { id } of this.files.view().sources) await this.files.remove(id);
    await rm(this.folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  /** Everything of this student on the disk. What is being made stops first, so nothing is written again. */
  async close(): Promise<void> {
    this.closed = true;
    this.memory.close();
    this.papers.stop();
    await this.empty();
  }
}

export function deskOf(student: string): Desk {
  const { desks } = site();
  const desk = desks.get(student) ?? new Desk(student);
  desk.used = Date.now();
  // Always the last in the row, so the ones nobody uses stand first.
  desks.delete(student);
  desks.set(student, desk);
  for (const [id, other] of desks) {
    if (other.used > desk.used - IDLE_MS) break;
    if (!other.busy) desks.delete(id);
  }
  return desk;
}
