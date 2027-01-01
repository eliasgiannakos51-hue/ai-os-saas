/**
 * HOW AN APP LOOKS (docs/design/approved/09-Apps.png), behind the switch "apps-stage": six
 * looks of its own, none of them this product's, so that a shop's app is the shop's. The
 * plan picks the one that suits the business and a press changes it; an app made before has
 * none and is drawn as it always was.
 *
 * Every ink is read on its paper at 4.5 to 1 or more: scripts/tests/apps-stage.test.mjs counts it.
 */
export const APP_LOOKS = {
  warm: { paper: "#fff7f0", card: "#ffffff", ink: "#2b2118", soft: "#7a6653", line: "#e8d9ca", accent: "#a85a24", onAccent: "#ffffff" },
  sea: { paper: "#f1f8fb", card: "#ffffff", ink: "#10303d", soft: "#4f6f7c", line: "#cfe2ea", accent: "#14708f", onAccent: "#ffffff" },
  forest: { paper: "#f3f8f2", card: "#ffffff", ink: "#1a2e1e", soft: "#56705b", line: "#d3e3d3", accent: "#2f7040", onAccent: "#ffffff" },
  rose: { paper: "#fdf4f6", card: "#ffffff", ink: "#3a1a24", soft: "#835863", line: "#f0d6dd", accent: "#ad3157", onAccent: "#ffffff" },
  night: { paper: "#12141c", card: "#1c1f2b", ink: "#f2f3f7", soft: "#a3a8b8", line: "#343949", accent: "#f0b45a", onAccent: "#1b1408" },
  plain: { paper: "#ffffff", card: "#f6f6f7", ink: "#17181c", soft: "#62656f", line: "#dcdde2", accent: "#17181c", onAccent: "#ffffff" },
} as const;
export type AppLook = keyof typeof APP_LOOKS;
export const APP_LOOK_IDS = Object.keys(APP_LOOKS) as AppLook[];
export const isAppLook = (v: unknown): v is AppLook => typeof v === "string" && Object.prototype.hasOwnProperty.call(APP_LOOKS, v);
