const jobsListEl = document.getElementById("jobs");
const savedListEl = document.getElementById("saved-list");
const jobsEmptyEl = document.getElementById("jobs-empty");
const savedEmptyEl = document.getElementById("saved-empty");
const jobsCountEl = document.getElementById("jobs-count");
const savedCountEl = document.getElementById("saved-count");
const introSummaryEl = document.getElementById("intro-summary");
const headerSavedLinkEl = document.getElementById("header-saved-link");
const headerSavedCountEl = document.getElementById("header-saved-count");
const searchInputEl = document.getElementById("search");
const clearSearchEl = document.getElementById("clear-search");
const emptyClearSearchEl = document.getElementById("empty-clear-search");
const errorBannerEl = document.getElementById("error-banner");
const errorMessageEl = document.getElementById("error-message");
const retryButtonEl = document.getElementById("retry-button");
const dismissErrorEl = document.getElementById("dismiss-error");
const toastEl = document.getElementById("toast");

const SVG_NS = "http://www.w3.org/2000/svg";

const state = {
  jobs: [],
  totalJobs: 0,
  savedJobs: [],
  savedIds: new Set(),
  pendingSaveIds: new Set(),
  pendingRemoveIds: new Set(),
  query: "",
  loadingInitial: true,
};

let searchTimer = null;
let searchController = null;
let toastTimer = null;

function createSvgIcon(paths, size = 15, filled = false) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", filled ? "currentColor" : "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function getInitials(company) {
  const words = String(company ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function getToneClass(company) {
  let sum = 0;
  for (const ch of String(company ?? "")) {
    sum += ch.charCodeAt(0);
  }
  return `tone-${(sum % 4) + 1}`;
}

function formatStipend(stipend) {
  return `₹${Number(stipend).toLocaleString("en-IN")} / month`;
}

function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function showError(message, { canRetry = false } = {}) {
  errorMessageEl.textContent = message;
  retryButtonEl.hidden = !canRetry;
  errorBannerEl.hidden = false;
}

function clearError() {
  errorBannerEl.hidden = true;
  errorMessageEl.textContent = "";
  retryButtonEl.hidden = true;
}

function showToast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
    toastEl.textContent = "";
  }, 2800);
}

async function readErrorMessage(response, fallback) {
  try {
    const data = await response.json();
    if (data && typeof data.error === "string" && data.error.trim()) {
      return data.error;
    }
  } catch {
    // Use fallback when body is not JSON.
  }
  return fallback;
}

function renderSkeletons(target, count) {
  target.innerHTML = "";
  for (let i = 0; i < count; i += 1) {
    const li = document.createElement("li");
    li.className = "skeleton-card";
    li.setAttribute("aria-hidden", "true");

    const square = document.createElement("div");
    square.className = "skeleton-square";

    const lines = document.createElement("div");
    lines.className = "skeleton-lines";

    const line1 = document.createElement("div");
    line1.className = "skeleton-line medium";

    const line2 = document.createElement("div");
    line2.className = "skeleton-line short";

    lines.append(line1, line2);
    li.append(square, lines);
    target.append(li);
  }
}

function buildJobIdentity(job, { includeStipend = true } = {}) {
  const main = document.createElement("div");
  main.className = "job-main";

  const mark = document.createElement("div");
  mark.className = `company-mark ${getToneClass(job.company)}`;
  mark.textContent = getInitials(job.company);
  mark.setAttribute("aria-hidden", "true");

  const info = document.createElement("div");
  info.className = "job-info";

  const title = document.createElement("h3");
  title.className = "job-title";
  title.textContent = job.title;

  const company = document.createElement("p");
  company.className = "job-company";
  company.textContent = job.company;

  const meta = document.createElement("div");
  meta.className = "job-meta";

  const location = document.createElement("span");
  location.textContent = job.location;
  meta.append(location);

  if (includeStipend) {
    const dot = document.createElement("span");
    dot.setAttribute("aria-hidden", "true");
    dot.textContent = "·";

    const stipend = document.createElement("span");
    stipend.textContent = formatStipend(job.stipend);

    meta.append(dot, stipend);
  }

  info.append(title, company, meta);
  main.append(mark, info);
  return main;
}

function renderSummary() {
  const savedCount = state.savedJobs.length;
  headerSavedCountEl.textContent = String(savedCount);
  headerSavedLinkEl.classList.toggle("has-saved", savedCount > 0);
  headerSavedLinkEl.setAttribute(
    "aria-label",
    `Jump to saved jobs (${savedCount} saved)`,
  );

  if (state.loadingInitial) {
    jobsCountEl.textContent = "—";
    savedCountEl.textContent = "—";
    introSummaryEl.textContent = "Loading opportunities…";
    return;
  }

  jobsCountEl.textContent = state.query
    ? `${state.jobs.length} of ${state.totalJobs}`
    : pluralize(state.jobs.length, "role");
  savedCountEl.textContent = `${savedCount} saved`;
  introSummaryEl.textContent = `${pluralize(state.totalJobs, "open role")} · ${savedCount} saved`;
}

function renderJobsList() {
  clearSearchEl.hidden = !state.query;

  if (state.loadingInitial) {
    jobsEmptyEl.hidden = true;
    renderSkeletons(jobsListEl, 4);
    return;
  }

  jobsListEl.innerHTML = "";

  if (state.jobs.length === 0) {
    jobsEmptyEl.hidden = false;
    return;
  }

  jobsEmptyEl.hidden = true;

  for (const job of state.jobs) {
    const li = document.createElement("li");
    li.className = "job-card";

    const identity = buildJobIdentity(job, { includeStipend: true });

    const isSaved = state.savedIds.has(job.id);
    const isBusy = state.pendingSaveIds.has(job.id);

    const button = document.createElement("button");
    button.type = "button";
    button.className = `btn ${isSaved ? "btn-saved" : "btn-secondary"}${isBusy ? " btn-busy" : ""}`;
    button.disabled = isSaved || isBusy;
    button.setAttribute("aria-pressed", String(isSaved));
    button.setAttribute(
      "aria-label",
      isSaved
        ? `${job.title} at ${job.company} is saved`
        : `Save ${job.title} at ${job.company}`,
    );

    if (isSaved) {
      button.append(
        createSvgIcon(["m20 6-11 11-5-5"], 15, false),
        document.createTextNode("Saved"),
      );
    } else if (isBusy) {
      button.textContent = "Saving…";
    } else {
      button.append(
        createSvgIcon(["m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"], 15, false),
        document.createTextNode("Save"),
      );
      button.addEventListener("click", () => handleSave(job));
    }

    li.append(identity, button);
    jobsListEl.append(li);
  }
}

function renderSavedList() {
  if (state.loadingInitial) {
    savedEmptyEl.hidden = true;
    renderSkeletons(savedListEl, 2);
    return;
  }

  savedListEl.innerHTML = "";

  if (state.savedJobs.length === 0) {
    savedEmptyEl.hidden = false;
    return;
  }

  savedEmptyEl.hidden = true;

  for (const job of state.savedJobs) {
    const li = document.createElement("li");
    li.className = "job-card job-card-saved";

    const identity = buildJobIdentity(job, { includeStipend: false });

    const footer = document.createElement("div");
    footer.className = "saved-card-footer";

    const stipend = document.createElement("span");
    stipend.className = "saved-stipend";
    stipend.textContent = formatStipend(job.stipend);

    const isBusy = state.pendingRemoveIds.has(job.id);
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = `btn btn-remove${isBusy ? " btn-busy" : ""}`;
    removeBtn.disabled = isBusy;
    removeBtn.textContent = isBusy ? "Removing…" : "Remove";
    removeBtn.setAttribute(
      "aria-label",
      `Remove ${job.title} at ${job.company} from saved jobs`,
    );
    removeBtn.addEventListener("click", () => handleRemove(job));

    footer.append(stipend, removeBtn);
    li.append(identity, footer);
    savedListEl.append(li);
  }
}

function render() {
  renderSummary();
  renderJobsList();
  renderSavedList();
}

async function fetchJobs(query = "", { signal } = {}) {
  const url = query
    ? `/api/jobs?q=${encodeURIComponent(query)}`
    : "/api/jobs";
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Could not load available jobs."));
  }
  return res.json();
}

async function fetchSavedJobs() {
  const res = await fetch("/api/saved");
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Could not load saved jobs."));
  }
  return res.json();
}

async function loadInitialData() {
  state.loadingInitial = true;
  clearError();
  render();

  try {
    const [jobs, savedJobs] = await Promise.all([
      fetchJobs(state.query),
      fetchSavedJobs(),
    ]);
    state.jobs = jobs;
    state.totalJobs = state.query ? state.totalJobs || jobs.length : jobs.length;
    state.savedJobs = savedJobs;
    state.savedIds = new Set(savedJobs.map((job) => job.id));
    state.loadingInitial = false;
    render();
  } catch (err) {
    state.loadingInitial = false;
    render();
    showError(err.message || "Could not load jobs right now.", { canRetry: true });
  }
}

async function handleSearch(rawValue) {
  const query = rawValue.trim();
  state.query = query;
  clearSearchEl.hidden = !rawValue;

  if (searchController) {
    searchController.abort();
  }
  searchController = new AbortController();

  try {
    const jobs = await fetchJobs(query, { signal: searchController.signal });
    state.jobs = jobs;
    if (!query) {
      state.totalJobs = jobs.length;
    }
    clearError();
    renderSummary();
    renderJobsList();
  } catch (err) {
    if (err.name === "AbortError") return;
    showError(err.message || "Could not filter jobs right now.");
  }
}

async function handleSave(job) {
  if (state.savedIds.has(job.id) || state.pendingSaveIds.has(job.id)) {
    return;
  }

  state.pendingSaveIds.add(job.id);
  clearError();
  renderJobsList();

  try {
    const res = await fetch("/api/saved", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jobId: job.id }),
    });

    if (!res.ok) {
      throw new Error(await readErrorMessage(res, "Could not save this job."));
    }

    const payload = await res.json();
    const resolvedJob = payload.job ?? job;

    if (!state.savedIds.has(resolvedJob.id)) {
      state.savedJobs = [...state.savedJobs, resolvedJob];
      state.savedIds.add(resolvedJob.id);
    }

    showToast(
      payload.alreadySaved
        ? `${resolvedJob.title} is already saved.`
        : `Saved ${resolvedJob.title}.`,
    );
  } catch (err) {
    showError(err.message || "Could not save this job. Please try again.");
  } finally {
    state.pendingSaveIds.delete(job.id);
    render();
  }
}

async function handleRemove(job) {
  if (state.pendingRemoveIds.has(job.id)) {
    return;
  }

  state.pendingRemoveIds.add(job.id);
  clearError();
  renderSavedList();

  try {
    const res = await fetch(`/api/saved/${encodeURIComponent(job.id)}`, {
      method: "DELETE",
    });

    if (!res.ok && res.status !== 404) {
      throw new Error(await readErrorMessage(res, "Could not remove this job."));
    }

    state.savedJobs = state.savedJobs.filter((item) => item.id !== job.id);
    state.savedIds.delete(job.id);

    showToast(`Removed ${job.title}.`);
  } catch (err) {
    showError(err.message || "Could not remove this job. Please try again.");
  } finally {
    state.pendingRemoveIds.delete(job.id);
    render();
  }
}

function resetSearch() {
  searchInputEl.value = "";
  if (searchTimer) clearTimeout(searchTimer);
  handleSearch("");
  searchInputEl.focus();
}

searchInputEl.addEventListener("input", () => {
  const value = searchInputEl.value;
  clearSearchEl.hidden = !value;
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => handleSearch(value), 160);
});

clearSearchEl.addEventListener("click", resetSearch);
emptyClearSearchEl.addEventListener("click", resetSearch);
retryButtonEl.addEventListener("click", loadInitialData);
dismissErrorEl.addEventListener("click", clearError);

loadInitialData();
