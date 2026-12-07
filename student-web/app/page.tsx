import { headers } from "next/headers";
import { previewAllowed } from "../lib/preview.ts";
import TutorChat from "./tutor-chat.tsx";

export default async function Page() {
  if (!previewAllowed(await headers())) return <main>Owner preview access is required.</main>;
  return <TutorChat />;
}
