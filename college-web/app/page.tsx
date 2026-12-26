import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ai, modelOf } from "../lib/model.ts";
import { signedIn } from "../lib/site.ts";
import Study from "./study.tsx";

export default async function Page() {
  const student = signedIn(await headers());
  if (!student) redirect("/login");
  const facts = ai();
  return <Study name={student.name} owner={student.owner} google={facts?.free !== false} search={facts?.search === true} brain={facts && { company: facts.company, model: modelOf(facts) }} />;
}
