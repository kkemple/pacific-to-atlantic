export const LEG_STATUSES = ["ridden", "booked", "planned", "not-started"] as const;
export type LegStatus = (typeof LEG_STATUSES)[number];
export type FallbackStatus = Exclude<LegStatus, "ridden">;
export type LegKind = "ride" | "work";

/** Stored in the public blob. Save timestamps stay server-side and are not rendered. */
export type PublicLeg = {
  id: string;
  order: number;
  kind: LegKind;
  title: string;
  fromPlace: string;
  toPlace: string;
  miles: number | null;
  status: LegStatus;
  fallbackStatus: FallbackStatus;
  riddenSavedAt: string | null;
  roadNote: string;
  workWeek: boolean;
};

export type PublicLog = {
  id: string;
  legId: string;
  body: string;
  photoId: string | null;
  photoType: string | null;
  savedAt: string;
};

export type PublicTrip = {
  seasonLabel: string;
  routeLabel: string;
  title: string;
  dek: string;
  departureLabel: string;
  totalMiles: number;
  planningPercent: number;
  /** Hours before a ridden status or log entry is visible. 0 publishes on save. */
  delayHours: number;
  legs: PublicLeg[];
  logs: PublicLog[];
};

export type PublicViewLeg = {
  id: string;
  order: number;
  kind: LegKind;
  title: string;
  miles: number | null;
  status: LegStatus;
  roadNote: string;
  fromPlace: string;
  toPlace: string;
  workWeek: boolean;
  rideNumber: number | null;
};

export type PublicViewLog = {
  id: string;
  legId: string;
  legTitle: string;
  body: string;
  photoUrl: string | null;
};

export type RouteSegment = {
  fromId: string;
  toId: string;
  status: LegStatus;
};

/** The only object public pages are allowed to render. */
export type PublicView = {
  seasonLabel: string;
  routeLabel: string;
  title: string;
  dek: string;
  departureLabel: string;
  totalMiles: number;
  planningPercent: number;
  legCount: number;
  rideCount: number;
  workCount: number;
  bookedOrDone: number;
  milesEntered: number;
  legs: PublicViewLeg[];
  logs: PublicViewLog[];
  segments: RouteSegment[];
};
