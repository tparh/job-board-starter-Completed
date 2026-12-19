# Job Board

A small job board built on the Node.js 20 starter project with a persistent Saved Jobs feature. There are no runtime packages to install. The jobs and companies are fictional sample data.

## Run it

You need Node 20 or newer.

```sh
npm start      # starts the server on http://localhost:3000
npm test       # runs the tests in test/
```

## What is here

- `server.js`: Native `node:http` server serving `GET /api/jobs?q=`, `GET /api/saved`, `POST /api/saved`, `DELETE /api/saved/:jobId`, and static files from `public/`.
- `lib/jobs.js`: Pure functions for reading and searching `jobs.json`.
- `lib/saved.js`: JSON file store for saved job IDs using Node built-in modules (`node:fs/promises`, `node:path`, `node:url`).
- `jobs.json`: The job dataset.
- `saved-jobs.json`: Created automatically at runtime when the first job is saved (ignored by git).
- `public/`: Responsive HTML, CSS, and ES module JavaScript frontend.
- `test/`: Unit and API integration tests using `node:test` and `node:assert/strict`.

## Saved jobs implementation

### What was built

- **Backend endpoints**
  - `POST /api/saved` validates `{ "jobId": "..." }`, checks that the job exists in `jobs.json`, prevents duplicates, and persists the ID to disk (`201` on first save, `200` with `alreadySaved: true` if already saved, `400` on invalid input, `404` on unknown job ID).
  - `GET /api/saved` reads saved IDs from disk and resolves each against `jobs.json`, returning `[]` when nothing is saved.
  - `DELETE /api/saved/:jobId` removes the specified ID from storage (`200` on removal, `404` if not saved, `400` if invalid).
- **Frontend UI**
  - Clean, responsive two-column layout on desktop (stacked on mobile) with Open opportunities, live search (`GET /api/jobs?q=`), and a dedicated Saved jobs section.
  - Real server-backed Save and Remove flows with immediate state updates, inline saved indicators, empty states, loading skeletons, and clear error banners. No `localStorage` is used.
- **Automated tests**
  - Preserves the original `test/jobs.test.js` suite and adds `test/saved.test.js` using isolated temporary directories to test saving, listing, removing, duplicates, unknown IDs, invalid payloads, missing storage files, concurrent writes, and persistence across server restarts.

### One engineering decision and why

Saved records store only job IDs in `saved-jobs.json` and are resolved against `jobs.json` on `GET /api/saved`, rather than duplicating full job objects. This keeps the stored file minimal, prevents stale copies if job details change, and makes duplicate checks straightforward. Mutations also run through a small sequential promise queue and write via a temporary file plus `rename`, so concurrent requests do not lose updates and partial writes cannot corrupt the JSON file—all with Node built-in modules.

### What could be improved next

- Replace the JSON file with a proper database (such as SQLite or PostgreSQL) to support higher concurrency and multiple server instances.
- Add user accounts so each person maintains their own shortlist across devices.
- Add gentle keyboard shortcuts and retry controls on individual failed Save/Remove actions.
