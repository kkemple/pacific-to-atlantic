/** Admin-only trip record. Never pass this object to a public template. */
export type PrivateLeg = {
  stay: string;
  on: string;
  dayNote: string;
  note: string;
  fuel: string;
  lodging: string;
  food: string;
  spent: string;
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
