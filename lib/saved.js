// File-backed persistence for saved job IDs using Node.js built-in modules.
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_SAVED_PATH = fileURLToPath(
  new URL("../saved-jobs.json", import.meta.url),
);

function resolveFilePath(target) {
  return target instanceof URL ? fileURLToPath(target) : String(target);
}

function normalizeIds(value) {
  if (!Array.isArray(value)) {
    throw new Error("Saved jobs file must contain a JSON array of job IDs");
  }
  const seen = new Set();
  const ids = [];
  for (const item of value) {
    if (typeof item === "string" && item.trim() && !seen.has(item)) {
      seen.add(item);
      ids.push(item);
    }
  }
  return ids;
}

/** Read saved job IDs from disk. Returns an empty array if the file does not exist yet. */
export async function readSavedIds(filePath = DEFAULT_SAVED_PATH) {
  const target = resolveFilePath(filePath);
  try {
    const raw = await readFile(target, "utf8");
    return normalizeIds(JSON.parse(raw));
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return [];
    }
    throw err;
  }
}

/** Atomically write saved job IDs to disk so partial writes cannot corrupt the file. */
export async function writeSavedIds(ids, filePath = DEFAULT_SAVED_PATH) {
  const target = resolveFilePath(filePath);
  const uniqueIds = normalizeIds(ids);
  await mkdir(dirname(target), { recursive: true });

  const tempPath = `${target}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(tempPath, `${JSON.stringify(uniqueIds, null, 2)}\n`, "utf8");
    await rename(tempPath, target);
  } catch (err) {
    await unlink(tempPath).catch(() => {});
    throw err;
  }

  return uniqueIds;
}

/**
 * Creates a small JSON-backed saved jobs store.
 * Mutations run sequentially through a promise queue to avoid lost updates.
 */
export function createSavedStore(filePath = DEFAULT_SAVED_PATH) {
  const target = resolveFilePath(filePath);
  let writeQueue = Promise.resolve();

  function runExclusive(task) {
    const next = writeQueue.then(task, task);
    writeQueue = next.catch(() => {});
    return next;
  }

  return {
    filePath: target,

    list() {
      return runExclusive(() => readSavedIds(target));
    },

    add(jobId) {
      return runExclusive(async () => {
        const ids = await readSavedIds(target);
        if (ids.includes(jobId)) {
          return { added: false, ids };
        }
        const updated = [...ids, jobId];
        await writeSavedIds(updated, target);
        return { added: true, ids: updated };
      });
    },

    remove(jobId) {
      return runExclusive(async () => {
        const ids = await readSavedIds(target);
        if (!ids.includes(jobId)) {
          return { removed: false, ids };
        }
        const updated = ids.filter((id) => id !== jobId);
        await writeSavedIds(updated, target);
        return { removed: true, ids: updated };
      });
    },
  };
}
