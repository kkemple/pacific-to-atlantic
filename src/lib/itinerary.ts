import { bike, fuelForRide, nights, type NightStop } from "../data/plan";
import { formatMiles, planLabel, progressLabel } from "./format";
import { formatCents } from "./range";
import type { PlanState, PublicViewLeg, RideProgress } from "./public-types";

export type DayPlan = {
  id: string;
  from: string;
  through: string;
  dateLabel: string;
  dateStart: string;
  dateEnd: string | null;
  town: string;
  route: string;
  milesLabel: string | null;
  hotel: string;
  hotelUrl: string;
  parking: string;
  plan: PlanState | null;
  planText: string | null;
  progress: RideProgress | null;
  progressText: string | null;
  stayText: string | null;
  workWeek: boolean;
  note: string;
  fuelLabel: string | null;
  fuelStops: number | null;
};

export type TripMoment = {
  phase: "before" | "tonight" | "home";
  kicker: string;
  headline: string;
  detail: string;
  riddenMiles: number;
  plannedMiles: number;
};

export function calendarDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function nightsInStay(from: string, through: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${through}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000) + 1;
}

export function totalNights(stays: { from: string; through: string }[]): number {
  return stays.reduce((sum, stay) => sum + nightsInStay(stay.from, stay.through), 0);
}

export function dayPlans(legs: PublicViewLeg[]): DayPlan[] {
  const byId = new Map(legs.map((leg) => [leg.id, leg]));
  return nights.map((night) => dayPlan(night, byId));
}

export function tripMoment(now: Date, plans: DayPlan[], legs: PublicViewLeg[], plannedMiles: number): TripMoment {
  const today = calendarDate(now);
  const riddenMiles = legs.reduce((sum, leg) => sum + (leg.progress === "ridden" ? (leg.miles ?? 0) : 0), 0);
  const base = { riddenMiles, plannedMiles };
  const tonight = plans.find((plan) => today >= plan.from && today <= plan.through);
  if (tonight) {
    return {
      ...base,
      phase: "tonight",
      kicker: tonight.workWeek ? "This week" : "Tonight",
      headline: tonight.town,
      detail: `${tonight.hotel}. ${tonight.dateLabel}.`,
    };
  }
  const first = plans[0];
  if (first && today < first.from) {
    return {
      ...base,
      phase: "before",
      kicker: "Next",
      headline: first.town,
      detail: `${first.dateLabel}. ${first.hotel}.`,
    };
  }
  const last = plans[plans.length - 1];
  return {
    ...base,
    phase: "home",
    kicker: "Home",
    headline: last?.town ?? "Home",
    detail: last ? `${last.dateLabel}.` : "",
  };
}

function dayPlan(night: NightStop, legs: Map<string, PublicViewLeg>): DayPlan {
  const stay = legs.get(night.legId) ?? null;
  const ride = night.rideId ? legs.get(night.rideId) ?? null : null;
  const shown = ride ?? stay;
  const fuel = night.rideId ? fuelForRide(night.rideId) : null;
  const miles = fuel?.miles ?? shown?.miles ?? null;
  const workWeek = Boolean(stay?.workWeek) || night.from !== night.through;
  const separateStay = stay !== null && ride !== null && stay.id !== ride.id;
  const plan = shown?.plan ?? null;
  const progress = shown?.progress ?? null;
  const planText = plan ? planLabel(plan) : null;
  const progressText = progress ? progressLabel(progress) : null;
  const stayText = separateStay && stay ? progressLabel(stay.progress) : null;
  const stayPlanText = separateStay && stay ? planLabel(stay.plan) : null;
  const span = night.from !== night.through;
  return {
    id: night.legId,
    from: night.from,
    through: night.through,
    dateLabel: span ? `${shortDate(night.from)} – ${shortDate(night.through)}` : shortDate(night.from),
    dateStart: shortDate(night.from),
    dateEnd: span ? shortDate(night.through) : null,
    town: night.town,
    route: shown?.title ?? night.town,
    milesLabel: miles === null ? null : `${formatMiles(miles)} mi`,
    hotel: night.hotel,
    hotelUrl: night.url,
    parking: night.parking,
    plan,
    planText,
    progress,
    progressText,
    stayText,
    workWeek,
    note: dayNote(
      workWeek,
      shown?.title,
      notes(ride?.roadNote, stay?.roadNote),
      rangeNote(fuel),
      stayPlanText,
      stayText,
      planText,
      progressText,
    ),
    fuelLabel: fuelLabel(fuel),
    fuelStops: fuel ? fuel.stops : null,
  };
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function shortDate(iso: string): string {
  const parts = iso.split("-").map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  const name = month ? SHORT_MONTHS[month - 1] : undefined;
  if (!name || !year || !day || !month) return iso;
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
  return `${weekday}, ${name} ${day}`;
}

function dayNote(
  workWeek: boolean,
  rideTitle: string | undefined,
  road: string,
  range: string | null,
  stayPlanText: string | null,
  stayText: string | null,
  planText: string | null,
  progressText: string | null,
): string {
  const parts: string[] = [];
  if (workWeek && rideTitle) parts.push(rideTitle + ".");
  if (road) parts.push(road);
  if (range) parts.push(range);
  if (stayText && (stayPlanText !== planText || stayText !== progressText)) {
    parts.push(`Work stop ${stayPlanText ? `${stayPlanText}, ` : ""}${stayText}.`);
  }
  return parts.join(" ");
}

function notes(rideNote: string | undefined, stayNote: string | undefined): string {
  const first = rideNote?.trim() ?? "";
  const second = stayNote?.trim() ?? "";
  if (!first) return second;
  if (!second || second === first) return first;
  return `${first} ${second}`;
}

function fuelLabel(fuel: ReturnType<typeof fuelForRide>): string | null {
  if (!fuel) return null;
  const stops = fuel.stops === 1 ? "1 stop" : `${fuel.stops} stops`;
  return `${fuel.gallons.toFixed(1)} gal / ${formatCents(fuel.costCents)} / ${stops}`;
}

function rangeNote(fuel: ReturnType<typeof fuelForRide>): string | null {
  if (!fuel) return null;
  return fuel.overRange ? `Past the ${bike.safeRangeMiles}-mile safe range.` : "Inside the safe range.";
}
