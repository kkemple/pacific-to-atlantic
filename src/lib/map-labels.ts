import type { MapCity } from "../data/us-map";

export const LABEL_FONT = 21;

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

const ASCENT_AT_16 = 17;
const DESCENT_AT_16 = 5;

export const ROUTE_CLEARANCE = 8;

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
    top: baseline - ASCENT_AT_16 * (LABEL_FONT / 16),
    bottom: baseline + DESCENT_AT_16 * (LABEL_FONT / 16),
  };
}

export function boxesOverlap(a: LabelBox, b: LabelBox, gap: number): boolean {
  return a.left < b.right + gap && a.right + gap > b.left && a.top < b.bottom + gap && a.bottom + gap > b.top;
}

export function markerBox(city: MapCity, workWeek: boolean): LabelBox {
  const half = workWeek ? 6 : 5;
  return {
    left: city.x - half,
    right: city.x + half,
    top: city.y - half,
    bottom: city.y + half,
  };
}

export function segmentClearance(box: LabelBox, x1: number, y1: number, x2: number, y2: number): number {
  if (segmentHitsRect(x1, y1, x2, y2, box)) return 0;
  let distance = Math.min(pointRectDistance(x1, y1, box), pointRectDistance(x2, y2, box));
  const corners: [number, number][] = [
    [box.left, box.top],
    [box.right, box.top],
    [box.right, box.bottom],
    [box.left, box.bottom],
  ];
  for (const [x, y] of corners) distance = Math.min(distance, pointSegmentDistance(x, y, x1, y1, x2, y2));
  return distance;
}

export function closestCity(x: number, y: number, cities: MapCity[]): MapCity | null {
  let best: MapCity | null = null;
  let bestDistance = Infinity;
  for (const city of cities) {
    const distance = Math.hypot(city.x - x, city.y - y);
    if (distance < bestDistance) {
      best = city;
      bestDistance = distance;
    }
  }
  return best;
}

function pointRectDistance(x: number, y: number, box: LabelBox): number {
  const dx = Math.max(box.left - x, 0, x - box.right);
  const dy = Math.max(box.top - y, 0, y - box.bottom);
  return Math.hypot(dx, dy);
}

function pointSegmentDistance(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = dx * dx + dy * dy;
  if (length === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / length));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function segmentHitsRect(x1: number, y1: number, x2: number, y2: number, box: LabelBox): boolean {
  if (pointInside(x1, y1, box) || pointInside(x2, y2, box)) return true;
  const edges: [number, number, number, number][] = [
    [box.left, box.top, box.right, box.top],
    [box.right, box.top, box.right, box.bottom],
    [box.right, box.bottom, box.left, box.bottom],
    [box.left, box.bottom, box.left, box.top],
  ];
  return edges.some(([ax, ay, bx, by]) => segmentsCross(x1, y1, x2, y2, ax, ay, bx, by));
}

function pointInside(x: number, y: number, box: LabelBox): boolean {
  return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}

function segmentsCross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const abx = bx - ax;
  const aby = by - ay;
  const acx = cx - ax;
  const acy = cy - ay;
  const adx = dx - ax;
  const ady = dy - ay;
  const cdx = dx - cx;
  const cdy = dy - cy;
  const cax = ax - cx;
  const cay = ay - cy;
  const cbx = bx - cx;
  const cby = by - cy;
  const abSide = abx * acy - aby * acx;
  const abOther = abx * ady - aby * adx;
  const cdSide = cdx * cay - cdy * cax;
  const cdOther = cdx * cby - cdy * cbx;
  return abSide * abOther < 0 && cdSide * cdOther < 0;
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
