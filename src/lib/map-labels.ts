import type { MapCity } from "../data/us-map";

export const LABEL_FONT = 16;

const WIDTH_AT_16: Record<string, number> = {
  SF: 17.09,
  Reno: 38.55,
  Wendover: 76.82,
  SLC: 26.97,
  Moab: 43.02,
  Denver: 54.74,
  Hays: 36.66,
  KC: 19.7,
  "St. Louis": 62.77,
  Louisville: 69.28,
  Lewisburg: 77.48,
  "Va. Beach": 72.69,
};

const ASCENT = 13;
const DESCENT = 4;

export type LabelBox = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export function labelWidth(name: string): number {
  const known = WIDTH_AT_16[name];
  const at16 = known === undefined ? name.length * 9 : known;
  return at16 * (LABEL_FONT / 16);
}

export function labelBox(city: MapCity): LabelBox {
  const width = labelWidth(city.name);
  const anchorX = city.x + city.dx;
  const baseline = city.y + city.dy;
  const left = city.anchor === "start" ? anchorX : city.anchor === "end" ? anchorX - width : anchorX - width / 2;
  return {
    left,
    right: left + width,
    top: baseline - ASCENT,
    bottom: baseline + DESCENT,
  };
}

export function boxesOverlap(a: LabelBox, b: LabelBox, gap: number): boolean {
  return a.left < b.right + gap && a.right + gap > b.left && a.top < b.bottom + gap && a.bottom + gap > b.top;
}

export function leaderLine(city: MapCity): { x1: number; y1: number; x2: number; y2: number } | null {
  const box = labelBox(city);
  const nearestX = Math.max(box.left, Math.min(city.x, box.right));
  const nearestY = Math.max(box.top, Math.min(city.y, box.bottom));
  const distance = Math.hypot(city.x - nearestX, city.y - nearestY);
  if (distance < 16) return null;
  const start = 8;
  return {
    x1: city.x + ((nearestX - city.x) / distance) * start,
    y1: city.y + ((nearestY - city.y) / distance) * start,
    x2: nearestX,
    y2: nearestY,
  };
}
