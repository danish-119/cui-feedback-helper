"use strict";

const DEFAULT_SETTINGS = Object.freeze({
  submissionMode: "confirm",
  ratingLevel: "5"
});

const $ = (id) => document.getElementById(id);
const els = {
  pageStatus: $("pageStatus"),
  pageStatusText: $("pageStatusText"),
  fillNow: $("fillNowBtn"),
  fillAll: $("fillAllBtn"),
  stop: $("stopBatchBtn"),
  batchBox: $("batchBox"),
  batchCount: $("batchCount"),
  batchBar: $("batchBar"),
  batchFill: $("batchFill"),
  status: $("statusText")
};

let statusTimer = null;
function setStatus(message, isError = false) {
  els.status.textContent = message;
  els.status.classList.toggle("error", isError);
  els.status.classList.add("show");
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => els.status.classList.remove("show"), 3000);
}

async function getActiveTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id ?? null;
}

async function sendToTab(message) {
  const tabId = await getActiveTabId();
  if (tabId == null) {
    throw new Error("No active tab.");
  }
  return chrome.tabs.sendMessage(tabId, message);
}

// ---------------------------------------------------------------- page detection

function setPageState(kind) {
  const labels = {
    survey: "Feedback survey detected",
    list: "Feedback list detected",
    other: "Open the CUOnline Feedback page to begin"
  };
  els.pageStatus.dataset.state = kind;
  els.pageStatusText.textContent = labels[kind];
  els.fillNow.disabled = kind !== "survey";
  els.fillAll.disabled = kind !== "list";
}

async function detectPage() {
  try {
    const res = await sendToTab({ type: "PING" });
    setPageState(res?.page === "survey" ? "survey" : res?.page === "list" ? "list" : "other");
  } catch {
    setPageState("other");
  }
}

// ---------------------------------------------------------------- batch progress

function renderBatch(batch) {
  if (!batch?.running || !Array.isArray(batch.items)) {
    els.batchBox.hidden = true;
    return;
  }
  const total = batch.items.length;
  const done = Math.min(batch.index, total);
  els.batchBox.hidden = false;
  els.batchCount.textContent = `${done} / ${total}`;
  els.batchFill.style.width = `${total ? (done / total) * 100 : 0}%`;
  els.batchBar.setAttribute("aria-valuenow", String(done));
  els.batchBar.setAttribute("aria-valuemax", String(total));
  els.fillAll.disabled = true;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && "cuBatchState" in changes) {
    renderBatch(changes.cuBatchState.newValue);
    if (!changes.cuBatchState.newValue) {
      detectPage();
    }
  }
});

// ---------------------------------------------------------------- settings

async function saveSetting(patch, message = "Saved") {
  try {
    await chrome.storage.sync.set(patch);
    setStatus(message);
  } catch (error) {
    console.error("CUI Feedback Helper: failed to save settings", error);
    setStatus("Could not save settings.", true);
  }
}

async function loadSettings() {
  const items = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  const rating = ["5", "4", "3"].includes(items.ratingLevel) ? items.ratingLevel : "5";
  const mode = items.submissionMode === "auto" ? "auto" : "confirm";
  document.querySelector(`input[name="ratingLevel"][value="${rating}"]`).checked = true;
  document.querySelector(`input[name="submissionMode"][value="${mode}"]`).checked = true;
}

document.querySelectorAll('input[name="ratingLevel"]').forEach((input) => {
  input.addEventListener("change", () => saveSetting({ ratingLevel: input.value }, "Rating saved"));
});

document.querySelectorAll('input[name="submissionMode"]').forEach((input) => {
  input.addEventListener("change", () => saveSetting({ submissionMode: input.value }, "Submit mode saved"));
});

// ---------------------------------------------------------------- actions

els.fillNow.addEventListener("click", async () => {
  try {
    const res = await sendToTab({ type: "RUN_FILL_COMMAND" });
    if (res?.ok) {
      window.close();
    } else {
      setStatus(res?.message || "Nothing to fill on this page.", true);
    }
  } catch {
    setStatus("Open a feedback survey first.", true);
  }
});

els.fillAll.addEventListener("click", async () => {
  els.fillAll.disabled = true;
  try {
    const res = await sendToTab({ type: "START_BATCH_FILL" });
    setStatus(res?.message || "Batch could not start.", !res?.ok);
    if (!res?.ok) {
      els.fillAll.disabled = false;
    }
  } catch {
    setStatus("Open the Feedback list page first.", true);
    els.fillAll.disabled = false;
  }
});

els.stop.addEventListener("click", async () => {
  // Clear state directly so stopping works even if the tab is mid-navigation.
  await chrome.storage.local.remove("cuBatchState");
  try {
    await sendToTab({ type: "STOP_BATCH_FILL" });
  } catch {
    // Tab may be navigating; storage is already cleared.
  }
  setStatus("Batch stopped.");
});

// ---------------------------------------------------------------- init

(async () => {
  await loadSettings();
  const { cuBatchState } = await chrome.storage.local.get({ cuBatchState: null });
  await detectPage();
  renderBatch(cuBatchState);
})();
