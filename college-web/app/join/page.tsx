import { ai } from "../../lib/model.ts";
import AccountForm from "../account-form.tsx";

// Without finished settings the strictest notice is shown, so nobody agrees to less than what happens.
export default function Page() { return <AccountForm mode="join" company={ai()?.company ?? "Google"} free={ai()?.free !== false} />; }
