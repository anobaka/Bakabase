/**
 * Extracts a human-readable error message from Error, Fetch Response, or API payload
 * so the UI never displays "[object Response]".
 */
export async function extractErrorMessage(failure: unknown, fallback: string): Promise<string> {
  if (failure instanceof Error) {
    return failure.message || fallback;
  }
  if (typeof Response !== "undefined" && failure instanceof Response) {
    try {
      const cloned = failure.clone();
      const text = await cloned.text();

      if (text) {
        try {
          const parsed = JSON.parse(text) as { message?: string; error?: string; title?: string };
          const msg = parsed.message || parsed.error || parsed.title;

          if (msg) return msg;
        } catch {
          return text;
        }
      }
    } catch {
      // Fall through to status text
    }

    return failure.statusText || `HTTP ${failure.status}`;
  }
  if (typeof failure === "object" && failure !== null) {
    const record = failure as { message?: unknown; error?: unknown };

    if (typeof record.message === "string" && record.message) return record.message;
    if (typeof record.error === "string" && record.error) return record.error;
  }
  if (typeof failure === "string" && failure) {
    return failure;
  }

  return fallback;
}
