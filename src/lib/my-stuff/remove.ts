import type { MyStuffKind } from "@/lib/my-stuff/sources";

/**
 * HOW EACH THING OF MY STUFF IS DELETED, by the road its own tool has (2027-01-02). A route where deleting also takes files out of the
 * storage or answers for something else; the row itself where the tool's own list has always done that, under row
 * level security. Until this day a site, a whiteboard, a sheet or an analysis could be made and never deleted: the
 * screens that had the button were replaced one by one, and nobody asked for it again.
 *
 * Every kind is here: a new one that is not named does not compile, and scripts/tests/stuff-remove.test.mjs
 * asks that every route exists and answers DELETE.
 */
export type Road = { route: (id: string) => string } | { table: string };
const at = (path: string): Road => ({ route: (id) => `/api/${path}/${encodeURIComponent(id)}` });

export const ROADS: Record<MyStuffKind, Road> = {
  // Its pages, its versions and its public address go with it (on delete cascade).
  site: { table: "user_websites" },
  slides: { table: "ai_presentations" },
  posts: { table: "generated_posts" },
  document: at("documents"),
  research: at("research"),
  analysis: { table: "data_analyses" },
  file: at("files"),
  chat: at("conversations"),
  coding: at("coding/sessions"),
  finance: { table: "finance_entries" },
  sales: { table: "leads" },
  trading: { table: "trades" },
  images: at("images"),
  meetings: at("meetings"),
  apps: at("apps"),
  video: at("footage"),
  films: at("footage"),
  avatars: at("footage"),
  audio: at("speech"),
  translation: at("translate"),
  games: at("games"),
  sheets: at("sheets"),
  whiteboard: at("canvases"),
  dashboards: at("canvases"),
};
