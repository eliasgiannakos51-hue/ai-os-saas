"use client";

import { useTranslations } from "next-intl";
import { ALL_TOOLS, type AllToolsNameKey } from "@/lib/nav/all-tools";
import type { MyStuffKind } from "@/lib/my-stuff/sources";

/** The tool each thing was made with, by the name it has on its square; a file was brought, and a conversation is the Chat's. */
export const MADE_WITH: Record<Exclude<MyStuffKind, "file" | "chat">, AllToolsNameKey> = {
  site: "site", slides: "slides", posts: "posts", document: "document", research: "research", analysis: "analyze", coding: "coding", finance: "finances", sales: "sales", trading: "trading",
  images: "image", meetings: "meetings", apps: "apps", video: "video", films: "films", avatars: "avatars", audio: "audio", translation: "translate", games: "games", sheets: "sheets", whiteboard: "whiteboard", dashboards: "dashboards",
};
/** Whether a tool can be opened today: nothing is sent to one that says «Coming soon». */
export const openToday = (name: AllToolsNameKey): boolean => ALL_TOOLS.find((tool) => tool.name === name)?.ready === true;

/** A kind in the person's words: the name of the tool that made it. */
export function useMadeWith(): (kind: MyStuffKind) => string {
  const t = useTranslations("dashboard.stuff"), tNames = useTranslations("dashboard.tools.names");
  return (kind) => (kind === "file" ? t("uploaded") : kind === "chat" ? t("chat") : tNames(MADE_WITH[kind]));
}
