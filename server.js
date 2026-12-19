// A small job board: a JSON API and one page. Run with `npm start`.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { findJob, loadJobs, searchJobs } from "./lib/jobs.js";
import { createSavedStore, DEFAULT_SAVED_PATH } from "./lib/saved.js";

const PORT = Number(process.env.PORT ?? 3000);
const MAX_BODY_BYTES = 1024 * 1024;
const STATIC_FILES = new Map([
  ["/", { file: "index.html", type: "text/html; charset=utf-8" }],
  ["/index.html", { file: "index.html", type: "text/html; charset=utf-8" }],
  ["/app.js", { file: "app.js", type: "text/javascript; charset=utf-8" }],
  ["/styles.css", { file: "styles.css", type: "text/css; charset=utf-8" }],
]);

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;

    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      size += Buffer.byteLength(chunk, "utf8");
      if (size > MAX_BODY_BYTES) {
        const err = new Error("Request body is too large");
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      raw += chunk;
    });

    req.on("end", () => {
      if (!raw.trim()) {
        const err = new Error("Invalid JSON body");
        err.status = 400;
        reject(err);
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          const err = new Error("Request body must be a JSON object");
          err.status = 400;
          reject(err);
          return;
        }
        resolve(parsed);
      } catch {
        const err = new Error("Invalid JSON body");
        err.status = 400;
        reject(err);
      }
    });

    req.on("error", reject);
  });
}

function decodeJobId(rawSegment) {
  if (!rawSegment) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(rawSegment);
  } catch {
    return null;
  }
  const trimmed = decoded.trim();
  if (!trimmed || trimmed.includes("/")) {
    return null;
  }
  return trimmed;
}

export function createApp({ jobsPath, savedPath = DEFAULT_SAVED_PATH } = {}) {
  const savedStore = createSavedStore(savedPath);

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");

      if (req.method === "GET" && url.pathname === "/api/jobs") {
        const jobs = await loadJobs(jobsPath);
        return sendJson(res, 200, searchJobs(jobs, url.searchParams.get("q")));
      }

      if (req.method === "GET" && url.pathname === "/api/saved") {
        const [jobs, savedIds] = await Promise.all([
          loadJobs(jobsPath),
          savedStore.list(),
        ]);
        const savedJobs = savedIds
          .map((id) => findJob(jobs, id))
          .filter((job) => job !== null);
        return sendJson(res, 200, savedJobs);
      }

      if (req.method === "POST" && url.pathname === "/api/saved") {
        const body = await readJsonBody(req);
        if (typeof body.jobId !== "string" || !body.jobId.trim()) {
          return sendJson(res, 400, { error: "jobId must be a non-empty string" });
        }
        const jobId = body.jobId.trim();
        const jobs = await loadJobs(jobsPath);
        const job = findJob(jobs, jobId);
        if (!job) {
          return sendJson(res, 404, { error: "Job not found" });
        }
        const { added } = await savedStore.add(job.id);
        return sendJson(res, added ? 201 : 200, {
          job,
          saved: true,
          alreadySaved: !added,
        });
      }

      if (req.method === "DELETE" && url.pathname.startsWith("/api/saved/")) {
        const rawSegment = url.pathname.slice("/api/saved/".length);
        const jobId = decodeJobId(rawSegment);
        if (!jobId) {
          return sendJson(res, 400, { error: "Invalid jobId" });
        }
        const { removed } = await savedStore.remove(jobId);
        if (!removed) {
          return sendJson(res, 404, { error: "Saved job not found" });
        }
        return sendJson(res, 200, { removed: true, jobId });
      }

      if (req.method === "GET" && STATIC_FILES.has(url.pathname)) {
        const asset = STATIC_FILES.get(url.pathname);
        const body = await readFile(new URL(`./public/${asset.file}`, import.meta.url));
        res.writeHead(200, { "content-type": asset.type });
        return res.end(body);
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      if (err && typeof err.status === "number") {
        return sendJson(res, err.status, { error: err.message });
      }
      console.error(err);
      sendJson(res, 500, { error: "Something went wrong" });
    }
  });
}

// Started directly (npm start), not imported by a test.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createApp().listen(PORT, () => console.log(`Job board on http://localhost:${PORT}`));
}
