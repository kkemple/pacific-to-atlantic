import { milesForLeg, PLANNED_TOTAL_MILES } from "./plan";
import type { PublicLeg, PublicTrip } from "../lib/public-types";

const notStarted = {
  status: "not-started" as const,
  fallbackStatus: "not-started" as const,
  riddenSavedAt: null,
  miles: null,
};

function ride(
  order: number,
  id: string,
  title: string,
  fromPlace: string,
  toPlace: string,
  roadNote: string,
  miles: number | null = null,
): PublicLeg {
  return {
    id,
    order,
    kind: "ride",
    title,
    fromPlace,
    toPlace,
    roadNote,
    workWeek: false,
    ...notStarted,
    miles,
  };
}

function work(
  order: number,
  id: string,
  title: string,
  place: string,
  roadNote: string,
  workWeek: boolean,
): PublicLeg {
  return {
    id,
    order,
    kind: "work",
    title,
    fromPlace: place,
    toPlace: place,
    roadNote,
    workWeek,
    ...notStarted,
  };
}

/** Public route. Riding miles are OSRM road distances; see src/data/plan.ts. */
export function createRouteSeed(): PublicTrip {
  return {
    seasonLabel: "Spring 2027",
    routeLabel: "San Francisco → Virginia Beach",
    title: "Pacific to Atlantic",
    dek: "The I-80 / I-70 crossing, hub to hub. Legs run west to east; work weeks sit in Denver and Louisville.",
    departureLabel: "June 2027",
    totalMiles: PLANNED_TOTAL_MILES,
    planningPercent: 0,
    delayHours: 0,
    logs: [],
    legs: [
      work(
        1,
        "sf-pickup",
        "San Francisco — fly in, pick up bike",
        "san-francisco",
        "Shakedown before the first miles: check straps and tire pressures.",
        false,
      ),
      ride(
        2,
        "sf-reno",
        "San Francisco → Reno",
        "san-francisco",
        "reno",
        "I-80 · Donner Summit (7,200 ft), open year-round.",
        milesForLeg("sf-reno"),
      ),
      ride(
        3,
        "reno-wendover",
        "Reno → Wendover",
        "reno",
        "wendover",
        "I-80 across the Great Basin to the Bonneville Salt Flats.",
        milesForLeg("reno-wendover"),
      ),
      ride(
        4,
        "wendover-slc",
        "Wendover → Salt Lake City",
        "wendover",
        "salt-lake-city",
        "I-80 along the south edge of the Great Salt Lake.",
        milesForLeg("wendover-slc"),
      ),
      ride(
        5,
        "slc-moab",
        "Salt Lake City → Moab",
        "salt-lake-city",
        "moab",
        "US-191 south through Spanish Fork Canyon into the red rock at Moab.",
        milesForLeg("slc-moab"),
      ),
      ride(
        6,
        "moab-denver",
        "Moab → Denver",
        "moab",
        "denver",
        "US-191 north to I-70, then east through Glenwood Canyon to the Eisenhower Tunnel.",
        milesForLeg("moab-denver"),
      ),
      work(7, "denver-week", "Denver — work week", "denver", "Work week on the Front Range. The riding pauses here.", true),
      ride(8, "denver-hays", "Denver → Hays", "denver", "hays", "I-70 east across the high plains.", milesForLeg("denver-hays")),
      ride(9, "hays-kc", "Hays → Kansas City", "hays", "kansas-city", "I-70 through central Kansas into Kansas City.", milesForLeg("hays-kc")),
      ride(10, "kc-stl", "Kansas City → St. Louis", "kansas-city", "st-louis", "I-70 across Missouri to St. Louis.", milesForLeg("kc-stl")),
      ride(
        11,
        "stl-louisville",
        "St. Louis → Louisville",
        "st-louis",
        "louisville",
        "I-64 through southern Illinois and Indiana to the Ohio River.",
        milesForLeg("stl-louisville"),
      ),
      work(
        12,
        "louisville-week",
        "Louisville — work week",
        "louisville",
        "Work week in Louisville. The riding pauses here.",
        true,
      ),
      ride(
        13,
        "louisville-lewisburg",
        "Louisville → Lewisburg",
        "louisville",
        "lewisburg",
        "I-64 east into the Alleghenies, to Lewisburg, West Virginia.",
        milesForLeg("louisville-lewisburg"),
      ),
      ride(
        14,
        "lewisburg-vb",
        "Lewisburg → Virginia Beach",
        "lewisburg",
        "virginia-beach",
        "I-64 down toward the coast, Virginia Beach on the Atlantic.",
        milesForLeg("lewisburg-vb"),
      ),
    ],
  };
}
