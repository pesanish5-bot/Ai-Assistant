import { headers } from "next/headers";
import { signedIn } from "../../lib/site.ts";
import Landing from "../landing.tsx";

/** The public page, also for someone who is signed in. */
export default async function Page() { return <Landing inside={!!signedIn(await headers())} />; }
