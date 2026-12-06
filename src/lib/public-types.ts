export const RIDE_PROGRESSES = ["ridden", "not-started"] as const;
export type RideProgress = (typeof RIDE_PROGRESSES)[number];
export const PLAN_STATES = ["locked", "draft"] as const;
export type PlanState = (typeof PLAN_STATES)[number];
export type LegKind = "ride" | "work";

export type PublicLeg = {
  id: string;
  order: number;
  kind: LegKind;
  title: string;
  fromPlace: string;
  toPlace: string;
  miles: number | null;
  plan: PlanState;
  progress: RideProgress;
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
  plan: PlanState;
  progress: RideProgress;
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
  plan: PlanState;
  progress: RideProgress;
};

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
  lockedOrRidden: number;
  milesEntered: number;
  legs: PublicViewLeg[];
  logs: PublicViewLog[];
  segments: RouteSegment[];
};
