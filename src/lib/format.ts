import type { LegStatus } from "./public-types";

const numberFormat = new Intl.NumberFormat("en-US");

export function formatMiles(miles: number): string {
  return numberFormat.format(miles);
}

export function statusLabel(status: LegStatus): string {
  if (status === "not-started") return "Not started";
  if (status === "ridden") return "Ridden";
  if (status === "booked") return "Booked";
  return "Planned";
}
