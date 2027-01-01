import type { ProposedAction } from "@/lib/meetings/meeting-analysis";

/** A meeting, its actions and what was asked about it, as the page reads them: both screens of Meetings draw these. */
export type MeetingRow = {
  id: string;
  title: string;
  language: string | null;
  transcript: string;
  summary: string | null;
  proposed_actions: ProposedAction[] | null;
  duration_seconds: number;
  credits_charged: number;
  analysis_error: string | null;
  analysed_at: string | null;
  created_at: string;
};

export type KeptAction = {
  id: string;
  meeting_id: string;
  who: string | null;
  what: string;
  when_text: string | null;
  due_date: string | null;
  done: boolean;
  source_index: number | null;
  created_at: string;
  /** The person's own pick of when to be reminded (Κομμάτι 4, "Remind
   *  me") — never parsed from when_text, unlike due_date's own promise. */
  remind_at: string | null;
  /** Set once api/cron/meeting-action-reminders has sent it. */
  reminded_at: string | null;
};

/** Κομμάτι 6: one question asked about one meeting, and its answer —
 *  written once by api/meetings/[id]/ask and never edited, same shape as
 *  data_analysis_questions. */
export type MeetingQuestion = {
  id: string;
  meeting_id: string;
  question: string;
  answer: string | null;
  created_at: string;
};
