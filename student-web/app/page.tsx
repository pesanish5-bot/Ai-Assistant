import { headers } from "next/headers";
import { previewRejection } from "../lib/preview.ts";
import TutorChat from "./tutor-chat.tsx";

export default async function Page() {
  if (await previewRejection(await headers())) return <main>Preview sign-in is required.</main>;
  return <TutorChat />;
}
