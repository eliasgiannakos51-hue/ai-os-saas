import "server-only";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { createAdminClient } from "@/lib/supabase/admin";
import { createResendClient } from "@/lib/resend";
import { senderAddress, senderStatus } from "@/lib/email/resend-config";
import { emailTranslator } from "@/lib/email/email-locale";
import { getSiteUrl } from "@/lib/site-url";
import { logApiError } from "@/lib/log-error";
import { whenText, type Booking } from "@/lib/business/desk";
import { cleanProfile } from "@/lib/business/profile";

/** The answer to who asked to come and left an email, in the language they wrote in. What they wrote themselves is not in it: an address that somebody else typed gets no words of theirs. Answers go to the business. */
export async function mailAnswer(userId: string, b: Booking, token: string, language: string): Promise<boolean> {
  if (senderStatus() === "no_key") return false;
  const { data } = await createAdminClient().from("business_profiles").select("profile, card_slug").eq("user_id", userId).maybeSingle(), p = cleanProfile(data?.profile);
  if (!data?.card_slug) return false;
  const locale = (SUPPORTED_LOCALES as readonly string[]).includes(language) ? language : "el", t = emailTranslator(locale), when = whenText(b, locale);
  const subject = t(b.status === "yes" ? "cardDesk.mail.yes" : "cardDesk.mail.no", { name: p.name, when });
  try {
    const { error } = await createResendClient().emails.send({
      from: senderAddress(), to: b.contact, ...(p.email ? { replyTo: p.email } : {}), subject,
      text: [subject, b.reply, [p.address, p.phone].filter(Boolean).join(" · "), `${t("cardDesk.mail.see")} ${getSiteUrl()}/b/${data.card_slug}/r/${token}`, t("cardDesk.mail.why")].filter(Boolean).join("\n\n"),
    });
    if (error) logApiError("card-desk:mail", error, { userId });
    return !error;
  } catch (err) {
    logApiError("card-desk:mail", err, { userId });
    return false;
  }
}
