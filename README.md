# Pacific to Atlantic

Spring 2027 motorcycle ride from San Francisco to Virginia Beach, along I-80 and I-70. The public site is the route, the map, and the ride log. Everything else stays in the admin.

14 legs: 11 riding days and 3 work stops (San Francisco pickup, Denver work week, Louisville work week). Planned miles are road distances from the public OSRM router (`node scripts/route-miles.mjs`), 3,116 miles in total. The public page also shows the trip dates (bike ships May 17, 2027, fly to SFO June 5, depart San Francisco June 6, home June 27), the nightly town and hotel, and a fuel estimate. The short depart label on the trip form is still `June 2027`.

## Develop

```bash
npm install
cp .env.example .env
npm run dev
```

Fill in both variables in `.env` before using `/admin`. The server loads that file into `process.env` for any key the shell did not set, so `astro dev` does not also need them exported. The site runs at `http://localhost:4321`.

Production is an on-demand Astro app on Netlify (`output: "server"`, `@astrojs/netlify`). Public HTML is rendered per request. It is not baked at build time, so the optional publish delay is checked when someone loads the page.

```bash
npm run check      # astro check
npm run typecheck  # tsc --noEmit
npm run build
npm test           # refuses to run when dist/ is older than src, astro.config.ts, package.json, or tsconfig.json
npm run verify     # check, typecheck, build, test
```

Regenerate the map after changing city coordinates:

```bash
npm run map
```

## Environment

Set both in the Netlify UI. Do not commit them. If either is missing, `/admin` and `/api/admin` deny every request.

| Variable | Purpose |
| --- | --- |
| `ADMIN_PASSWORD` | Password for `/admin`. Empty counts as unset. |
| `SESSION_SECRET` | HMAC key for the session cookie. At least 16 characters. |

A successful login sets `pta_session`: HMAC-SHA256, `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` on HTTPS. Posts must be same-origin. The login counter uses the Netlify client address (`context.clientAddress` / `x-nf-client-connection-ip`) and ignores `X-Forwarded-For`. A failed login waits (300ms times the recent failure count, capped at 2 seconds). After 8 failures in 15 minutes, further attempts get `429` and the password is not checked. The counter is a compare-and-set on the blob etag when the store reports one.

Admin routes are matched on a decoded, normalized path, and each admin page checks the session itself. `/admin/login` is the only admin page that renders without a session.

`/admin` sends `noindex`. There is no link to it from the public page.

## Where data lives

Two stores, same shape in dev and in production:

| | Dev (`astro dev`, no Netlify runtime) | Netlify |
| --- | --- | --- |
| Public | `.data/pta-public/` (gitignored) | Netlify Blobs store `pta-public` |
| Private | `.data/pta-private/` (gitignored) | Netlify Blobs store `pta-private` |

`@netlify/blobs` `getStore({ name, consistency: "strong" })` is used when `NETLIFY` or `NETLIFY_BLOBS_CONTEXT` is set, which is true for Netlify Functions. Strong consistency is intentional: an edit from a phone should be what the next public request sees. The file fallback exists so local dev persists without a linked site. `.data/` is gitignored. Nothing private is seeded.

Public pages call `loadPublicView()`, which reads **only** the public store, applies the delay, and returns a view object that has no private fields and no save timestamps. The template renders that object and nothing else.

Photo bytes live in the private store. Uploads are JPEG or PNG. Each file is rebuilt from an allowlist: a JPEG keeps the start marker, frame and table segments, scan data, and one end marker, and drops anything after that end marker. A PNG keeps the image and color chunks and drops every other chunk and anything after the end chunk. `GET /media/:id` checks the public log entry, and only if the delay has elapsed does it read the bytes. A missing or unreleased id is a 404. There is no list endpoint and no public JSON API.

The public route and the private notes are one document, saved with a single compare-and-set. Photo bytes are written under a random key first and deleted if that save loses. If the store does not report an etag, the save is refused. Login attempts use the same compare-and-set. A PNG color profile (`iCCP`) is not kept.

There is no GPS or live location feed.

### Public record

Route copy, the 14 legs (title, places, miles, status, road note, work-week flag), the dated nights and hotels, the fuel estimate, the planning **percent**, the publish delay in hours, and ride-log entries (leg, note, photo id, save time).

The save time is how the delay is calculated. It is not rendered.

### Private record

Private notes: per-leg fuel / lodging / food / spent amounts he types in, the budget table, the planning checklist, and notes for shipping, the carrier, the dealer, the flight, and work. The dated itinerary, hotels, and fuel estimate are public. These note fields still start empty. There is no GPS.

### Publish delay

Ridden status and ride-log entries go public as soon as they are saved. The admin Trip page has one control, **Publish delay**, in hours or days. `0` is the default and means off.

When the delay is N hours, a leg marked ridden keeps showing its previous public status (booked, planned, or not started) until N hours after that save. Log entries stay off the page for the same window. The check runs in the request that renders the page. `Cache-Control` and `CDN-Cache-Control` are `max-age=0` so a cache cannot freeze a hidden or just-released status.

Rebuilding the site on save would not do this: the delay would only move when something wrote again.

## Import

`/admin` → Import. Paste JSON. Unknown keys are dropped. Ridden statuses and log lines are stamped with the import time on the server (a timestamp in the file cannot skip the delay). Photos are added from the log form, not from JSON.

```json
{
  "public": {
    "delayHours": 0,
    "planningPercent": 0,
    "departureLabel": "June 2027",
    "legs": [{ "id": "sf-reno", "miles": null, "roadNote": "", "status": "not-started" }]
  },
  "private": {
    "departOn": "",
    "returnOn": "",
    "shipNote": "",
    "carrierNote": "",
    "dealerNote": "",
    "flightNote": "",
    "ptoNote": "",
    "budget": [{ "label": "", "estimate": "", "actual": "" }],
    "checklist": [{ "group": "", "text": "", "done": false, "note": "" }],
    "legs": {
      "sf-reno": {
        "stay": "",
        "on": "",
        "dayNote": "",
        "note": "",
        "fuel": "",
        "lodging": "",
        "food": "",
        "spent": ""
      }
    }
  },
  "logs": [{ "legId": "sf-reno", "body": "" }]
}
```

Leg ids already on the route can be updated. The route page can also add or remove a leg, and each leg form edits the public fields and the private ones together. The private half is written to the private store only.

## Dependencies

- `astro` — pages, on-demand routes, no client JavaScript on the public site.
- `@astrojs/netlify` — turns those routes into Netlify Functions and is the supported way to run Astro on Netlify.
- `@netlify/blobs` — the two stores above.
- `@fontsource/barlow-condensed` — the condensed headings, self-hosted, so the page does not call a font CDN.
- `us-atlas`, `topojson-client`, `d3-geo` (dev) — Census state shapes and an Albers projection. `npm run map` writes `src/data/us-map.ts`. The site does not ship those libraries to the browser.
- `typescript`, `@astrojs/check`, `tsx` (dev) — `astro check`, `tsc`, and the test runner.

## Tests

- Auth fails closed when `ADMIN_PASSWORD` or `SESSION_SECRET` is missing, and a bad or forged cookie is rejected.
- Delay `0` shows a ridden leg and its log entry. A positive delay hides them until the window has passed.
- A private import is invisible on the public view. `dist/` is scanned for private field names.
