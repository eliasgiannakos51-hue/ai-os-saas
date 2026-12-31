/**
 * THE WEATHER, FROM THE NORWEGIAN METEOROLOGICAL INSTITUTE'S OPEN FORECAST
 * (api.met.no, CC BY 4.0 — the credit is on the screen, in the weather's own
 * tooltip). One city per time zone (./zone-coords.ts).
 *
 * Its symbol codes are "partlycloudy_night", "lightrainshowers_day", and so
 * on; the screen has six pictures, so they are read by what they say.
 * Pure: scripts/tests/assistant-day.test.mjs runs it.
 */
export const SKIES = ["clear", "partly", "cloudy", "rain", "snow", "storm", "fog"] as const;
export type Sky = (typeof SKIES)[number];
export type Weather = { temp: number; sky: Sky; night: boolean };

export function skyOf(symbol: string): Sky {
  if (/thunder/.test(symbol)) return "storm";
  if (/snow|sleet/.test(symbol)) return "snow";
  if (/rain/.test(symbol)) return "rain";
  if (/fog/.test(symbol)) return "fog";
  if (/^(clearsky|fair)/.test(symbol)) return "clear";
  return /^partlycloudy/.test(symbol) ? "partly" : "cloudy";
}

/** The forecast's first hour, or null when it is not in the shape the service documents. */
export function readWeather(body: unknown): Weather | null {
  const first = (body as { properties?: { timeseries?: { data?: Record<string, unknown> }[] } } | null)?.properties?.timeseries?.[0]?.data as
    | { instant?: { details?: { air_temperature?: unknown } }; next_1_hours?: { summary?: { symbol_code?: unknown } }; next_6_hours?: { summary?: { symbol_code?: unknown } } }
    | undefined;
  const temp = first?.instant?.details?.air_temperature;
  const symbol = first?.next_1_hours?.summary?.symbol_code ?? first?.next_6_hours?.summary?.symbol_code;
  if (typeof temp !== "number" || !Number.isFinite(temp) || typeof symbol !== "string") return null;
  return { temp: Math.round(temp), sky: skyOf(symbol), night: /_night$|_polartwilight$/.test(symbol) };
}

/** The Greek names of the cities Greek speakers are most likely in; any other city keeps its own. */
const GREEK: Record<string, string> = { Athens: "Αθήνα", Nicosia: "Λευκωσία", London: "Λονδίνο", Paris: "Παρίσι", Berlin: "Βερολίνο", Rome: "Ρώμη", Madrid: "Μαδρίτη", Brussels: "Βρυξέλλες", Amsterdam: "Άμστερνταμ", Vienna: "Βιέννη", Istanbul: "Κωνσταντινούπολη", Sofia: "Σόφια", "New York": "Νέα Υόρκη", Sydney: "Σίδνεϊ", Melbourne: "Μελβούρνη", Toronto: "Τορόντο" };
export function cityName(city: string, locale: string): string {
  return locale === "el" ? GREEK[city] ?? city : city;
}
