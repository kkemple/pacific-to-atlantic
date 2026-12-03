import {
  fuelCostCents,
  fuelStopsForLeg,
  gallonsForMiles,
  legExceedsSafeRange,
  safeRangeMiles,
} from "../lib/range";

/**
 * 2026 Harley-Davidson Super Glide (Softail), official US spec page.
 * Fuel capacity 5 gal, claimed economy 47 mpg (estimated city/hwy),
 * Milwaukee-Eight 117 Classic, 98 hp / 73 kW @ 4,600 rpm, 120 ft-lb,
 * 656 lb in running order.
 * https://www.harley-davidson.com/us/en/motorcycles/2026/super-glide.html
 *
 * Kurt called the tank 5 L. The US page says 5 gal (about 18.9 L), and the
 * page copy calls it a five-gallon tank. The plan uses 5 gal.
 *
 * Safe range is inferred: 80% of that tank times the claimed mpg.
 */
export const bike = {
  year: 2026,
  name: "Harley-Davidson Super Glide",
  engine: "Milwaukee-Eight 117 Classic",
  displacementCuIn: 117,
  horsepower: "98 hp / 73 kW @ 4,600 rpm",
  torque: "120 ft-lb",
  weightLb: 656,
  weightNote: "In running order",
  tankGallons: 5,
  mpg: 47,
  mpgNote: "Estimated city/hwy",
  sourceUrl: "https://www.harley-davidson.com/us/en/motorcycles/2026/super-glide.html",
  safeRangeMiles: safeRangeMiles(5, 47),
} as const;

/**
 * Driving miles from the public OSRM server (car profile), rounded to the
 * nearest mile from the meter sum. City coordinates match scripts/generate-map.mjs.
 * Salt Lake City → Moab follows US-191 (Spanish Fork, Price, Green River).
 * Moab → Denver joins I-70 at Crescent Junction, then Glenwood Canyon.
 * Re-run: node scripts/route-miles.mjs
 *
 * Waypoints, lon,lat:
 * SF -122.4194,37.7749; Reno -119.8138,39.5296; Wendover -114.0376,40.7372;
 * SLC -111.891,40.7608; Spanish Fork -111.6549,40.1149; Price -110.8108,39.5994;
 * Green River UT -110.1617,38.9956; Moab -109.5498,38.5733;
 * Crescent Junction -109.815,38.916; Denver -104.9903,39.7392;
 * Hays -99.3268,38.8792; Kansas City -94.5786,39.0997; St. Louis -90.1994,38.627;
 * Louisville -85.7585,38.2527; Lewisburg -80.4456,37.8018; Virginia Beach -75.978,36.8529.
 */
export const RIDE_MILES: { id: string; miles: number; region: string; dollarsPerGallon: number }[] = [
  { id: "sf-reno", miles: 218, region: "West Coast (PADD 5)", dollarsPerGallon: 4.693 },
  { id: "reno-wendover", miles: 398, region: "West Coast less California", dollarsPerGallon: 4.131 },
  { id: "wendover-slc", miles: 121, region: "Rocky Mountain (PADD 4)", dollarsPerGallon: 3.362 },
  { id: "slc-moab", miles: 237, region: "Rocky Mountain (PADD 4)", dollarsPerGallon: 3.362 },
  { id: "moab-denver", miles: 354, region: "Rocky Mountain (PADD 4)", dollarsPerGallon: 3.362 },
  { id: "denver-hays", miles: 341, region: "Rocky Mountain (PADD 4)", dollarsPerGallon: 3.362 },
  { id: "hays-kc", miles: 267, region: "Midwest (PADD 2)", dollarsPerGallon: 3.187 },
  { id: "kc-stl", miles: 248, region: "Midwest (PADD 2)", dollarsPerGallon: 3.187 },
  { id: "stl-louisville", miles: 260, region: "Midwest (PADD 2)", dollarsPerGallon: 3.187 },
  { id: "louisville-lewisburg", miles: 358, region: "East Coast (PADD 1)", dollarsPerGallon: 3.449 },
  { id: "lewisburg-vb", miles: 314, region: "Lower Atlantic (PADD 1C)", dollarsPerGallon: 3.177 },
];

export const PLANNED_TOTAL_MILES = RIDE_MILES.reduce((sum, leg) => sum + leg.miles, 0);

/** Regular gasoline, week of November 30, 2026. The bike asks for 91 octane, so these dollars are a regular-grade floor. */
export const FUEL_PRICE_SOURCE = "https://www.eia.gov/petroleum/gasdiesel/";
export const FUEL_PRICE_WEEK = "2026-11-30";

export function milesForLeg(id: string): number | null {
  return RIDE_MILES.find((leg) => leg.id === id)?.miles ?? null;
}

export type FuelLine = {
  id: string;
  miles: number;
  region: string;
  dollarsPerGallon: number;
  gallons: number;
  stops: number;
  overRange: boolean;
  costCents: number;
};

export function fuelForRide(id: string): FuelLine | null {
  const ride = RIDE_MILES.find((leg) => leg.id === id);
  if (!ride) return null;
  const gallons = gallonsForMiles(ride.miles, bike.mpg);
  return {
    ...ride,
    gallons,
    stops: fuelStopsForLeg(ride.miles, bike.safeRangeMiles),
    overRange: legExceedsSafeRange(ride.miles, bike.safeRangeMiles),
    costCents: fuelCostCents(gallons, ride.dollarsPerGallon),
  };
}

export const anchors = {
  ship: "2027-05-17",
  flySfo: "2027-06-05",
  departSanFrancisco: "2027-06-06",
  home: "2027-06-27",
} as const;

/**
 * Nights from the fly-in through the day he gets home.
 * One calendar day per riding leg. The only multi-night pauses are Denver
 * (arrive June 10, leave the morning of June 17) and Louisville
 * (arrive June 20, leave the morning of June 26), which lands Virginia Beach
 * on the home date. That split is the calendar that fits these anchors.
 */
export type NightStop = {
  from: string;
  through: string;
  town: string;
  legId: string;
  rideId: string | null;
  hotel: string;
  url: string;
  parking: string;
};

export const nights: NightStop[] = [
  {
    from: "2027-06-05",
    through: "2027-06-05",
    town: "San Francisco",
    legId: "sf-pickup",
    rideId: null,
    hotel: "Seal Rock Inn",
    url: "https://sealrockinn.com/",
    parking: "The hotel page mentions parking.",
  },
  {
    from: "2027-06-06",
    through: "2027-06-06",
    town: "Reno",
    legId: "sf-reno",
    rideId: "sf-reno",
    hotel: "Peppermill Resort Spa Casino",
    url: "https://www.peppermillreno.com/",
    parking: "The hotel page mentions a lot.",
  },
  {
    from: "2027-06-07",
    through: "2027-06-07",
    town: "Wendover",
    legId: "reno-wendover",
    rideId: "reno-wendover",
    hotel: "Montego Bay Resort",
    url: "https://wendoverfun.com/rooms/montego-bay/",
    parking: "Parking was not stated on the rooms page.",
  },
  {
    from: "2027-06-08",
    through: "2027-06-08",
    town: "Salt Lake City",
    legId: "wendover-slc",
    rideId: "wendover-slc",
    hotel: "Little America Hotel",
    url: "https://saltlake.littleamerica.com/",
    parking: "The hotel page mentions a lot.",
  },
  {
    from: "2027-06-09",
    through: "2027-06-09",
    town: "Moab",
    legId: "slc-moab",
    rideId: "slc-moab",
    hotel: "Apache Motel",
    url: "https://www.apachemotel.com/",
    parking: "The motel page says free parking and bike friendly.",
  },
  {
    from: "2027-06-10",
    through: "2027-06-16",
    town: "Denver",
    legId: "denver-week",
    rideId: "moab-denver",
    hotel: "The Rally Hotel",
    url: "https://www.therallyhotel.com/",
    parking: "Parking was not confirmed from the hotel page.",
  },
  {
    from: "2027-06-17",
    through: "2027-06-17",
    town: "Hays",
    legId: "denver-hays",
    rideId: "denver-hays",
    hotel: "Hampton Inn Hays-North of I-70",
    url: "https://www.hilton.com/en/hotels/hyskshx-hampton-hays-north-of-i-70/",
    parking: "The Hilton page lists free parking, off I-70.",
  },
  {
    from: "2027-06-18",
    through: "2027-06-18",
    town: "Kansas City",
    legId: "hays-kc",
    rideId: "hays-kc",
    hotel: "Crossroads Hotel",
    url: "https://www.crossroadshotelkc.com/",
    parking: "Parking was not stated on the hotel page.",
  },
  {
    from: "2027-06-19",
    through: "2027-06-19",
    town: "St. Louis",
    legId: "kc-stl",
    rideId: "kc-stl",
    hotel: "Drury Plaza Hotel St. Louis at the Arch",
    url: "https://www.druryhotels.com/locations/st-louis-mo/drury-plaza-hotel-st-louis-at-the-arch",
    parking: "Parking was not confirmed from the hotel page.",
  },
  {
    from: "2027-06-20",
    through: "2027-06-25",
    town: "Louisville",
    legId: "louisville-week",
    rideId: "stl-louisville",
    hotel: "Galt House Hotel",
    url: "https://galthouse.com/",
    parking: "Parking was not confirmed from the hotel page.",
  },
  {
    from: "2027-06-26",
    through: "2027-06-26",
    town: "Lewisburg",
    legId: "louisville-lewisburg",
    rideId: "louisville-lewisburg",
    hotel: "The General Lewis Inn",
    url: "https://www.generallewisinn.com/",
    parking: "Parking was not stated on the inn page.",
  },
  {
    from: "2027-06-27",
    through: "2027-06-27",
    town: "Virginia Beach",
    legId: "lewisburg-vb",
    rideId: "lewisburg-vb",
    hotel: "Oceanfront Inn",
    url: "https://www.oceanfrontinn.com/",
    parking: "Parking was not stated on the hotel page.",
  },
];

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function formatPlanDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const name = MONTHS[(month ?? 0) - 1];
  if (!name || !year || !day) return iso;
  return `${name} ${day}, ${year}`;
}

export function formatNightSpan(from: string, through: string): string {
  if (from === through) return formatPlanDate(from);
  return `${formatPlanDate(from)} – ${formatPlanDate(through)}`;
}
