import { rm, stat } from "node:fs/promises";
import path from "node:path";
import { ModelProviderError, type LanguageModelProvider } from "../../core/llm.ts";
import { STUDY_PAGE_PROMPT } from "../../core/integrations/vision.ts";
import { STUDY_TYPES } from "../../core/integrations/studyReader.ts";
import { StudyFiles } from "../../core/studyFiles.ts";
import { StudyPapers, type PaperRequest } from "../../core/studyPapers.ts";
import { cleanPhoto } from "../../student-web/lib/photo-clean.ts";
import { askClaude, picture } from "./claude.ts";
import { dataDir } from "./config.ts";
import { LimitReached } from "./db.ts";
import { pagePictures, printOne, studyReader } from "./reader.ts";
import { BadRequest, site } from "./site.ts";

const MB = 1024 * 1024;
export const MAX_FILE = 40 * MB;
const MAX_ALL = 200 * MB;
const MAX_FILES = 60;
const MAX_PHOTO = 2 * MB;

export interface DeskFile { id: string; name: string; pages?: number; problem?: string }

/** One student's private table: their folder, their files, their PDFs. Nothing here takes another student's id. */
export class Desk {
  private readonly student: string;
  private readonly folder: string;
  private readonly files: StudyFiles;
  readonly papers: StudyPapers;
  /** What could not be made and why; what was made shows in the list itself. */
  private said: string[] = [];
  private closed = false;

  constructor(student: string) {
    if (!/^[a-f0-9]{32}$/.test(student)) throw new Error("Not a student.");
    this.student = student;
    this.folder = path.join(dataDir(), "students", student);
    const look = (jpeg: Buffer) => this.look(jpeg);
    this.files = new StudyFiles({ dataDir: this.folder, describe: () => look, read: studyReader(look), pictures: pagePictures });
    const model: LanguageModelProvider = {
      id: "claude", generate: async ({ system, messages }) => {
        try {
          const { text, usage } = await askClaude({ student, system, messages });
          return { text, usage, model: "claude-haiku-5-5" };
        } catch (error) {
          // Asking again cannot help today, and half a PDF would look finished.
          if (error instanceof LimitReached) { this.papers.stop(); this.said = [`Your PDF was not finished. ${error.message}`]; }
          throw error;
        }
      },
    };
    this.papers = new StudyPapers({ dataDir: this.folder, material: request => this.files.material(request), model: () => model, print: printOne,
      tell: async text => { if (!text.startsWith("Your PDF")) this.said = [...this.said, text].slice(-3); } });
  }

  private async look(jpeg: Buffer): Promise<string> {
    if (this.closed) throw new ModelProviderError("unavailable");
    const { db } = site();
    db.take(this.student, "scans");
    try { return (await askClaude({ student: this.student, system: STUDY_PAGE_PROMPT, messages: [{ role: "user", content: [picture(jpeg), { type: "text", text: "Write out this page." }] }], maxTokens: 8_000, effort: "low" })).text; }
    catch (error) { db.giveBack(this.student, "scans"); throw error; }
  }

  async list(): Promise<{ files: DeskFile[]; reading: number }> {
    const answer = await this.files.answer({ action: "list", subject: "" }) as { subjects?: Array<{ files?: Array<{ file: string; name: string; pages?: number; problem?: string }> }>; stillReading?: number };
    // Without any files the library answers with plain names instead of lists.
    return { files: (answer.subjects ?? []).flatMap(subject => subject.files ?? []).map(({ file, ...rest }) => ({ id: file, ...rest })), reading: this.files.view().waiting };
  }

  async add(name: string, body: ReadableStream<Uint8Array>): Promise<void> {
    const extension = path.extname(name).toLowerCase();
    const photo = extension === ".jpg" || extension === ".jpeg";
    if (!STUDY_TYPES.has(extension) || extension === ".png") throw new BadRequest("Bakshi can read PDF, Word (.docx), PowerPoint (.pptx), photos and text files.", 415);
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

  /** The pages of their own files that fit a question. */
  async pagesAbout(question: string): Promise<string> {
    const answer = await this.files.answer({ action: "search", subject: "", query: question.slice(0, 1_000) }) as { results?: Array<{ name: string; page: number; text: string }> };
    return (answer.results ?? []).map(({ name, page, text }) => `[file ${name} | page ${page}]\n${text}`).join("\n\n");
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
    this.papers.stop();
    await this.empty();
  }
}

export function deskOf(student: string): Desk {
  const { desks } = site();
  let desk = desks.get(student);
  if (!desk) desks.set(student, desk = new Desk(student));
  return desk;
}
