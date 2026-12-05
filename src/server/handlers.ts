import {
  addBudgetRow,
  addChecklistRow,
  addLeg,
  addLog,
  acceptedImage,
  deleteBudgetRow,
  deleteChecklistRow,
  deleteLeg,
  deleteLog,
  importDocument,
  saveBudget,
  saveChecklist,
  saveLeg,
  savePrivateTrip,
  saveSettings,
  type LegInput,
} from "./data";
import {
  adminConfigured,
  clearLoginFailures,
  clearSessionCookie,
  loginBlocked,
  noteLoginFailure,
  passwordMatches,
  readSession,
  sessionCookie,
  signSession,
  sleepMs,
} from "./auth";
import { isUnsupportedCameraFormat, UNSUPPORTED_CAMERA_FORMAT } from "./image";
import { clientIp, redirect, safeAdminPath, sameOrigin, textField, wantsDocument } from "./http";

const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 14;

export async function dispatchAdmin(action: string, request: Request, clientAddress?: string | null): Promise<Response> {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  switch (action) {
    case "login":
      return handleLogin(request, clientAddress);
    case "logout":
      return handleLogout(request);
    case "settings":
      return guarded(request, "/admin", async (form) => {
        await saveSettings({
          dek: textField(form, "dek"),
          departureLabel: textField(form, "departureLabel"),
          totalMiles: textField(form, "totalMiles"),
          planningPercent: textField(form, "planningPercent"),
          delayAmount: textField(form, "delayAmount"),
          delayUnit: textField(form, "delayUnit"),
        });
        return "/admin";
      });
    case "private":
      return guarded(request, "/admin", async (form) => {
        await savePrivateTrip({
          departOn: textField(form, "departOn"),
          returnOn: textField(form, "returnOn"),
          shipNote: textField(form, "shipNote"),
          carrierNote: textField(form, "carrierNote"),
          dealerNote: textField(form, "dealerNote"),
          flightNote: textField(form, "flightNote"),
          ptoNote: textField(form, "ptoNote"),
        });
        return "/admin";
      });
    case "leg":
      return guarded(request, "/admin/route", async (form) => {
        const input = legInput(form);
        await saveLeg(input);
        return `/admin/leg/${encodeURIComponent(input.id)}`;
      });
    case "leg-add":
      return guarded(request, "/admin/route", async () => {
        const id = await addLeg();
        return `/admin/leg/${encodeURIComponent(id)}`;
      });
    case "leg-delete":
      return guarded(request, "/admin/route", async (form) => {
        await deleteLeg(textField(form, "id"));
        return "/admin/route";
      });
    case "log":
      return guarded(request, "/admin/log", async (form) => {
        const photo = form.get("photo");
        if (photo instanceof File && photo.size > 0 && isUnsupportedCameraFormat(photo.type, photo.name)) {
          throw new PhotoFormatError();
        }
        const accepted = photo instanceof File && photo.size > 0 ? acceptedImage(photo) : null;
        if (photo instanceof File && photo.size > 0 && !accepted) throw new Error("Unsupported photo.");
        await addLog({
          legId: textField(form, "legId"),
          body: textField(form, "body"),
          photo: accepted ? { type: accepted.type, bytes: await accepted.bytes } : null,
        });
        return "/admin/log";
      });
    case "log-delete":
      return guarded(request, "/admin/log", async (form) => {
        await deleteLog(textField(form, "id"));
        return "/admin/log";
      });
    case "budget":
      return guarded(request, "/admin/budget", async (form) => {
        const intent = textField(form, "intent");
        if (intent === "add") {
          await addBudgetRow();
        } else if (intent === "delete") {
          await deleteBudgetRow(textField(form, "id"));
        } else {
          await saveBudget(parallel(form, ["id", "label", "estimate", "actual"]).map((row) => ({
            id: row.id ?? "",
            label: row.label ?? "",
            estimate: row.estimate ?? "",
            actual: row.actual ?? "",
          })));
        }
        return "/admin/budget";
      });
    case "checklist":
      return guarded(request, "/admin/planning", async (form) => {
        const intent = textField(form, "intent");
        if (intent === "add") {
          await addChecklistRow();
        } else if (intent === "delete") {
          await deleteChecklistRow(textField(form, "id"));
        } else {
          const done = new Set(form.getAll("done").filter((value): value is string => typeof value === "string"));
          await saveChecklist(parallel(form, ["id", "group", "text", "note"]).map((row) => ({
            id: row.id ?? "",
            group: row.group ?? "",
            text: row.text ?? "",
            done: done.has(row.id ?? ""),
            note: row.note ?? "",
          })));
        }
        return "/admin/planning";
      });
    case "import":
      return guarded(request, "/admin/import", async (form) => {
        await importDocument(textField(form, "payload"));
        return "/admin/import?saved=1";
      });
    default:
      return new Response("Not found", { status: 404 });
  }
}

async function handleLogin(request: Request, clientAddress?: string | null): Promise<Response> {
  if (!sameOrigin(request)) return text(403, "Forbidden");
  if (!adminConfigured()) {
    return wantsDocument(request) ? redirect("/admin/login?error=off") : text(403, "Admin is off");
  }
  const ip = clientIp(request, clientAddress);
  if (await loginBlocked(ip)) {
    await sleepMs(2000);
    return wantsDocument(request) ? redirect("/admin/login?error=slow") : text(429, "Too many attempts");
  }
  const form = await request.formData();
  const password = textField(form, "password");
  if (!passwordMatches(password)) {
    const delay = await noteLoginFailure(ip);
    await sleepMs(delay);
    return wantsDocument(request) ? redirect("/admin/login?error=auth") : text(401, "Unauthorized");
  }
  const token = signSession(Date.now() + MAX_AGE_MS);
  if (!token) return text(403, "Admin is off");
  await clearLoginFailures(ip);
  return redirect("/admin", { "Set-Cookie": sessionCookie(token, request) });
}

async function handleLogout(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return text(403, "Forbidden");
  return redirect("/admin/login", { "Set-Cookie": clearSessionCookie(request) });
}

async function guarded(request: Request, fallback: string, fn: (form: FormData) => Promise<string>): Promise<Response> {
  if (!sameOrigin(request)) return text(403, "Forbidden");
  if (!adminConfigured() || !readSession(request)) {
    return wantsDocument(request) ? redirect("/admin/login?error=auth") : text(401, "Unauthorized");
  }
  try {
    const form = await request.formData();
    const next = safeAdminPath(await fn(form), fallback);
    return redirect(next);
  } catch (error) {
    if (error instanceof PhotoFormatError) {
      return wantsDocument(request) ? redirect("/admin/log?error=format") : text(400, error.message);
    }
    const glue = fallback.includes("?") ? "&" : "?";
    return wantsDocument(request) ? redirect(`${fallback}${glue}error=save`) : text(400, "Bad request");
  }
}

class PhotoFormatError extends Error {
  constructor() {
    super(UNSUPPORTED_CAMERA_FORMAT);
    this.name = "PhotoFormatError";
  }
}

function legInput(form: FormData): LegInput {
  return {
    id: textField(form, "id"),
    title: textField(form, "title"),
    kind: textField(form, "kind"),
    workWeek: form.get("workWeek") === "yes",
    fromPlace: textField(form, "fromPlace"),
    toPlace: textField(form, "toPlace"),
    miles: textField(form, "miles"),
    roadNote: textField(form, "roadNote"),
    order: textField(form, "order"),
    plan: textField(form, "plan"),
    progress: textField(form, "progress"),
    reservation: textField(form, "reservation"),
    confirmationNumber: textField(form, "confirmationNumber"),
    stay: textField(form, "stay"),
    on: textField(form, "on"),
    dayNote: textField(form, "dayNote"),
    note: textField(form, "note"),
    fuel: textField(form, "fuel"),
    lodging: textField(form, "lodging"),
    food: textField(form, "food"),
    spent: textField(form, "spent"),
  };
}

function parallel(form: FormData, names: string[]): Record<string, string>[] {
  const columns = names.map((name) =>
    form.getAll(name).map((value) => (typeof value === "string" ? value : "")),
  );
  const length = columns[0]?.length ?? 0;
  const rows: Record<string, string>[] = [];
  for (let index = 0; index < length; index += 1) {
    const row: Record<string, string> = {};
    names.forEach((name, column) => {
      row[name] = columns[column]?.[index] ?? "";
    });
    rows.push(row);
  }
  return rows;
}

function text(status: number, body: string): Response {
  return new Response(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
