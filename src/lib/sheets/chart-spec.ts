/**
 * A CHART INSIDE THE FILE (2026-12-18, the owner's list: «Excel: γραφήματα»).
 * A real Excel chart (DrawingML), drawn from cell ranges — so it follows the
 * cells when they change — with the values it shows today cached beside the
 * ranges, so a viewer that does not recalculate still draws it.
 * Ranges are on this sheet («A2:A13») or name another («Δεδομένα!B2:B13»).
 */
export type ChartSpec = {
  kind: "column" | "bar" | "line" | "pie";
  title: string;
  categories: string;
  series: { name: string; values: string }[];
  /** Top-left cell the chart sits at; beside the table when not given. */
  at?: string;
};
export const CHART_KINDS = ["column", "bar", "line", "pie"] as const;
export const MAX_CHARTS = 4;
export const MAX_SERIES = 6;
