import type { Metadata } from "next";
import { headers } from "next/headers";
import { ai, modelOf } from "../lib/model.ts";
import { signedIn } from "../lib/site.ts";
import Landing from "./landing.tsx";
import Study from "./study.tsx";

/** What WhatsApp and others show for the link. */
export const metadata: Metadata = { title: "Bakshi", description: "An AI with a heart: it wants you to need it less. Invite-only for now.", openGraph: { title: "Bakshi", description: "An AI with a heart: it wants you to need it less. Invite-only for now." } };

export default async function Page() {
  const student = signedIn(await headers());
  if (!student) return <Landing />;
  const facts = ai();
  return <Study name={student.name} owner={student.owner} google={facts?.free !== false} search={facts?.search === true} brain={facts && { company: facts.company, model: modelOf(facts) }} />;
}
