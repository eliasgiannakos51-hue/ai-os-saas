import "server-only";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { CREATE_ATTACHMENT_BUCKET } from "@/lib/create-attachment-image";
import { ADMIN_EMAILS } from "@/lib/auth/admin-emails";
import { createNotification } from "@/lib/notifications/store";
import { createResendClient } from "@/lib/resend";
import { senderAddress, senderStatus } from "@/lib/email/resend-config";
import { emailLocaleFor, emailTranslator } from "@/lib/email/email-locale";
import { logApiError } from "@/lib/log-error";
import { MOST_PICTURE_BYTES, type ReportKind } from "@/lib/reports/rules";

/**
 * A REPORT, KEPT AND TOLD (src/app/api/reports). It is kept first: a mail that does not go out loses
 * nothing, because the owner's list is where it is read.
 */
export const notThere = (e: { code?: string } | null): boolean => e?.code === "42P01" || e?.code === "PGRST205";
export type NewReport = { kind: ReportKind; user: User | null; email?: string; reason?: string; body: string; page: string; quoted?: string; picture?: string; device?: string };

export async function keepReport(r: NewReport): Promise<"kept" | "not_ready"> {
  const { error } = await createAdminClient().from("reports").insert({ kind: r.kind, user_id: r.kind === "content" ? null : (r.user?.id ?? null), email: r.kind === "content" ? (r.email ?? "") : "", reason: r.reason ?? "", body: r.body, page: r.page, quoted: r.quoted ?? "", picture: r.picture ?? "", device: (r.device ?? "").slice(0, 200) });
  // A report that was not kept leaves no picture behind it, which nobody could find to delete.
  if (error && r.picture) await dropPicture(r.picture);
  if (notThere(error)) return "not_ready";
  if (error) throw error;
  await tellOwner(r);
  return "kept";
}

/** One line to the owner, with no word of what was written: that is read where it is kept. */
async function tellOwner(r: NewReport): Promise<void> {
  if (ADMIN_EMAILS.length === 0 || senderStatus() === "no_key") return;
  const t = emailTranslator("el"), what = r.kind === "content" ? t("reports.mail.content") : r.kind === "answer" ? t("reports.mail.answer") : t("reports.mail.problem");
  try {
    const { error } = await createResendClient().emails.send({ from: senderAddress(), to: ADMIN_EMAILS, subject: what, text: t("reports.mail.where") });
    if (error) logApiError("reports:tell-owner", error);
  } catch (err) {
    logApiError("reports:tell-owner", err);
  }
}

/** A screenshot drawn anew, so that nothing is kept of the file that came: no place, no name, no second thing hidden in it. */
export async function keepPicture(userId: string, data: string): Promise<string | null> {
  const bytes = Buffer.from(data.replace(/^data:image\/(png|jpeg|webp);base64,/, ""), "base64");
  if (bytes.length === 0 || bytes.length > MOST_PICTURE_BYTES) return null;
  const drawn = await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer().catch(() => null);
  if (!drawn) return null;
  const path = `${userId}/report-${randomUUID()}.jpg`, { error } = await createAdminClient().storage.from(CREATE_ATTACHMENT_BUCKET).upload(path, drawn, { contentType: "image/jpeg" });
  if (error) throw error;
  return path;
}

/** The picture of a report that was not kept, or that is closed: it has done its work. */
export async function dropPicture(path: string): Promise<void> {
  const { error } = await createAdminClient().storage.from(CREATE_ATTACHMENT_BUCKET).remove([path]);
  if (error) logApiError("reports:drop-picture", error);
}

/** The owner's answer goes back: to the bell of an account and to its mail, or to the mail somebody without one left. Says which of the two went out. */
export async function sendReply(r: { user_id: string | null; email: string; body: string }, reply: string): Promise<{ bell: boolean; mail: boolean }> {
  const t = emailTranslator(await emailLocaleFor(r.user_id)), admin = createAdminClient();
  const bell = r.user_id ? Boolean(await createNotification({ userId: r.user_id, source: "reports", title: t("reports.reply.title"), body: reply, url: "/help" })) : false;
  const to = r.user_id ? ((await admin.auth.admin.getUserById(r.user_id)).data?.user?.email ?? "") : r.email;
  if (!to || senderStatus() === "no_key") return { bell, mail: false };
  try {
    const { error } = await createResendClient().emails.send({ from: senderAddress(), to, ...(ADMIN_EMAILS[0] ? { replyTo: ADMIN_EMAILS[0] } : {}), subject: t("reports.reply.title"), text: `${reply}\n\n${t("reports.reply.about")}\n${r.body.slice(0, 500)}` });
    if (error) logApiError("reports:reply", error);
    return { bell, mail: !error };
  } catch (err) {
    logApiError("reports:reply", err);
    return { bell, mail: false };
  }
}
