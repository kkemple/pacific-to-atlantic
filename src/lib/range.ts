/** Inferred reserve. Not a Harley-Davidson figure. */
export const USABLE_TANK_FRACTION = 0.8;

/** Miles from a full tank, keeping the unused fraction in reserve. */
export function safeRangeMiles(tankGallons: number, mpg: number, usableFraction = USABLE_TANK_FRACTION): number {
  if (tankGallons <= 0 || mpg <= 0 || usableFraction <= 0 || usableFraction > 1) {
    throw new Error("Range inputs must be positive.");
  }
  return tankGallons * usableFraction * mpg;
}

export function gallonsForMiles(miles: number, mpg: number): number {
  if (mpg <= 0) throw new Error("mpg must be positive.");
  if (miles < 0) throw new Error("miles must be non-negative.");
  return miles / mpg;
}

/**
 * Stops after leaving full, before the destination.
 * A leg of exactly one safe range arrives on empty and counts as no extra stop.
 */
export function fuelStopsForLeg(miles: number, rangeMiles: number): number {
  if (miles < 0 || rangeMiles <= 0) throw new Error("Bad fuel stop inputs.");
  if (miles === 0) return 0;
  return Math.max(0, Math.ceil(miles / rangeMiles) - 1);
}

export function legExceedsSafeRange(miles: number, rangeMiles: number): boolean {
  if (miles < 0 || rangeMiles <= 0) throw new Error("Bad fuel stop inputs.");
  return miles > rangeMiles;
}

export function fuelCostCents(gallons: number, dollarsPerGallon: number): number {
  if (gallons < 0 || dollarsPerGallon < 0) throw new Error("Cost inputs must be non-negative.");
  return Math.round(gallons * dollarsPerGallon * 100);
}

export function formatCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const remainder = String(abs % 100).padStart(2, "0");
  return `${sign}$${dollars}.${remainder}`;
}
