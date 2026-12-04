import {
  bike,
  formatNightSpan,
  fuelForRide,
  nights,
  type NightStop,
} from "../data/plan";
import { formatMiles, statusLabel } from "./format";
import { formatCents } from "./range";
import type { LegStatus, PublicViewLeg } from "./public-types";

export type DayPlan = {
  id: string;
  from: string;
  through: string;
  dateLabel: string;
  town: string;
  route: string;
  milesLabel: string | null;
  hotel: string;
  hotelUrl: string;
  parking: string;
  status: LegStatus | null;
  statusText: string | null;
  stayText: string | null;
  workWeek: boolean;
  roadNote: string;
  fuelText: string | null;
};

export type TripMoment = {
  phase: "before" | "tonight" | "home";
  kicker: string;
  headline: string;
  detail: string;
  riddenMiles: number;
  plannedMiles: number;
};

export function progressLine(input: {
  riddenMiles: number;
  enteredMiles: number;
  plannedMiles: number;
  bookedOrDone: number;
  rideCount: number;
  workCount: number;
  planningPercent: number;
}): string {
  const miles =
    input.enteredMiles === input.plannedMiles
      ? `${formatMiles(input.riddenMiles)} of ${formatMiles(input.plannedMiles)} miles ridden.`
      : `${formatMiles(input.riddenMiles)} miles ridden. ${formatMiles(input.enteredMiles)} entered of ${formatMiles(input.plannedMiles)} planned.`;
  return `${miles} ${input.bookedOrDone} of ${input.rideCount} rides booked or ridden. ${input.workCount} work stops. Planning published ${input.planningPercent}%.`;
}

export function calendarDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function dayPlans(legs: PublicViewLeg[]): DayPlan[] {
  const byId = new Map(legs.map((leg) => [leg.id, leg]));
  return nights.map((night) => dayPlan(night, byId));
}

export function tripMoment(now: Date, plans: DayPlan[], legs: PublicViewLeg[], plannedMiles: number): TripMoment {
  const today = calendarDate(now);
  const riddenMiles = legs.reduce((sum, leg) => sum + (leg.status === "ridden" ? (leg.miles ?? 0) : 0), 0);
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
  return {
    id: night.legId,
    from: night.from,
    through: night.through,
    dateLabel: formatNightSpan(night.from, night.through),
    town: night.town,
    route: shown?.title ?? night.town,
    milesLabel: miles === null ? null : `${formatMiles(miles)} mi`,
    hotel: night.hotel,
    hotelUrl: night.url,
    parking: night.parking,
    status: shown?.status ?? null,
    statusText: shown ? statusLabel(shown.status) : null,
    stayText: separateStay && stay ? statusLabel(stay.status) : null,
    workWeek,
    roadNote: notes(ride?.roadNote, stay?.roadNote),
    fuelText: fuelText(fuel),
  };
}

function notes(rideNote: string | undefined, stayNote: string | undefined): string {
  const first = rideNote?.trim() ?? "";
  const second = stayNote?.trim() ?? "";
  if (!first) return second;
  if (!second || second === first) return first;
  return `${first} ${second}`;
}

function fuelText(fuel: ReturnType<typeof fuelForRide>): string | null {
  if (!fuel) return null;
  const range = fuel.overRange
    ? `${fuel.stops} fuel ${fuel.stops === 1 ? "stop" : "stops"}, past the ${bike.safeRangeMiles}-mile safe range`
    : "inside the safe range";
  return `${fuel.gallons.toFixed(1)} gal · ${formatCents(fuel.costCents)} · ${range}`;
}
