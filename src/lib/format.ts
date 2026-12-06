import type { PlanState, RideProgress } from "./public-types";

const numberFormat = new Intl.NumberFormat("en-US");

export function formatMiles(miles: number): string {
  return numberFormat.format(miles);
}

export function planLabel(plan: PlanState): string {
  if (plan === "locked") return "Locked";
  return "Draft";
}

export function progressLabel(progress: RideProgress): string {
  if (progress === "ridden") return "Ridden";
  return "Not started";
}
