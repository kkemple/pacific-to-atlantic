import { randomUUID } from "node:crypto";
import { milesForLeg, PLANNED_TOTAL_MILES } from "../data/plan";
import { createRouteSeed } from "../data/route";
import { mapCities } from "../data/us-map";
import { isReleased, normalizeDelayHours, viewPublic } from "../lib/publish";
import type { LegKind, PlanState, PublicLeg, PublicLog, PublicTrip, PublicView, RideProgress } from "../lib/public-types";
import { stripImageMetadata } from "./image";
import {
  emptyPrivateLeg,
  emptyPrivateTrip,
  reservationFromForm,
  reservationFromStored,
  type BudgetRow,
  type ChecklistRow,
  type PrivateLeg,
  type PrivateTrip,
  type Reservation,
} from "./private-types";
import { privateStore } from "./store";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LEG_ID = /^[a-z0-9-]{1,40}$/;
const PLACE_IDS = new Set(mapCities.map((city) => city.id));
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png"]);

const STATE_KEY = "state";

type TripState = {
  publicTrip: PublicTrip;
  privateTrip: PrivateTrip;
  etag: string | null;
};

export async function loadPublicView(now = new Date()): Promise<PublicView> {
  return viewPublic((await readTripState()).publicTrip, now);
}

export async function readPublic(): Promise<PublicTrip> {
  return (await readTripState()).publicTrip;
}

export async function readPrivate(): Promise<PrivateTrip> {
  return (await readTripState()).privateTrip;
}

async function readTripState(): Promise<TripState> {
  const record = await privateStore().getTextRecord(STATE_KEY);
  if (!record) {
    const publicTrip = createRouteSeed();
    const privateTrip = emptyPrivateTrip(publicTrip.legs.map((leg) => leg.id));
    const created = await privateStore().compareAndSetText(STATE_KEY, encodeState(publicTrip, privateTrip), null);
    if (!created) return readTripState();
    const written = await privateStore().getTextRecord(STATE_KEY);
    if (!written?.etag) throw new Error("Save conflict.");
    return { publicTrip, privateTrip, etag: written.etag };
  }
  if (!record.etag) throw new Error("Save conflict.");
  const decoded = decodeState(record.text);
  let changed = false;
  for (const leg of decoded.publicTrip.legs) {
    if (!decoded.privateTrip.legs[leg.id]) {
      decoded.privateTrip.legs[leg.id] = emptyPrivateLeg();
      changed = true;
    }
  }
  if (upgradePublishedMiles(decoded.publicTrip)) changed = true;
  if (upgradePickupTitle(decoded.publicTrip)) changed = true;
  if (!changed) return { ...decoded, etag: record.etag };
  const ok = await privateStore().compareAndSetText(
    STATE_KEY,
    encodeState(decoded.publicTrip, decoded.privateTrip),
    record.etag,
  );
  if (!ok) return readTripState();
  const written = await privateStore().getTextRecord(STATE_KEY);
  if (!written?.etag) throw new Error("Save conflict.");
  return { ...decoded, etag: written.etag };
}

async function saveTripState(state: TripState): Promise<void> {
  if (!state.etag) throw new Error("Save conflict.");
  const ok = await privateStore().compareAndSetText(
    STATE_KEY,
    encodeState(state.publicTrip, state.privateTrip),
    state.etag,
  );
  if (!ok) throw new Error("Save conflict.");
}

export function upgradePickupTitle(trip: PublicTrip): boolean {
  const leg = trip.legs.find((item) => item.id === "sf-pickup");
  if (!leg || leg.title !== "San Francisco — fly in, pick up bike") return false;
  const seeded = createRouteSeed().legs.find((item) => item.id === "sf-pickup");
  if (!seeded || seeded.title === leg.title) return false;
  leg.title = seeded.title;
  return true;
}

export function upgradePublishedMiles(trip: PublicTrip): boolean {
  const untouched =
    trip.totalMiles === 3125 &&
    trip.legs.length === 14 &&
    trip.legs.every((leg) => (leg.id === "sf-reno" ? leg.miles === 220 : leg.miles === null));
  if (!untouched) return false;
  for (const leg of trip.legs) {
    leg.miles = leg.kind === "ride" ? milesForLeg(leg.id) : null;
  }
  trip.totalMiles = PLANNED_TOTAL_MILES;
  return true;
}

function encodeState(publicTrip: PublicTrip, privateTrip: PrivateTrip): string {
  return JSON.stringify({ public: publicTrip, private: privateTrip });
}

function decodeState(raw: string): { publicTrip: PublicTrip; privateTrip: PrivateTrip } {
  const parsed: unknown = JSON.parse(raw);
  const record = isRecord(parsed) ? parsed : {};
  return {
    publicTrip: parsePublic(JSON.stringify(record.public ?? {})),
    privateTrip: parsePrivate(JSON.stringify(record.private ?? {})),
  };
}

export async function releasedPhoto(
  id: string,
  now = new Date(),
): Promise<{ bytes: Uint8Array; type: string } | null> {
  if (!UUID.test(id)) return null;
  const trip = await readPublic();
  const entry = trip.logs.find((log) => log.photoId === id);
  if (!entry?.photoType || !IMAGE_TYPES.has(entry.photoType)) return null;
  if (!isReleased(entry.savedAt, trip.delayHours, now)) return null;
  const bytes = await privateStore().getBytes(photoKey(id));
  if (!bytes) return null;
  return { bytes, type: entry.photoType };
}

export type LegInput = {
  id: string;
  title: string;
  kind: string;
  workWeek: boolean;
  fromPlace: string;
  toPlace: string;
  miles: string;
  roadNote: string;
  order: string;
  plan: string;
  progress: string;
  reservation: string;
  confirmationNumber: string;
  stay: string;
  on: string;
  dayNote: string;
  note: string;
  fuel: string;
  lodging: string;
  food: string;
  spent: string;
};

export async function saveLeg(input: LegInput, now = new Date()): Promise<void> {
  const state = await readTripState();
  const trip = state.publicTrip;
  const leg = trip.legs.find((item) => item.id === input.id);
  if (!leg) throw new Error("Unknown leg.");
  const plan = asPlan(input.plan);
  if (!plan) throw new Error("Unknown plan.");
  const progress = asProgress(input.progress);
  if (!progress) throw new Error("Unknown progress.");
  const reservation = reservationFromForm(input.reservation, input.confirmationNumber);
  const kind = asKind(input.kind);
  if (!kind) throw new Error("Unknown kind.");
  if (!PLACE_IDS.has(input.fromPlace) || !PLACE_IDS.has(input.toPlace)) throw new Error("Unknown place.");

  const previous = leg.progress;
  leg.title = clip(input.title, 140) || "Untitled leg";
  leg.kind = kind;
  leg.workWeek = kind === "work" && input.workWeek;
  leg.fromPlace = input.fromPlace;
  leg.toPlace = input.toPlace;
  leg.miles = parseMiles(input.miles);
  leg.roadNote = clip(input.roadNote, 2000);
  const order = Number(input.order);
  if (Number.isFinite(order)) leg.order = Math.max(0, Math.min(999, Math.round(order)));
  leg.plan = plan;
  applyProgress(leg, progress, previous, now);

  const priv = state.privateTrip;
  priv.legs[leg.id] = {
    stay: clip(input.stay, 400),
    on: parseDay(input.on),
    dayNote: clip(input.dayNote, 400),
    note: clip(input.note, 4000),
    fuel: parseMoney(input.fuel),
    lodging: parseMoney(input.lodging),
    food: parseMoney(input.food),
    spent: parseMoney(input.spent),
    reservation,
  };
  await saveTripState(state);
}

export async function addLeg(): Promise<string> {
  const state = await readTripState();
  const trip = state.publicTrip;
  if (trip.legs.length >= 40) throw new Error("Leg limit reached.");
  const id = `leg-${randomUUID().slice(0, 8)}`;
  const order = trip.legs.reduce((max, leg) => Math.max(max, leg.order), 0) + 1;
  const first = mapCities[0]?.id ?? "san-francisco";
  const second = mapCities[1]?.id ?? first;
  trip.legs.push({
    id,
    order,
    kind: "ride",
    title: "New leg",
    fromPlace: first,
    toPlace: second,
    miles: null,
    plan: "draft",
    progress: "not-started",
    riddenSavedAt: null,
    roadNote: "",
    workWeek: false,
  });
  state.privateTrip.legs[id] = emptyPrivateLeg();
  await saveTripState(state);
  return id;
}

export async function deleteLeg(id: string): Promise<void> {
  const state = await readTripState();
  const trip = state.publicTrip;
  if (!trip.legs.some((leg) => leg.id === id)) return;
  const removedLogs = trip.logs.filter((log) => log.legId === id);
  trip.logs = trip.logs.filter((log) => log.legId !== id);
  trip.legs = trip.legs.filter((leg) => leg.id !== id);
  delete state.privateTrip.legs[id];
  await saveTripState(state);
  await Promise.all(removedLogs.map((log) => (log.photoId ? privateStore().delete(photoKey(log.photoId)) : Promise.resolve())));
}

export async function saveSettings(input: {
  dek: string;
  departureLabel: string;
  totalMiles: string;
  planningPercent: string;
  delayAmount: string;
  delayUnit: string;
}): Promise<void> {
  const state = await readTripState();
  const trip = state.publicTrip;
  const dek = clip(input.dek, 400);
  if (dek) trip.dek = dek;
  const label = clip(input.departureLabel, 40);
  if (label && !hasDayNumber(label)) trip.departureLabel = label;
  const miles = Number(input.totalMiles);
  if (Number.isFinite(miles) && miles >= 0 && miles <= 20000) trip.totalMiles = Math.round(miles);
  const percent = Number(input.planningPercent);
  if (Number.isFinite(percent)) trip.planningPercent = Math.max(0, Math.min(100, Math.round(percent)));
  const amount = Number(input.delayAmount);
  const unit = input.delayUnit === "days" ? "days" : "hours";
  trip.delayHours = normalizeDelayHours(amount, unit);
  await saveTripState(state);
}

export async function savePrivateTrip(input: Omit<PrivateTrip, "budget" | "checklist" | "legs">): Promise<void> {
  const state = await readTripState();
  const priv = state.privateTrip;
  priv.departOn = parseDay(input.departOn);
  priv.returnOn = parseDay(input.returnOn);
  priv.shipNote = clip(input.shipNote, 2000);
  priv.carrierNote = clip(input.carrierNote, 2000);
  priv.dealerNote = clip(input.dealerNote, 2000);
  priv.flightNote = clip(input.flightNote, 2000);
  priv.ptoNote = clip(input.ptoNote, 4000);
  await saveTripState(state);
}

export async function saveBudget(rows: BudgetRow[]): Promise<void> {
  const state = await readTripState();
  const priv = state.privateTrip;
  priv.budget = rows.slice(0, 80).map((row) => ({
    id: LEG_ID.test(row.id) || UUID.test(row.id) ? row.id : randomUUID(),
    label: clip(row.label, 120),
    estimate: parseMoney(row.estimate),
    actual: parseMoney(row.actual),
  }));
  await saveTripState(state);
}

export async function addBudgetRow(): Promise<void> {
  const state = await readTripState();
  const priv = state.privateTrip;
  if (priv.budget.length >= 80) return;
  priv.budget.push({ id: randomUUID(), label: "", estimate: "", actual: "" });
  await saveTripState(state);
}

export async function deleteBudgetRow(id: string): Promise<void> {
  const state = await readTripState();
  const priv = state.privateTrip;
  priv.budget = priv.budget.filter((row) => row.id !== id);
  await saveTripState(state);
}

export async function saveChecklist(rows: ChecklistRow[]): Promise<void> {
  const state = await readTripState();
  const priv = state.privateTrip;
  priv.checklist = rows.slice(0, 200).map((row) => ({
    id: UUID.test(row.id) ? row.id : randomUUID(),
    group: clip(row.group, 80),
    text: clip(row.text, 400),
    done: row.done,
    note: clip(row.note, 1000),
  }));
  await saveTripState(state);
}

export async function addChecklistRow(): Promise<void> {
  const state = await readTripState();
  const priv = state.privateTrip;
  if (priv.checklist.length >= 200) return;
  priv.checklist.push({ id: randomUUID(), group: "", text: "", done: false, note: "" });
  await saveTripState(state);
}

export async function deleteChecklistRow(id: string): Promise<void> {
  const state = await readTripState();
  const priv = state.privateTrip;
  priv.checklist = priv.checklist.filter((row) => row.id !== id);
  await saveTripState(state);
}

export async function addLog(input: {
  legId: string;
  body: string;
  photo: { bytes: Uint8Array; type: string } | null;
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  const state = await readTripState();
  const trip = state.publicTrip;
  if (!trip.legs.some((leg) => leg.id === input.legId)) throw new Error("Unknown leg.");
  const body = clip(input.body, 8000);
  if (!body && !input.photo) throw new Error("Empty log.");
  if (trip.logs.length >= 200) throw new Error("Log limit reached.");
  let pending: { id: string; type: string; bytes: Uint8Array } | null = null;
  if (input.photo) {
    if (input.photo.bytes.byteLength > MAX_PHOTO_BYTES) throw new Error("Unsupported photo.");
    const stripped = stripImageMetadata(input.photo.bytes, input.photo.type);
    pending = { id: randomUUID(), type: input.photo.type, bytes: stripped };
    await privateStore().setBytes(photoKey(pending.id), pending.bytes);
  }
  trip.logs.push({
    id: randomUUID(),
    legId: input.legId,
    body,
    photoId: pending?.id ?? null,
    photoType: pending?.type ?? null,
    savedAt: now.toISOString(),
  });
  try {
    await saveTripState(state);
  } catch (error) {
    if (pending) await privateStore().delete(photoKey(pending.id));
    throw error;
  }
}

export async function deleteLog(id: string): Promise<void> {
  const state = await readTripState();
  const trip = state.publicTrip;
  const entry = trip.logs.find((log) => log.id === id);
  trip.logs = trip.logs.filter((log) => log.id !== id);
  await saveTripState(state);
  if (entry?.photoId) await privateStore().delete(photoKey(entry.photoId));
}

export async function importDocument(raw: string, now = new Date()): Promise<void> {
  if (raw.length > 200_000) throw new Error("Import is too large.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Import was not valid JSON.");
  }
  if (!isRecord(parsed)) throw new Error("Import was not an object.");
  const body = parsed;
  const state = await readTripState();
  applyPublicImport(state.publicTrip, body.public, now);
  applyPrivateImport(state.privateTrip, body.private, state.publicTrip.legs.map((leg) => leg.id));
  applyLogImport(state.publicTrip, body.logs, now);
  await saveTripState(state);
}

function applyPublicImport(trip: PublicTrip, value: unknown, now: Date): void {
  if (!isRecord(value)) return;
  const record = value;
  if (typeof record.dek === "string") {
    const dek = clip(record.dek, 400);
    if (dek) trip.dek = dek;
  }
  if (typeof record.departureLabel === "string") {
    const label = clip(record.departureLabel, 40);
    if (label && !hasDayNumber(label)) trip.departureLabel = label;
  }
  if (typeof record.totalMiles === "number" && record.totalMiles >= 0 && record.totalMiles <= 20000) {
    trip.totalMiles = Math.round(record.totalMiles);
  }
  if (typeof record.planningPercent === "number") {
    trip.planningPercent = Math.max(0, Math.min(100, Math.round(record.planningPercent)));
  }
  if (typeof record.delayHours === "number") {
    trip.delayHours = normalizeDelayHours(record.delayHours, "hours");
  }
  if (!Array.isArray(record.legs)) return;
  for (const item of record.legs) {
    if (!isRecord(item)) continue;
    const row = item;
    if (typeof row.id !== "string") continue;
    const leg = trip.legs.find((candidate) => candidate.id === row.id);
    if (!leg) continue;
    if (typeof row.roadNote === "string") leg.roadNote = clip(row.roadNote, 2000);
    if (typeof row.title === "string" && clip(row.title, 140)) leg.title = clip(row.title, 140);
    if (row.miles === null) leg.miles = null;
    if (typeof row.miles === "number") leg.miles = parseMiles(String(row.miles));
    const explicitPlan = asPlan(typeof row.plan === "string" ? row.plan : "");
    const explicitProgress = asProgress(typeof row.progress === "string" ? row.progress : "");
    const legacy = legacyMigration(fieldString(row.status), fieldString(row.fallbackStatus));
    if (!explicitPlan && !explicitProgress && !legacy) continue;
    if (explicitPlan) leg.plan = explicitPlan;
    else if (legacy) leg.plan = legacy.plan;
    const nextProgress = explicitProgress ?? legacy?.progress ?? null;
    if (nextProgress) applyProgress(leg, nextProgress, leg.progress, now);
  }
}

function applyPrivateImport(priv: PrivateTrip, value: unknown, legIds: string[]): void {
  if (!isRecord(value)) return;
  const record = value;
  if (typeof record.departOn === "string") priv.departOn = parseDay(record.departOn);
  if (typeof record.returnOn === "string") priv.returnOn = parseDay(record.returnOn);
  if (typeof record.shipNote === "string") priv.shipNote = clip(record.shipNote, 2000);
  if (typeof record.carrierNote === "string") priv.carrierNote = clip(record.carrierNote, 2000);
  if (typeof record.dealerNote === "string") priv.dealerNote = clip(record.dealerNote, 2000);
  if (typeof record.flightNote === "string") priv.flightNote = clip(record.flightNote, 2000);
  if (typeof record.ptoNote === "string") priv.ptoNote = clip(record.ptoNote, 4000);
  if (Array.isArray(record.budget)) {
    priv.budget = [];
    for (const item of record.budget.slice(0, 80)) {
      if (!isRecord(item)) continue;
      const row = item;
      priv.budget.push({
        id: randomUUID(),
        label: clip(typeof row.label === "string" ? row.label : "", 120),
        estimate: parseMoney(typeof row.estimate === "string" || typeof row.estimate === "number" ? String(row.estimate) : ""),
        actual: parseMoney(typeof row.actual === "string" || typeof row.actual === "number" ? String(row.actual) : ""),
      });
    }
  }
  if (Array.isArray(record.checklist)) {
    priv.checklist = [];
    for (const item of record.checklist.slice(0, 200)) {
      if (!isRecord(item)) continue;
      const row = item;
      priv.checklist.push({
        id: randomUUID(),
        group: clip(typeof row.group === "string" ? row.group : "", 80),
        text: clip(typeof row.text === "string" ? row.text : "", 400),
        done: row.done === true,
        note: clip(typeof row.note === "string" ? row.note : "", 1000),
      });
    }
  }
  if (!isRecord(record.legs)) return;
  const legs = record.legs;
  for (const id of legIds) {
    const item = legs[id];
    if (!isRecord(item)) continue;
    const row = item;
    const current = priv.legs[id] ?? emptyPrivateLeg();
    priv.legs[id] = {
      stay: stringField(row, "stay", current.stay, 400),
      on: "on" in row && typeof row.on === "string" ? parseDay(row.on) : current.on,
      dayNote: stringField(row, "dayNote", current.dayNote, 400),
      note: stringField(row, "note", current.note, 4000),
      fuel: "fuel" in row ? parseMoney(scalar(row.fuel)) : current.fuel,
      lodging: "lodging" in row ? parseMoney(scalar(row.lodging)) : current.lodging,
      food: "food" in row ? parseMoney(scalar(row.food)) : current.food,
      spent: "spent" in row ? parseMoney(scalar(row.spent)) : current.spent,
      reservation: "reservation" in row ? importedReservation(row.reservation) : current.reservation,
    };
  }
}

function applyLogImport(trip: PublicTrip, value: unknown, now: Date): void {
  if (!Array.isArray(value)) return;
  for (const item of value.slice(0, 200)) {
    if (!isRecord(item)) continue;
    if (trip.logs.length >= 200) return;
    const row = item;
    if (typeof row.legId !== "string" || !trip.legs.some((leg) => leg.id === row.legId)) continue;
    const body = clip(typeof row.body === "string" ? row.body : "", 8000);
    if (!body) continue;
    trip.logs.push({
      id: randomUUID(),
      legId: row.legId,
      body,
      photoId: null,
      photoType: null,
      savedAt: now.toISOString(),
    });
  }
}

function stringField(row: Record<string, unknown>, key: string, current: string, max: number): string {
  if (!(key in row) || typeof row[key] !== "string") return current;
  return clip(row[key], max);
}

function scalar(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  return "";
}

export function emptyImportExample(legIds: string[]): string {
  const legRecord: Record<string, PrivateLeg> = {};
  for (const id of legIds) legRecord[id] = emptyPrivateLeg();
  return JSON.stringify(
    {
      public: {
        delayHours: 0,
        planningPercent: 0,
        legs: legIds.map((id) => ({ id, miles: null, roadNote: "", plan: "draft", progress: "not-started" })),
      },
      private: {
        ...emptyPrivateTrip([]),
        legs: legRecord,
        budget: [{ label: "", estimate: "", actual: "" }],
        checklist: [{ group: "", text: "", done: false, note: "" }],
      },
      logs: [{ legId: legIds[0] ?? "", body: "" }],
    },
    null,
    2,
  );
}

function parsePublic(raw: string): PublicTrip {
  const seed = createRouteSeed();
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("Public trip record is not valid JSON.");
  }
  if (!isRecord(value)) throw new Error("Public trip record is invalid.");
  const record = value;
  const legs = Array.isArray(record.legs) ? record.legs.map(parseLeg).filter((leg): leg is PublicLeg => leg !== null) : seed.legs;
  const logs = Array.isArray(record.logs) ? record.logs.map(parseLog).filter((log): log is PublicLog => log !== null) : [];
  return {
    seasonLabel: clip(typeof record.seasonLabel === "string" ? record.seasonLabel : seed.seasonLabel, 40) || seed.seasonLabel,
    routeLabel: clip(typeof record.routeLabel === "string" ? record.routeLabel : seed.routeLabel, 80) || seed.routeLabel,
    title: clip(typeof record.title === "string" ? record.title : seed.title, 80) || seed.title,
    dek: clip(typeof record.dek === "string" ? record.dek : seed.dek, 400) || seed.dek,
    departureLabel: departureOr(record.departureLabel, seed.departureLabel),
    totalMiles: numberIn(record.totalMiles, 0, 20000, seed.totalMiles),
    planningPercent: numberIn(record.planningPercent, 0, 100, seed.planningPercent),
    delayHours: numberIn(record.delayHours, 0, 24 * 366, 0),
    legs: legs.length > 0 ? legs : seed.legs,
    logs,
  };
}

function parseLeg(value: unknown): PublicLeg | null {
  if (!isRecord(value)) return null;
  const row = value;
  if (typeof row.id !== "string" || !LEG_ID.test(row.id)) return null;
  const progress = storedProgress(row);
  const kind = asKind(typeof row.kind === "string" ? row.kind : "") ?? "ride";
  const fromPlace = typeof row.fromPlace === "string" && PLACE_IDS.has(row.fromPlace) ? row.fromPlace : "san-francisco";
  const toPlace = typeof row.toPlace === "string" && PLACE_IDS.has(row.toPlace) ? row.toPlace : fromPlace;
  const riddenSavedAt =
    progress === "ridden" && typeof row.riddenSavedAt === "string" && !Number.isNaN(Date.parse(row.riddenSavedAt))
      ? row.riddenSavedAt
      : null;
  return {
    id: row.id,
    order: numberIn(row.order, 0, 999, 0),
    kind,
    title: clip(typeof row.title === "string" ? row.title : "Leg", 140) || "Leg",
    fromPlace,
    toPlace,
    miles: row.miles === null || row.miles === undefined ? null : parseMiles(String(row.miles)),
    plan: storedPlan(row),
    progress,
    riddenSavedAt,
    roadNote: clip(typeof row.roadNote === "string" ? row.roadNote : "", 2000),
    workWeek: row.workWeek === true && kind === "work",
  };
}

function parseLog(value: unknown): PublicLog | null {
  if (!isRecord(value)) return null;
  const row = value;
  if (typeof row.id !== "string" || !UUID.test(row.id)) return null;
  if (typeof row.legId !== "string" || !LEG_ID.test(row.legId)) return null;
  const photoId = typeof row.photoId === "string" && UUID.test(row.photoId) ? row.photoId : null;
  const photoType = typeof row.photoType === "string" && IMAGE_TYPES.has(row.photoType) ? row.photoType : null;
  return {
    id: row.id,
    legId: row.legId,
    body: clip(typeof row.body === "string" ? row.body : "", 8000),
    photoId: photoId && photoType ? photoId : null,
    photoType: photoId && photoType ? photoType : null,
    savedAt: typeof row.savedAt === "string" ? row.savedAt : "",
  };
}

function parsePrivate(raw: string): PrivateTrip {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("Private trip record is not valid JSON.");
  }
  if (!isRecord(value)) return emptyPrivateTrip([]);
  const record = value;
  const legs: Record<string, PrivateLeg> = {};
  if (isRecord(record.legs)) {
    for (const [id, item] of Object.entries(record.legs)) {
      if (!LEG_ID.test(id) || !isRecord(item)) continue;
      const row = item;
      legs[id] = {
        stay: clip(typeof row.stay === "string" ? row.stay : "", 400),
        on: parseDay(typeof row.on === "string" ? row.on : ""),
        dayNote: clip(typeof row.dayNote === "string" ? row.dayNote : "", 400),
        note: clip(typeof row.note === "string" ? row.note : "", 4000),
        fuel: parseMoney(scalar(row.fuel)),
        lodging: parseMoney(scalar(row.lodging)),
        food: parseMoney(scalar(row.food)),
        spent: parseMoney(scalar(row.spent)),
        reservation: reservationFromStored(row.reservation),
      };
    }
  }
  const budget = Array.isArray(record.budget)
    ? record.budget.slice(0, 80).map((item) => {
        const row = isRecord(item) ? item : {};
        const id = typeof row.id === "string" && (UUID.test(row.id) || LEG_ID.test(row.id)) ? row.id : randomUUID();
        return {
          id,
          label: clip(typeof row.label === "string" ? row.label : "", 120),
          estimate: parseMoney(scalar(row.estimate)),
          actual: parseMoney(scalar(row.actual)),
        };
      })
    : [];
  const checklist = Array.isArray(record.checklist)
    ? record.checklist.slice(0, 200).map((item) => {
        const row = isRecord(item) ? item : {};
        return {
          id: typeof row.id === "string" && UUID.test(row.id) ? row.id : randomUUID(),
          group: clip(typeof row.group === "string" ? row.group : "", 80),
          text: clip(typeof row.text === "string" ? row.text : "", 400),
          done: row.done === true,
          note: clip(typeof row.note === "string" ? row.note : "", 1000),
        };
      })
    : [];
  return {
    departOn: parseDay(typeof record.departOn === "string" ? record.departOn : ""),
    returnOn: parseDay(typeof record.returnOn === "string" ? record.returnOn : ""),
    shipNote: clip(typeof record.shipNote === "string" ? record.shipNote : "", 2000),
    carrierNote: clip(typeof record.carrierNote === "string" ? record.carrierNote : "", 2000),
    dealerNote: clip(typeof record.dealerNote === "string" ? record.dealerNote : "", 2000),
    flightNote: clip(typeof record.flightNote === "string" ? record.flightNote : "", 2000),
    ptoNote: clip(typeof record.ptoNote === "string" ? record.ptoNote : "", 4000),
    budget,
    checklist,
    legs,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asPlan(value: string): PlanState | null {
  if (value === "draft" || value === "locked") return value;
  return null;
}

function asProgress(value: string): RideProgress | null {
  if (value === "ridden" || value === "not-started") return value;
  return null;
}

function legacyMigration(status: string, fallbackStatus: string): { plan: PlanState; progress: RideProgress } | null {
  if (status !== "ridden" && status !== "booked" && status !== "planned" && status !== "not-started") return null;
  const planSource = status === "ridden" ? fallbackStatus : status;
  return {
    plan: planSource === "booked" ? "locked" : "draft",
    progress: status === "ridden" ? "ridden" : "not-started",
  };
}

function storedPlan(row: Record<string, unknown>): PlanState {
  const plan = asPlan(typeof row.plan === "string" ? row.plan : "");
  if (plan) return plan;
  return legacyMigration(fieldString(row.status), fieldString(row.fallbackStatus))?.plan ?? "draft";
}

function storedProgress(row: Record<string, unknown>): RideProgress {
  const progress = asProgress(typeof row.progress === "string" ? row.progress : "");
  if (progress) return progress;
  return legacyMigration(fieldString(row.status), fieldString(row.fallbackStatus))?.progress ?? "not-started";
}

function fieldString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function applyProgress(leg: PublicLeg, progress: RideProgress, previous: RideProgress, now: Date): void {
  if (progress === "ridden") {
    if (previous !== "ridden") leg.riddenSavedAt = now.toISOString();
    leg.progress = "ridden";
    return;
  }
  leg.progress = "not-started";
  leg.riddenSavedAt = null;
}

function importedReservation(value: unknown): Reservation {
  if (!isRecord(value) || typeof value.kind !== "string") throw new Error("Unknown reservation.");
  const number = typeof value.confirmationNumber === "string" ? value.confirmationNumber : "";
  return reservationFromForm(value.kind, number);
}

function asKind(value: string): LegKind | null {
  if (value === "ride" || value === "work") return value;
  return null;
}

function parseMiles(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const miles = Number(trimmed);
  if (!Number.isFinite(miles) || miles < 0 || miles > 9999) return null;
  return Math.round(miles);
}

function parseMoney(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return /^\d{1,7}(\.\d{1,2})?$/.test(trimmed) ? trimmed : "";
}

function parseDay(value: string): string {
  const trimmed = value.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : "";
}

function hasDayNumber(label: string): boolean {
  const withoutYear = label.replace(/\d{4}/, "");
  return /\d/.test(withoutYear);
}

function departureOr(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const label = clip(value, 40);
  if (!label || hasDayNumber(label)) return fallback;
  return label;
}

function numberIn(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function clip(value: string, max: number): string {
  return value.trim().slice(0, max);
}

function photoKey(id: string): string {
  return `photo/${id}`;
}

export function acceptedImage(file: File): { bytes: Promise<Uint8Array>; type: string } | null {
  if (file.size <= 0 || file.size > MAX_PHOTO_BYTES) return null;
  if (!IMAGE_TYPES.has(file.type)) return null;
  return {
    type: file.type,
    bytes: file.arrayBuffer().then((buffer) => new Uint8Array(buffer)),
  };
}
