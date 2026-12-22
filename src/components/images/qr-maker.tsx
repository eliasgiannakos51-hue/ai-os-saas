"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Download } from "lucide-react";
import { OPTION } from "@/components/shell/tool-shell";
import {
  QR_CAPACITY,
  QR_DEFAULT_BG,
  QR_DEFAULT_FG,
  contactPayload,
  contrastRatio,
  isInverted,
  normaliseLink,
  qrPng,
  qrSvg,
  wifiPayload,
  type Contact,
  type QrKind,
  type QrLevel,
  type Wifi,
} from "@/lib/images/qr";

/**
 * QR CODE MAKER (2026-12-22, in Image beside Photo, Design and Retouch).
 * Everything is made here, on the device (lib/images/qr.ts); a Wi-Fi
 * password typed in goes into the picture and nowhere else.
 */
const FIELD = "min-h-[44px] w-full rounded-field border border-border bg-background px-3 text-sm text-foreground";

export function QrMaker({ initial }: { initial: string }) {
  const t = useTranslations("dashboard.images.qr");
  const [kind, setKind] = useState<QrKind>("text");
  const [text, setText] = useState(initial);
  const [wifi, setWifi] = useState<Wifi>({ ssid: "", password: "", security: "WPA", hidden: false });
  const [contact, setContact] = useState<Contact>({ name: "", phone: "", email: "", org: "", url: "" });
  const [fg, setFg] = useState(QR_DEFAULT_FG);
  const [bg, setBg] = useState(QR_DEFAULT_BG);
  const [level, setLevel] = useState<QrLevel>("M");
  const [svg, setSvg] = useState("");

  useEffect(() => setText(initial), [initial]);
  // Every key written out, so the message slicer can see which ones this screen needs.
  const kindName: Record<QrKind, string> = { text: t("kinds.text"), wifi: t("kinds.wifi"), contact: t("kinds.contact") };
  const contactName: Record<keyof Contact, string> = { name: t("contact.name"), phone: t("contact.phone"), email: t("contact.email"), org: t("contact.org"), url: t("contact.url") };

  const payload = kind === "wifi" ? (wifi.ssid ? wifiPayload(wifi) : "") : kind === "contact" ? (contact.name ? contactPayload(contact) : "") : normaliseLink(text);
  const bytes = new TextEncoder().encode(payload).length;
  const tooLong = bytes > QR_CAPACITY[level];
  const ratio = contrastRatio(fg, bg);

  useEffect(() => {
    let alive = true;
    if (!payload || tooLong) {
      setSvg("");
      return;
    }
    void qrSvg(payload, fg, bg, level).then((s) => alive && setSvg(s)).catch(() => alive && setSvg(""));
    return () => {
      alive = false;
    };
  }, [payload, fg, bg, level, tooLong]);

  function save(href: string, ext: string) {
    const a = document.createElement("a");
    a.href = href;
    a.download = `qr.${ext}`;
    a.click();
  }

  async function savePng() {
    save(await qrPng(payload, fg, bg, level, 1200), "png");
  }

  function saveSvg() {
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    save(url, "svg");
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="grid gap-4 md:grid-cols-[1fr_320px]" data-testid="qr-maker">
      <div className="flex min-h-[280px] items-center justify-center rounded-card bg-panel p-4">
        {svg ? (
          // The library's own SVG: a path in the two colours chosen, nothing else.
          <div className="w-full max-w-[360px] [&>svg]:h-auto [&>svg]:w-full" role="img" aria-label={t("aria")} data-testid="qr-code" dangerouslySetInnerHTML={{ __html: svg }} />
        ) : (
          <p className="text-sm text-muted">{tooLong ? t("tooLong", { bytes, max: QR_CAPACITY[level] }) : t("empty")}</p>
        )}
      </div>
      <aside className="space-y-3">
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("kind")}>
          {(["text", "wifi", "contact"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`${OPTION} ${kind === k ? "ring-1 ring-foreground" : ""}`} data-testid="qr-kind" data-kind={k}>
              {kindName[k]}
            </button>
          ))}
        </div>
        {kind === "text" ? (
          <label className="block text-xs text-muted">
            {t("text")}
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className={`${FIELD} py-2`} data-testid="qr-text" />
          </label>
        ) : kind === "wifi" ? (
          <div className="space-y-2">
            <label className="block text-xs text-muted">
              {t("wifi.ssid")}
              <input value={wifi.ssid} onChange={(e) => setWifi({ ...wifi, ssid: e.target.value })} className={FIELD} data-testid="qr-ssid" />
            </label>
            <label className="block text-xs text-muted">
              {t("wifi.password")}
              <input value={wifi.password} onChange={(e) => setWifi({ ...wifi, password: e.target.value })} disabled={wifi.security === "nopass"} className={FIELD} autoComplete="off" spellCheck={false} />
            </label>
            <label className="block text-xs text-muted">
              {t("wifi.security")}
              <select value={wifi.security} onChange={(e) => setWifi({ ...wifi, security: e.target.value as Wifi["security"] })} className={FIELD}>
                <option value="WPA">{t("wifi.wpa")}</option>
                <option value="WEP">{t("wifi.wep")}</option>
                <option value="nopass">{t("wifi.open")}</option>
              </select>
            </label>
            <label className="flex min-h-[44px] items-center gap-2 text-xs text-foreground">
              <input type="checkbox" checked={wifi.hidden} onChange={(e) => setWifi({ ...wifi, hidden: e.target.checked })} className="accent-foreground" />
              {t("wifi.hidden")}
            </label>
            <p className="text-[11px] text-muted">{t("wifi.note")}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {(["name", "phone", "email", "org", "url"] as const).map((f) => (
              <label key={f} className="block text-xs text-muted">
                {contactName[f]}
                <input
                  value={contact[f]}
                  onChange={(e) => setContact({ ...contact, [f]: e.target.value })}
                  inputMode={f === "phone" ? "tel" : f === "email" ? "email" : f === "url" ? "url" : "text"}
                  className={FIELD}
                  data-testid={`qr-contact-${f}`}
                />
              </label>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-muted">
            {t("fg")}
            <input type="color" value={fg} onChange={(e) => setFg(e.target.value)} className="block h-11 w-14 cursor-pointer rounded-item border border-border bg-transparent" />
          </label>
          <label className="text-xs text-muted">
            {t("bg")}
            <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} className="block h-11 w-14 cursor-pointer rounded-item border border-border bg-transparent" />
          </label>
          <label className="text-xs text-muted">
            {t("level")}
            <select value={level} onChange={(e) => setLevel(e.target.value as QrLevel)} className={FIELD}>
              <option value="L">{t("levels.L")}</option>
              <option value="M">{t("levels.M")}</option>
              <option value="Q">{t("levels.Q")}</option>
              <option value="H">{t("levels.H")}</option>
            </select>
          </label>
        </div>
        {ratio < 4 ? <p className="text-xs text-foreground" role="status" data-testid="qr-contrast">{t("lowContrast")}</p> : isInverted(fg, bg) ? <p className="text-xs text-foreground" role="status">{t("inverted")}</p> : null}
        <div className="flex flex-wrap gap-1">
          <button type="button" disabled={!svg} onClick={saveSvg} className={OPTION} data-testid="qr-svg">
            <Download className="h-4 w-4" aria-hidden="true" />
            SVG
          </button>
          <button type="button" disabled={!svg} onClick={() => void savePng()} className={OPTION} data-testid="qr-png">
            <Download className="h-4 w-4" aria-hidden="true" />
            PNG
          </button>
        </div>
        <p className="text-[11px] text-muted">{t("note")}</p>
      </aside>
    </div>
  );
}
