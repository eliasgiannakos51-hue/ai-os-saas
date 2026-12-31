/** A table whose migration has not been pasted yet: Postgres says 42P01, the database API PGRST205. */
export function isMissingTable(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}
