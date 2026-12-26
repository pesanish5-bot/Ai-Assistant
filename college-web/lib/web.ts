import { createWebFetchTool } from "../../core/integrations/web.ts";

/** The PC's own page reader: only public https pages, never an address inside the server's network, no scripts, no sign-in. */
const tool = createWebFetchTool();
/** It never looks at its second argument, the PC's own request. */
const open = (input: { url: string }): Promise<WebPage> => tool.execute(input, undefined as never);
const PROBLEMS: ReadonlyArray<[RegExp, string]> = [
  [/timed out/, "it took too long to answer"],
  [/HTTP 40[134]/, "it isn't there, or needs a sign-in"],
  [/text-like/, "it is a file, not a page. Download it and add it under Files"],
  [/Private|private|Localhost|port|credentials/, "that address isn't a public website"],
];

export interface WebPage { url: string; title: string; text: string }

/** The first web address in a question. */
export function linkIn(question: string): string | undefined {
  const found = /\bhttps?:\/\/[^\s<>"'`]+/i.exec(question)?.[0];
  return found?.replace(/[.,;:!?)\]}।]+$/, "").replace(/^http:/i, "https:");
}

/** The words of a page, or why there are none. */
export async function readPage(url: string, read = open): Promise<WebPage | { problem: string }> {
  if (/^https:\/\/(?:(?:www|m)\.)?(?:youtube\.com|youtu\.be)\//i.test(url)) return { problem: "I can't watch videos here. Copy the video's transcript into the chat, and I explain it" };
  try {
    const { url: address, title, text } = await read({ url });
    return text.length < 200 ? { problem: "it shows its text only inside a browser, so I see an empty page" } : { url: address, title, text };
  } catch (error) {
    return { problem: PROBLEMS.find(([pattern]) => pattern.test(String(error)))?.[1] ?? "it didn't open" };
  }
}
