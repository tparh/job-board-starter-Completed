import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server.js";
import { createSavedStore, readSavedIds } from "../lib/saved.js";

async function createTempEnv(t) {
  const dir = await mkdtemp(join(tmpdir(), "job-board-test-"));
  const savedPath = join(dir, "saved-jobs.json");
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, savedPath };
}

async function startServer(t, options = {}) {
  const server = createApp(options);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const close = () => new Promise((resolve) => server.close(resolve));
  t.after(async () => {
    if (server.listening) {
      await close();
    }
  });
  return { baseUrl, close };
}

test("missing JSON storage file returns an empty collection", async (t) => {
  const { savedPath } = await createTempEnv(t);
  const ids = await readSavedIds(savedPath);
  assert.deepEqual(ids, []);

  const { baseUrl } = await startServer(t, { savedPath });
  const res = await fetch(`${baseUrl}/api/saved`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), []);
});

test("saving a valid job persists and resolves job details", async (t) => {
  const { savedPath } = await createTempEnv(t);
  const { baseUrl } = await startServer(t, { savedPath });

  const postRes = await fetch(`${baseUrl}/api/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobId: "j2" }),
  });
  assert.equal(postRes.status, 201);
  const created = await postRes.json();
  assert.equal(created.saved, true);
  assert.equal(created.alreadySaved, false);
  assert.equal(created.job.id, "j2");
  assert.equal(created.job.title, "Frontend Developer Intern");
  assert.equal(created.job.company, "Kite Learning");

  const getRes = await fetch(`${baseUrl}/api/saved`);
  assert.equal(getRes.status, 200);
  const saved = await getRes.json();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].id, "j2");
  assert.equal(saved[0].stipend, 15000);

  const fileContents = JSON.parse(await readFile(savedPath, "utf8"));
  assert.deepEqual(fileContents, ["j2"]);
});

test("saving the same job twice prevents duplicates", async (t) => {
  const { savedPath } = await createTempEnv(t);
  const { baseUrl } = await startServer(t, { savedPath });

  const first = await fetch(`${baseUrl}/api/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobId: "j5" }),
  });
  assert.equal(first.status, 201);

  const second = await fetch(`${baseUrl}/api/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobId: "j5" }),
  });
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.saved, true);
  assert.equal(secondBody.alreadySaved, true);

  const getRes = await fetch(`${baseUrl}/api/saved`);
  const saved = await getRes.json();
  assert.equal(saved.length, 1);
  assert.deepEqual(
    JSON.parse(await readFile(savedPath, "utf8")),
    ["j5"],
  );
});

test("removing a saved job deletes it while keeping the original listing", async (t) => {
  const { savedPath } = await createTempEnv(t);
  const { baseUrl } = await startServer(t, { savedPath });

  await fetch(`${baseUrl}/api/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobId: "j1" }),
  });
  await fetch(`${baseUrl}/api/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobId: "j6" }),
  });

  const deleteRes = await fetch(`${baseUrl}/api/saved/j1`, { method: "DELETE" });
  assert.equal(deleteRes.status, 200);
  assert.deepEqual(await deleteRes.json(), { removed: true, jobId: "j1" });

  const saved = await (await fetch(`${baseUrl}/api/saved`)).json();
  assert.deepEqual(saved.map((j) => j.id), ["j6"]);

  const allJobs = await (await fetch(`${baseUrl}/api/jobs`)).json();
  assert.ok(allJobs.some((j) => j.id === "j1"));
});

test("attempting to save an unknown job ID returns 404", async (t) => {
  const { savedPath } = await createTempEnv(t);
  const { baseUrl } = await startServer(t, { savedPath });

  const res = await fetch(`${baseUrl}/api/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobId: "does-not-exist" }),
  });
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(typeof body.error, "string");

  const saved = await (await fetch(`${baseUrl}/api/saved`)).json();
  assert.deepEqual(saved, []);
});

test("handles invalid request data gracefully", async (t) => {
  const { savedPath } = await createTempEnv(t);
  const { baseUrl } = await startServer(t, { savedPath });

  const badJson = await fetch(`${baseUrl}/api/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{not-json",
  });
  assert.equal(badJson.status, 400);

  const emptyBody = await fetch(`${baseUrl}/api/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "",
  });
  assert.equal(emptyBody.status, 400);

  const arrayBody = await fetch(`${baseUrl}/api/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(["j1"]),
  });
  assert.equal(arrayBody.status, 400);

  const missingId = await fetch(`${baseUrl}/api/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(missingId.status, 400);

  const blankId = await fetch(`${baseUrl}/api/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobId: "   " }),
  });
  assert.equal(blankId.status, 400);

  const numericId = await fetch(`${baseUrl}/api/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobId: 123 }),
  });
  assert.equal(numericId.status, 400);

  const deleteMissing = await fetch(`${baseUrl}/api/saved/unknown`, {
    method: "DELETE",
  });
  assert.equal(deleteMissing.status, 404);

  const deleteEmpty = await fetch(`${baseUrl}/api/saved/`, {
    method: "DELETE",
  });
  assert.equal(deleteEmpty.status, 400);
});

test("saved jobs persist across restarting the storage layer and server", async (t) => {
  const { savedPath } = await createTempEnv(t);

  // Storage layer restart
  const storeA = createSavedStore(savedPath);
  await storeA.add("j3");
  await storeA.add("j4");
  const storeB = createSavedStore(savedPath);
  assert.deepEqual(await storeB.list(), ["j3", "j4"]);

  // Server restart using the exact same backing JSON file
  const firstServer = await startServer(t, { savedPath });
  const saveRes = await fetch(`${firstServer.baseUrl}/api/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobId: "j8" }),
  });
  assert.equal(saveRes.status, 201);
  await firstServer.close();

  const restartedServer = await startServer(t, { savedPath });
  const getRes = await fetch(`${restartedServer.baseUrl}/api/saved`);
  assert.equal(getRes.status, 200);
  const saved = await getRes.json();
  assert.deepEqual(saved.map((j) => j.id), ["j3", "j4", "j8"]);
});

test("concurrent saves do not overwrite each other", async (t) => {
  const { savedPath } = await createTempEnv(t);
  const { baseUrl } = await startServer(t, { savedPath });

  const responses = await Promise.all(
    ["j1", "j2", "j3", "j4"].map((jobId) =>
      fetch(`${baseUrl}/api/saved`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId }),
      }),
    ),
  );
  assert.ok(responses.every((res) => res.status === 201));

  const saved = await (await fetch(`${baseUrl}/api/saved`)).json();
  assert.deepEqual(saved.map((j) => j.id).sort(), ["j1", "j2", "j3", "j4"]);
});

test("ignores duplicate IDs already present in storage file", async (t) => {
  const { savedPath } = await createTempEnv(t);
  await writeFile(savedPath, JSON.stringify(["j2", "j2", "j7"]), "utf8");

  const { baseUrl } = await startServer(t, { savedPath });
  const saved = await (await fetch(`${baseUrl}/api/saved`)).json();
  assert.deepEqual(saved.map((j) => j.id), ["j2", "j7"]);
});
