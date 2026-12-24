/** One way to talk to the server: the answer, or an error that can be shown as it is. */
export async function call<T>(path: string, options: { method?: "GET" | "POST" | "DELETE"; body?: unknown } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { method: options.method ?? "GET", cache: "no-store", ...(options.body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.body) }) });
  } catch { throw new Error("You seem to be offline. Check your internet and try again."); }
  return result<T>(response);
}

export async function result<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (response.status === 401 && !/^\/(?:login|join)/.test(location.pathname)) location.assign("/login");
  if (!response.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
  return data;
}

export const said = (error: unknown) => error instanceof Error ? error.message : "Something went wrong. Please try again.";
