function databaseErrorCode(error: unknown): string | undefined {
  let current = error;
  for (let depth = 0; depth < 5; depth += 1) {
    if (typeof current !== "object" || current === null) return undefined;
    if ("code" in current && typeof current.code === "string") return current.code;
    current = "cause" in current ? current.cause : undefined;
  }
  return undefined;
}

export function databaseFailure(error: unknown, subject: string) {
  const code = databaseErrorCode(error);
  if (["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND"].includes(code ?? "")) {
    return {
      error: `${subject} database is unreachable. Start the configured PostgreSQL service or correct DATABASE_URL.`,
      status: 503,
    };
  }
  if (code === "42P01" || code === "42703" || code === "42804" || code === "23503") {
    return {
      error: `${subject} database schema is out of date. Run \`pnpm --filter @workspace/db push\` and retry.`,
      status: 503,
    };
  }
  return { error: `${subject} is temporarily unavailable. Check server logs for the database error.`, status: 500 };
}
