"use strict";

const DEFAULT_SETTINGS = Object.freeze({
  submissionMode: "confirm",
  ratingLevel: "5"
});

// Settings from older versions that are no longer used.
const OBSOLETE_KEYS = ["customComments", "feedbackBaseUrl"];

// One-time storage migration on install/update instead of on every page load.
chrome.runtime.onInstalled.addListener(async () => {
  try {
    const stored = await chrome.storage.sync.get(null);
    const next = {};
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      if (stored[key] === undefined) {
        next[key] = value;
      }
    }
    if (Object.keys(next).length) {
      await chrome.storage.sync.set(next);
    }
    const obsolete = OBSOLETE_KEYS.filter((key) => key in stored);
    if (obsolete.length) {
      await chrome.storage.sync.remove(obsolete);
    }
  } catch (error) {
    console.warn("CUI Feedback Helper: settings migration failed", error);
  }
});
