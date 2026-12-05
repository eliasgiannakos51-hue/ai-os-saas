/**
 * WHERE THE IOWORK DESKTOP APP IS DOWNLOADED, while it is a test build.
 *
 * Published by .github/workflows/iowork-desktop.yml as the pre-release
 * "iowork-test" (unsigned, for the owner and the test account only — the
 * screen that links here is behind the "iowork-tool" switch). When the
 * signed app ships (docs/IOWORK-TECH.md), these become its real addresses.
 */
const RELEASE = "https://github.com/eliasgiannakos51-hue/ai-os-saas/releases/download/iowork-test";

export const IOWORK_DOWNLOADS = {
  mac: `${RELEASE}/IOWork-mac.dmg`,
  windows: `${RELEASE}/IOWork-windows-setup.exe`,
} as const;
