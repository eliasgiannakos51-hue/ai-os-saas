/** One row of code_sessions as both Coding screens list it (src/app/dashboard/coding/page.tsx reads it). */
export type CodeSession = {
  id: string;
  operation: string;
  title: string;
  input: string;
  language: string | null;
  targetLanguage: string | null;
  output: string | null;
  status: string;
  source: string;
  createdAt: string;
  updatedAt: string;
};
