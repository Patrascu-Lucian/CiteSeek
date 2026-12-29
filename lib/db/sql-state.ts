/** Postgres's own code, on the cause of what Drizzle throws. The part of a failed
 * query that can be logged: Drizzle's message quotes every parameter. */
export function sqlStateOf(error: unknown): string | null {
  for (let at: unknown = error; at; at = (at as { cause?: unknown }).cause) {
    const { code } = at as { code?: unknown };
    if (typeof code === "string") return code;
  }

  return null;
}
