import type { FallbackStatus, LegStatus, PublicLeg, PublicTrip, PublicView } from "./public-types";

const HOUR_MS = 3_600_000;

/**
 * Delay is off at 0: ridden status and log entries are public as soon as they are saved.
 * A positive delay holds them until that many hours after the save time.
 */
export function isReleased(savedAt: string | null, delayHours: number, now: Date): boolean {
  if (!Number.isFinite(delayHours) || delayHours <= 0) return true;
  if (!savedAt) return false;
  const saved = Date.parse(savedAt);
  if (Number.isNaN(saved)) return false;
  return now.getTime() >= saved + delayHours * HOUR_MS;
}

export function displayStatus(
  leg: Pick<PublicLeg, "status" | "fallbackStatus" | "riddenSavedAt">,
  delayHours: number,
  now: Date,
): LegStatus {
  if (leg.status !== "ridden") return leg.status;
  if (isReleased(leg.riddenSavedAt, delayHours, now)) return "ridden";
  return leg.fallbackStatus;
}

export function viewPublic(trip: PublicTrip, now: Date): PublicView {
  const legs = [...trip.legs].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  let rideNumber = 0;
  const viewLegs = legs.map((leg) => {
    const ride = leg.kind === "ride";
    if (ride) rideNumber += 1;
    return {
      id: leg.id,
      order: leg.order,
      kind: leg.kind,
      title: leg.title,
      miles: leg.miles,
      status: displayStatus(leg, trip.delayHours, now),
      roadNote: leg.roadNote,
      fromPlace: leg.fromPlace,
      toPlace: leg.toPlace,
      workWeek: leg.workWeek,
      rideNumber: ride ? rideNumber : null,
    };
  });

  const titleById = new Map(viewLegs.map((leg) => [leg.id, leg.title]));
  const logs = trip.logs
    .filter((entry) => isReleased(entry.savedAt, trip.delayHours, now))
    .map((entry) => ({
      id: entry.id,
      legId: entry.legId,
      legTitle: titleById.get(entry.legId) ?? "Leg",
      body: entry.body,
      photoUrl: entry.photoId ? `/media/${entry.photoId}` : null,
    }));

  const rides = viewLegs.filter((leg) => leg.kind === "ride");
  const milesEntered = viewLegs.reduce((sum, leg) => sum + (leg.miles ?? 0), 0);

  return {
    seasonLabel: trip.seasonLabel,
    routeLabel: trip.routeLabel,
    title: trip.title,
    dek: trip.dek,
    departureLabel: trip.departureLabel,
    totalMiles: trip.totalMiles,
    planningPercent: trip.planningPercent,
    legCount: viewLegs.length,
    rideCount: rides.length,
    workCount: viewLegs.filter((leg) => leg.kind === "work").length,
    bookedOrDone: rides.filter((leg) => leg.status === "booked" || leg.status === "ridden").length,
    milesEntered,
    legs: viewLegs,
    logs,
    segments: rides.map((leg) => ({
      fromId: leg.fromPlace,
      toId: leg.toPlace,
      status: leg.status,
    })),
  };
}

export function normalizeDelayHours(amount: number, unit: "hours" | "days"): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const hours = unit === "days" ? amount * 24 : amount;
  return Math.min(24 * 366, Math.round(hours));
}

export function delayForForm(hours: number): { amount: number; unit: "hours" | "days" } {
  if (!Number.isFinite(hours) || hours <= 0) return { amount: 0, unit: "hours" };
  if (hours >= 24 && hours % 24 === 0) return { amount: hours / 24, unit: "days" };
  return { amount: hours, unit: "hours" };
}

export function isFallbackStatus(status: LegStatus): status is FallbackStatus {
  return status !== "ridden";
}
