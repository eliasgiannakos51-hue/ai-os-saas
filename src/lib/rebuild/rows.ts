/** An app as the page reads it (rebuild_projects): both screens of Rebuild draw these. */
export type RebuildRow = {
  id: string;
  title: string;
  plan: unknown;
  reference: { url?: string; host?: string; rendered?: string } | null;
  html: string | null;
  versions: unknown;
  locale: string;
  has_app_phase: boolean;
  app_definition: unknown;
  subdomain: string | null;
  is_active: boolean;
  published_at: string | null;
  updated_at: string;
};
