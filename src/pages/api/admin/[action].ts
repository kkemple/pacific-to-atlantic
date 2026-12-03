import type { APIRoute } from "astro";
import { dispatchAdmin } from "../../../server/handlers";

export const prerender = false;

export const POST: APIRoute = ({ params, request }) => {
  const action = params.action;
  if (!action) return Promise.resolve(new Response("Not found", { status: 404 }));
  return dispatchAdmin(action, request);
};
