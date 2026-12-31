import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { zoneCity } from "@/lib/assistant/zone-coords";
import { readWeather } from "@/lib/assistant/weather";

export const dynamic = "force-dynamic";

/**
 * THE WEATHER WHERE THE PERSON'S CLOCK IS. The browser sends its time zone;
 * the city is looked up here, so nothing the caller writes becomes part of an
 * address. One answer per city is kept for half an hour, as the service asks.
 * No weather is `weather: null`, and the screen leaves it out.
 */
const KEEP_SECONDS = 1800;

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  const place = zoneCity(new URL(request.url).searchParams.get("tz") ?? "");
  if (!place) return NextResponse.json({ ok: true, city: null, weather: null });
  try {
    const res = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${place.lat}&lon=${place.lon}`, {
      headers: { "User-Agent": "ionexa.ai github.com/eliasgiannakos51-hue/ai-os-saas" },
      next: { revalidate: KEEP_SECONDS },
      signal: AbortSignal.timeout(6000),
    });
    const weather = res.ok ? readWeather(await res.json().catch(() => null)) : null;
    return NextResponse.json({ ok: true, city: place.city, weather });
  } catch (err) {
    logApiError("/api/assistant/weather", err);
    return NextResponse.json({ ok: true, city: place.city, weather: null });
  }
}
