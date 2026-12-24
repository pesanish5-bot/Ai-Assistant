import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { signedIn } from "../lib/site.ts";
import Study from "./study.tsx";

export default async function Page() {
  const student = signedIn(await headers());
  if (!student) redirect("/login");
  return <Study name={student.name} owner={student.owner} />;
}
