import type { APIRoute } from "astro";
import { clientIp } from "../../../server/http";
import { dispatchAdmin } from "../../../server/handlers";
import { requireSession } from "../../../server/session";

export const prerender = false;

export const POST: APIRoute = (context) => {
  const action = context.params.action;
  if (!action) return Promise.resolve(new Response("Not found", { status: 404 }));
  if (action !== "login") {
    const denied = requireSession(context);
    if (denied) return denied;
  }
  let address: string | null = null;
  try {
    address = context.clientAddress;
  } catch {
    address = null;
  }
  return dispatchAdmin(action, context.request, clientIp(context.request, address));
};
