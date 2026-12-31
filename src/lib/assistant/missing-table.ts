/** A table whose migration has not been pasted yet: Postgres says 42P01, the database API PGRST205. */
export function isMissingTable(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}
/** The same for a column a later migration adds: Postgres says 42703, the database API PGRST204. */
export function isMissingColumn(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === "42703" || error?.code === "PGRST204";
}
