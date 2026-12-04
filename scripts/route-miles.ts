const points: [string, number, number][] = [
  ["sf", -122.4194, 37.7749],
  ["reno", -119.8138, 39.5296],
  ["wendover", -114.0376, 40.7372],
  ["slc", -111.891, 40.7608],
  ["spanish-fork", -111.6549, 40.1149],
  ["price", -110.8108, 39.5994],
  ["green-river", -110.1617, 38.9956],
  ["moab", -109.5498, 38.5733],
  ["crescent-junction", -109.815, 38.916],
  ["denver", -104.9903, 39.7392],
  ["hays", -99.3268, 38.8792],
  ["kc", -94.5786, 39.0997],
  ["stl", -90.1994, 38.627],
  ["louisville", -85.7585, 38.2527],
  ["lewisburg", -80.4456, 37.8018],
  ["vb", -75.978, 36.8529],
];

const groups: [string, number[]][] = [
  ["sf-reno", [0]],
  ["reno-wendover", [1]],
  ["wendover-slc", [2]],
  ["slc-moab", [3, 4, 5, 6]],
  ["moab-denver", [7, 8]],
  ["denver-hays", [9]],
  ["hays-kc", [10]],
  ["kc-stl", [11]],
  ["stl-louisville", [12]],
  ["louisville-lewisburg", [13]],
  ["lewisburg-vb", [14]],
];

const routePath = points.map(([, lon, lat]) => `${lon},${lat}`).join(";");
const url = `https://router.project-osrm.org/route/v1/driving/${routePath}?overview=false`;

async function main(): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) {
    console.error(`OSRM ${response.status}`);
    process.exit(1);
  }
  const parsed: unknown = await response.json();
  if (!isOsrm(parsed) || parsed.code !== "Ok") {
    const code = isRecord(parsed) && typeof parsed.code === "string" ? parsed.code : "";
    console.error(code || "OSRM failed");
    process.exit(1);
  }
  const route = parsed.routes[0];
  if (!route) {
    console.error("OSRM failed");
    process.exit(1);
  }
  const meters = route.legs.map((leg) => leg.distance);
  let total = 0;
  for (const [id, indexes] of groups) {
    let sum = 0;
    for (const index of indexes) {
      const distance = meters[index];
      if (distance === undefined) {
        console.error(`missing leg ${index}`);
        process.exit(1);
      }
      sum += distance;
    }
    const rounded = Math.round(sum / 1609.344);
    total += rounded;
    console.log(`${id}\t${rounded}`);
  }
  console.log(`total\t${total}`);
}

void main();

function isOsrm(value: unknown): value is { code: string; routes: { legs: { distance: number }[] }[] } {
  if (!isRecord(value) || typeof value.code !== "string" || !Array.isArray(value.routes)) return false;
  return value.routes.every((route) => {
    if (!isRecord(route) || !Array.isArray(route.legs)) return false;
    return route.legs.every((leg) => isRecord(leg) && typeof leg.distance === "number");
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
