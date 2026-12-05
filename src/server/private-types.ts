export class ConfirmationNumber {
  readonly text: string;

  private constructor(text: string) {
    this.text = text;
  }

  static parse(raw: string): ConfirmationNumber {
    const text = raw.trim();
    if (text.length === 0) throw new Error("Confirmation number is required.");
    return new ConfirmationNumber(text);
  }

  toJSON(): string {
    return this.text;
  }
}

export type Reservation =
  | { kind: "none" }
  | { kind: "held" }
  | { kind: "confirmed"; confirmationNumber: ConfirmationNumber };

export const RESERVATION_KINDS = ["none", "held", "confirmed"] as const;
export type ReservationKind = (typeof RESERVATION_KINDS)[number];

export function reservationLabel(kind: ReservationKind): string {
  if (kind === "held") return "Held";
  if (kind === "confirmed") return "Confirmed";
  return "None";
}

export function reservationFromForm(kind: string, confirmationNumber: string): Reservation {
  if (kind === "none") return { kind: "none" };
  if (kind === "held") return { kind: "held" };
  if (kind === "confirmed") {
    return { kind: "confirmed", confirmationNumber: ConfirmationNumber.parse(confirmationNumber) };
  }
  throw new Error("Unknown reservation.");
}

export function reservationFromStored(value: unknown): Reservation {
  if (!isRecord(value)) return { kind: "none" };
  if (value.kind === "none") return { kind: "none" };
  if (value.kind === "held") return { kind: "held" };
  if (value.kind === "confirmed" && typeof value.confirmationNumber === "string") {
    const text = value.confirmationNumber.trim();
    if (text.length === 0) return { kind: "none" };
    return { kind: "confirmed", confirmationNumber: ConfirmationNumber.parse(text) };
  }
  return { kind: "none" };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export type PrivateLeg = {
  stay: string;
  on: string;
  dayNote: string;
  note: string;
  fuel: string;
  lodging: string;
  food: string;
  spent: string;
  reservation: Reservation;
};

export type BudgetRow = {
  id: string;
  label: string;
  estimate: string;
  actual: string;
};

export type ChecklistRow = {
  id: string;
  group: string;
  text: string;
  done: boolean;
  note: string;
};

export type PrivateTrip = {
  departOn: string;
  returnOn: string;
  shipNote: string;
  carrierNote: string;
  dealerNote: string;
  flightNote: string;
  ptoNote: string;
  budget: BudgetRow[];
  checklist: ChecklistRow[];
  legs: Record<string, PrivateLeg>;
};

export function emptyPrivateLeg(): PrivateLeg {
  return {
    stay: "",
    on: "",
    dayNote: "",
    note: "",
    fuel: "",
    lodging: "",
    food: "",
    spent: "",
    reservation: { kind: "none" },
  };
}

export function emptyPrivateTrip(legIds: string[]): PrivateTrip {
  const legs: Record<string, PrivateLeg> = {};
  for (const id of legIds) legs[id] = emptyPrivateLeg();
  return {
    departOn: "",
    returnOn: "",
    shipNote: "",
    carrierNote: "",
    dealerNote: "",
    flightNote: "",
    ptoNote: "",
    budget: [],
    checklist: [],
    legs,
  };
}
