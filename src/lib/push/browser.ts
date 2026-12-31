/**
 * TURNING PUSH ON FOR THIS BROWSER, in one place: the account's settings
 * (components/settings/push-notification-settings.tsx) and the Assistant
 * (components/assistant/use-ring.ts) both start here, so the two can never ask
 * the browser in different ways. The subscription is stored by
 * api/push/subscribe, which checks it again.
 */

/** Can this browser get a push from us at all? Notification is ABSENT on iOS
 *  Safari outside an installed app, and asking it for permission there is a
 *  ReferenceError, not a refusal. */
export function pushPossible(vapidPublicKey: string | null): vapidPublicKey is string {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && typeof Notification !== "undefined" && Boolean(vapidPublicKey);
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  // VAPID keys are published base64url; PushManager wants raw bytes.
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(normalized);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/** Is this browser already subscribed? */
export async function pushIsOn(): Promise<boolean> {
  if (Notification.permission !== "granted") return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return Boolean(await reg?.pushManager.getSubscription());
}

export type PushTurnedOn = { state: "on"; subscription: PushSubscription } | { state: "blocked" } | { state: "failed" };

/** Asks the person, subscribes, and stores it. Has to run from a press. */
export async function turnOnPush(vapidPublicKey: string): Promise<PushTurnedOn> {
  if ((await Notification.requestPermission()) !== "granted") return { state: "blocked" };
  const reg = await navigator.serviceWorker.ready;
  const subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource });
  const res = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(subscription.toJSON()) });
  return res.ok ? { state: "on", subscription } : { state: "failed" };
}
