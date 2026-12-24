import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { signedIn } from "../../lib/site.ts";
import Admin from "./admin.tsx";

export default async function Page() {
  if (!signedIn(await headers())?.owner) redirect("/");
  return <Admin />;
}
