import type { APIRoute } from "astro";
import { releasedPhoto } from "../../server/data";

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const id = params.id ?? "";
  const photo = await releasedPhoto(id, new Date());
  if (!photo) {
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  }
  return new Response(new Blob([Buffer.from(photo.bytes)]), {
    status: 200,
    headers: {
      "Content-Type": photo.type,
      "Cache-Control": "private, max-age=60",
      "X-Content-Type-Options": "nosniff",
    },
  });
};
