/**
 * QR CODES (2026-12-22): a link, a text, a Wi-Fi network or a contact
 * card as a QR code, made on the device (npm qrcode, MIT) and downloaded
 * as SVG or PNG. Drawn by components/images/qr-maker.tsx. A Wi-Fi password
 * goes into the person's own picture and nowhere else: nothing is sent.
 *
 * Pure and client-safe; scripts/tests/image-qr.test.mjs runs it and
 * decodes what it makes.
 */

export type QrKind = "text" | "wifi" | "contact";
export type Wifi = { ssid: string; password: string; security: "WPA" | "WEP" | "nopass"; hidden: boolean };
export type Contact = { name: string; phone: string; email: string; org: string; url: string };

/** The Wi-Fi format phones read («WIFI:T:WPA;S:…;P:…;;»), with \ ; , : and " escaped as it requires. */
export function wifiPayload(w: Wifi): string {
  const esc = (s: string) => s.replace(/([\\;,:"])/g, "\\$1");
  const parts = [`T:${w.security}`, `S:${esc(w.ssid)}`];
  if (w.security !== "nopass") parts.push(`P:${esc(w.password)}`);
  if (w.hidden) parts.push("H:true");
  return `WIFI:${parts.join(";")};;`;
}

/** A vCard 3.0 contact; a field left empty is left out. */
export function contactPayload(c: Contact): string {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${esc(c.name)}`];
  if (c.org) lines.push(`ORG:${esc(c.org)}`);
  if (c.phone) lines.push(`TEL;TYPE=CELL:${c.phone.replace(/[^\d+]/g, "")}`);
  if (c.email) lines.push(`EMAIL:${esc(c.email)}`);
  if (c.url) lines.push(`URL:${esc(c.url)}`);
  lines.push("END:VCARD");
  return lines.join("\r\n");
}

/** A link typed without its scheme («ionexa.gr/menu») gets https://, so a phone opens it instead of searching for it. */
export function normaliseLink(text: string): string {
  const t = text.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return t;
  if (/^(www\.)?[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+(\/\S*)?$/u.test(t)) return `https://${t}`;
  return t;
}

/** WCAG contrast ratio of two #rrggbb colours: under 4 a phone may not read the code. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** A dark code on a light ground scans everywhere; the reverse fails on many phone cameras. */
export function isInverted(fg: string, bg: string): boolean {
  const l = (hex: string) => [1, 3, 5].reduce((s, i) => s + parseInt(hex.slice(i, i + 2), 16), 0);
  return l(fg) > l(bg);
}

/** The most a QR code holds at the chosen error correction, in bytes (version 40, byte mode). */
export const QR_CAPACITY = { L: 2953, M: 2331, Q: 1663, H: 1273 } as const;
export type QrLevel = keyof typeof QR_CAPACITY;

export async function qrSvg(payload: string, fg: string, bg: string, level: QrLevel): Promise<string> {
  const QR = await import("qrcode");
  return QR.toString(payload, { type: "svg", errorCorrectionLevel: level, margin: 4, color: { dark: fg, light: bg } });
}

export async function qrPng(payload: string, fg: string, bg: string, level: QrLevel, size: number): Promise<string> {
  const QR = await import("qrcode");
  return QR.toDataURL(payload, { errorCorrectionLevel: level, margin: 4, width: size, color: { dark: fg, light: bg } });
}

/** The code's own colours (a printed picture, not the theme): near-black on white scans best. */
export const QR_DEFAULT_FG = "#111111";
export const QR_DEFAULT_BG = "#ffffff";
