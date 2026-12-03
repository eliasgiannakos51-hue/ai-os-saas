// PILOT MOVED INTO IOWORK, KEPT SO NOBODY GETS A 404 (the owner,
// 2026-12-03: «βγάλε το τετραγωνάκι του pilot, κράτα του iowork»). The same
// screen, components/pilot/pilot-shell.tsx, is drawn by
// src/app/dashboard/iowork/page.tsx.
//
// proxy.ts answers this address first (lib/nav/early-redirects.ts
// PERMANENT_MOVES); this page is the fallback, the same shape as
// app/dashboard/memory/page.tsx.
import { permanentRedirect } from "next/navigation";
import { PERMANENT_MOVES } from "@/lib/nav/early-redirects";

export default function PilotMoved(): never {
  permanentRedirect(PERMANENT_MOVES["/dashboard/pilot"]);
}
