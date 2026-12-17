(() => {
  "use strict";

  // Guard against double injection (e.g. extension reload while the page is open).
  if (window.__cuiFeedbackHelperLoaded) {
    return;
  }
  window.__cuiFeedbackHelperLoaded = true;

  const LOG_PREFIX = "CUI Feedback Helper:";
  const DEBUG = false;

  const DEFAULT_SETTINGS = Object.freeze({
    submissionMode: "confirm",
    ratingLevel: "5"
  });

  const COUNTDOWN_SECONDS = 3;
  const POST_SUBMIT_FALLBACK_MS = 5000;
  const BATCH_STALE_MS = 30 * 60 * 1000;

  const COMMENTS = Object.freeze({
    instructor: [
      "{instructor} explained concepts clearly and made {course} engaging.",
      "I appreciated {instructor}'s supportive teaching style throughout {course}.",
      "{instructor} kept lectures interactive and practical in {course}.",
      "A professional and motivating learning experience with {instructor} in {course}.",
      "{instructor} was well prepared and always willing to answer questions."
    ],
    course: [
      "{course} was well structured and useful for practical learning.",
      "The flow and content of {course} made difficult topics easier to understand.",
      "I found {course} informative, relevant, and properly paced.",
      "The design and delivery of {course} supported effective learning."
    ],
    generic: [
      "The learning experience was good overall and the course objectives were clear.",
      "Overall, the teaching and course organization met expectations.",
      "The course was well organized and the material was relevant."
    ]
  });

  const state = {
    busy: false,
    countdownTimer: null,
    fallbackTimer: null,
    ui: null
  };

  // ---------------------------------------------------------------- utilities

  function log(...args) {
    if (DEBUG) {
      console.log(LOG_PREFIX, ...args);
    }
  }

  function warn(...args) {
    console.warn(LOG_PREFIX, ...args);
  }

  function clean(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function textOf(el) {
    return clean(el?.textContent);
  }

  function pickRandom(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  function isVisible(el) {
    return Boolean(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  }

  async function getSettings() {
    try {
      const items = await chrome.storage.sync.get(DEFAULT_SETTINGS);
      return {
        submissionMode: items.submissionMode === "auto" ? "auto" : "confirm",
        ratingLevel: ["5", "4", "3"].includes(items.ratingLevel) ? items.ratingLevel : "5"
      };
    } catch (error) {
      warn("Could not read settings, using defaults.", error);
      return { ...DEFAULT_SETTINGS };
    }
  }

  // ---------------------------------------------------------------- page routing

  function isFeedbackPage() {
    return /\/Feedback(\/|$)/i.test(location.pathname);
  }

  function isSurveyPage() {
    return /\/Feedback\/Survey\//i.test(location.pathname);
  }

  function defaultListUrl() {
    const m = location.pathname.match(/^(.*?\/Feedback)(\/|$)/i);
    return `${location.origin}${m ? m[1] : "/Feedback"}/`;
  }

  function normalizeBaseUrl(url) {
    try {
      const parsed = new URL(String(url || "").trim() || defaultListUrl(), location.origin);
      if (parsed.protocol !== "https:" || parsed.origin !== location.origin) {
        return defaultListUrl();
      }
      parsed.hash = "";
      parsed.search = "";
      return parsed.href.endsWith("/") ? parsed.href : `${parsed.href}/`;
    } catch {
      return defaultListUrl();
    }
  }

  function currentPageUrl() {
    return normalizeBaseUrl(`${location.origin}${location.pathname}`);
  }

  function isMainFeedbackPage(baseUrl) {
    return currentPageUrl().toLowerCase() === normalizeBaseUrl(baseUrl).toLowerCase();
  }

  // ---------------------------------------------------------------- UI (shadow DOM, isolated from page CSS)

  const UI_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "Segoe UI", system-ui, -apple-system, Arial, sans-serif; }
    .stack { position: fixed; right: 20px; bottom: 20px; z-index: 2147483647;
      display: flex; flex-direction: column; align-items: flex-end; gap: 10px; max-width: calc(100vw - 40px); }
    button { font: inherit; cursor: pointer; border: none; border-radius: 8px; padding: 8px 12px; font-weight: 600; font-size: 13px; }
    button:focus-visible { outline: 2px solid #93c5fd; outline-offset: 2px; }
    .toast { background: #1e3a8a; color: #fff; padding: 10px 12px; border-radius: 10px; font-size: 12px;
      box-shadow: 0 8px 22px rgba(15,23,42,.24); max-width: 320px; line-height: 1.4; }
    .toast.error { background: #7f1d1d; }
    .card { width: 340px; max-width: 100%; background: #fff; color: #0f172a; border: 1px solid #bfdbfe;
      border-radius: 14px; box-shadow: 0 12px 30px rgba(15,23,42,.2); padding: 14px; font-size: 13px; }
    .card.dark { background: #0f172a; color: #fff; border-color: #0f172a; width: 240px; }
    .title { font-size: 15px; font-weight: 700; margin-bottom: 10px; }
    .summary { background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 10px; padding: 10px;
      margin-bottom: 12px; line-height: 1.45; }
    .summary p { margin: 0 0 4px; }
    .summary .comment { margin-top: 6px; white-space: pre-wrap; word-break: break-word; color: #334155; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .ok { background: #16a34a; color: #fff; }
    .muted { background: #64748b; color: #fff; }
    .danger { background: #ef4444; color: #fff; }
  `;

  function getUi() {
    if (state.ui && state.ui.host.isConnected) {
      return state.ui;
    }
    const host = document.createElement("cui-feedback-helper");
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = UI_CSS;
    const stack = document.createElement("div");
    stack.className = "stack";
    root.append(style, stack);
    document.documentElement.appendChild(host);
    state.ui = { host, root, stack, toast: null, panel: null };
    return state.ui;
  }

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    node.append(...children);
    return node;
  }

  function showToast(message, isError = false, durationMs = 4000) {
    const ui = getUi();
    ui.toast?.remove();
    const toast = el("div", { className: `toast${isError ? " error" : ""}`, textContent: message });
    toast.setAttribute("role", "status");
    ui.stack.prepend(toast);
    ui.toast = toast;
    setTimeout(() => {
      if (ui.toast === toast) {
        toast.remove();
        ui.toast = null;
      }
    }, durationMs);
  }

  function closePanel() {
    if (state.countdownTimer) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }
    if (state.ui?.panel) {
      state.ui.panel.remove();
      state.ui.panel = null;
    }
  }

  function showPanel(panel) {
    closePanel();
    const ui = getUi();
    ui.stack.append(panel);
    ui.panel = panel;
  }

  function startCountdown({ onComplete, onCancel, label = "Submitting" }) {
    let timeLeft = COUNTDOWN_SECONDS;
    const text = el("div", { className: "title", textContent: `${label} in ${timeLeft}…` });
    const cancel = el("button", { className: "danger", type: "button", textContent: "Cancel" });
    const card = el("div", { className: "card dark" }, [text, el("div", { className: "actions" }, [cancel])]);
    card.setAttribute("role", "alert");

    cancel.addEventListener("click", () => {
      closePanel();
      onCancel?.();
    });

    showPanel(card);
    state.countdownTimer = setInterval(() => {
      timeLeft -= 1;
      if (timeLeft > 0) {
        text.textContent = `${label} in ${timeLeft}…`;
        return;
      }
      closePanel();
      onComplete();
    }, 1000);
  }

  function showSummary({ selectedCount, comments, onConfirm, onCancel, onReset }) {
    const preview = comments.length
      ? comments.map((c) => (c.length > 140 ? `${c.slice(0, 140)}…` : c)).join("\n\n")
      : "No comment box found.";

    const confirm = el("button", { className: "ok", type: "button", textContent: "Submit" });
    const later = el("button", { className: "muted", type: "button", textContent: "Not now" });
    const reset = el("button", { className: "danger", type: "button", textContent: "Reset form" });

    const card = el("div", { className: "card" }, [
      el("div", { className: "title", textContent: "Feedback summary" }),
      el("div", { className: "summary" }, [
        el("p", {}, [el("strong", { textContent: "Questions rated: " }), String(selectedCount)]),
        el("p", {}, [el("strong", { textContent: "Comment preview:" })]),
        el("div", { className: "comment", textContent: preview })
      ]),
      el("div", { className: "actions" }, [confirm, later, reset])
    ]);
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Feedback summary");

    confirm.addEventListener("click", () => { closePanel(); onConfirm(); });
    later.addEventListener("click", () => { closePanel(); onCancel?.(); });
    reset.addEventListener("click", () => { closePanel(); onReset(); });

    showPanel(card);
    confirm.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- detection

  function findLabelValue(patterns) {
    // Only look at short, leaf-ish elements so we never match a whole page section.
    const nodes = document.querySelectorAll("label, span, td, th, p, strong, b, h1, h2, h3, h4, h5, li, dt, dd, div");
    for (const node of nodes) {
      if (node.closest("cui-feedback-helper")) {
        continue;
      }
      const text = textOf(node);
      if (!text || text.length > 120) {
        continue;
      }
      for (const pattern of patterns) {
        const match = text.match(pattern);
        const value = clean(match?.[1]);
        if (value && value.length >= 2 && value.length <= 80) {
          return value;
        }
      }
    }
    return "";
  }

  function detectCourseInfo(batchItem) {
    let course = clean(batchItem?.courseName);
    let instructor = clean(batchItem?.instructorName);

    if (!course || /^unknown/i.test(course)) {
      course = findLabelValue([/^course(?:\s*title|\s*name)?\s*:\s*(.+)$/i, /^subject\s*:\s*(.+)$/i]);
    }
    if (!instructor || /^unknown/i.test(instructor)) {
      instructor = findLabelValue([
        /^(?:instructor|teacher|faculty(?:\s*member)?|teacher\s*name|instructor\s*name)\s*:\s*(.+)$/i
      ]);
    }

    const info = { course, instructor };
    log("Detected course/instructor", info);
    return info;
  }

  // ---------------------------------------------------------------- ratings

  function radioLabelText(radio) {
    const parts = [radio.title, radio.getAttribute("aria-label"), radio.value];
    const sibling = radio.nextElementSibling;
    if (sibling?.tagName === "LABEL") {
      parts.push(sibling.title, textOf(sibling));
    } else if (radio.id) {
      const linked = document.querySelector(`label[for="${CSS.escape(radio.id)}"]`);
      parts.push(linked?.title, textOf(linked));
    }
    parts.push(textOf(radio.closest("label")));
    const next = radio.nextSibling;
    if (next && (next.nodeType === Node.TEXT_NODE || next.nodeType === Node.ELEMENT_NODE)) {
      parts.push(clean(next.textContent));
    }
    return parts.filter(Boolean).join(" ").toLowerCase();
  }

  function ratingPatterns(level) {
    // An explicit score such as "Excellent ( 5 )" is the most reliable signal, so it is tried first.
    const score = new RegExp(`\\(\\s*${level}\\s*\\)`);
    if (level === "4") {
      return [score, /\b(?:v\.?|very)\s*good\b/, /(?<!strongly\s)\bagree\b/];
    }
    if (level === "3") {
      return [score, /(?<!v\.|v\.\s|very\s)\bgood\b/, /\baverage\b/, /\bneutral\b/];
    }
    return [score, /\bexcellent\b/, /\bstrongly\s*agree\b/, /\boutstanding\b/];
  }

  function pickRadio(radios, level) {
    // Patterns are tried in priority order, so "good" wins over "very good" for level 4.
    for (const pattern of ratingPatterns(level)) {
      const hit = radios.find((radio) => {
        const label = radioLabelText(radio);
        return pattern.test(label) && !/\bdis\s*agree\b/.test(label);
      });
      if (hit) {
        return hit;
      }
    }

    const wanted = Number.parseInt(level, 10);
    const numeric = radios
      .map((radio) => ({ radio, score: Number.parseInt(String(radio.value).replace(/\D+/g, ""), 10) }))
      .filter((entry) => !Number.isNaN(entry.score));
    if (numeric.length) {
      const exact = numeric.find((entry) => entry.score === wanted);
      if (exact) {
        return exact.radio;
      }
      return numeric.sort((a, b) => Math.abs(a.score - wanted) - Math.abs(b.score - wanted))[0].radio;
    }

    // Unknown labels: map the level onto the scale by position (assume worst → best unless reversed).
    const ordered = /excellent|strongly\s*agree|outstanding/.test(radioLabelText(radios[0]))
      ? [...radios].reverse()
      : radios;
    const position = Math.round(((wanted - 1) / 4) * (ordered.length - 1));
    return ordered[Math.min(Math.max(position, 0), ordered.length - 1)];
  }

  function getRadioGroups() {
    const groups = new Map();
    document.querySelectorAll("input[type='radio']").forEach((radio) => {
      if (radio.disabled || radio.closest("cui-feedback-helper")) {
        return;
      }
      const key = radio.name
        ? `name:${radio.form ? Array.from(document.forms).indexOf(radio.form) : "-"}:${radio.name}`
        : radio.closest("fieldset, tr, .rating, li") || radio.parentElement;
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key).push(radio);
    });
    return Array.from(groups.values());
  }

  function fillRatings(level) {
    let count = 0;
    for (const radios of getRadioGroups()) {
      const radio = pickRadio(radios, level);
      if (!radio) {
        continue;
      }
      if (!radio.checked) {
        // A real click fires click/input/change, which page validators listen for.
        radio.click();
        if (!radio.checked) {
          radio.checked = true;
          radio.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }
      count += 1;
    }
    log(`Rated ${count} questions at level ${level}`);
    return count;
  }

  // ---------------------------------------------------------------- comments

  function getCommentBoxes() {
    const preferred = document.querySelector("#txtcomments, textarea[name='comments']");
    const all = Array.from(document.querySelectorAll("textarea"))
      .filter((box) => !box.disabled && !box.readOnly && isVisible(box));
    if (preferred && !all.includes(preferred)) {
      all.unshift(preferred);
    }
    return all;
  }

  function contextFor(box) {
    const bits = [box.name, box.id, box.placeholder, box.getAttribute("aria-label")];
    if (box.id) {
      bits.push(textOf(document.querySelector(`label[for="${CSS.escape(box.id)}"]`)));
    }
    bits.push(textOf(box.closest("tr, .form-group, fieldset, div")?.querySelector("label, th, td, legend, h3, h4")));
    return bits.filter(Boolean).join(" ").toLowerCase();
  }

  function personalize(template, info) {
    const instructor = info.instructor || "The instructor";
    return template
      .replace(/^\{instructor\}/, instructor)
      .replace(/\{instructor\}'s/gi, info.instructor ? `${info.instructor}'s` : "the instructor's")
      .replace(/\{instructor\}/gi, info.instructor || "the instructor")
      .replace(/^\{course\}/, info.course || "The course")
      .replace(/\{course\}/gi, info.course || "the course")
      .replace(/\s+/g, " ")
      .trim();
  }

  function buildComment(box, info, used) {
    const ctx = contextFor(box);
    let pool;
    if (/instructor|teacher|faculty|professor/.test(ctx)) {
      pool = COMMENTS.instructor;
    } else if (/course|subject|content/.test(ctx)) {
      pool = COMMENTS.course;
    } else {
      pool = [...COMMENTS.instructor, ...COMMENTS.course, ...COMMENTS.generic];
    }
    const fresh = pool.filter((t) => !used.has(t));
    const template = pickRandom(fresh.length ? fresh : pool);
    used.add(template);
    return personalize(template, info);
  }

  function setValue(box, value) {
    // Use the native setter so frameworks that track value (React etc.) notice the change.
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    if (setter) {
      setter.call(box, value);
    } else {
      box.value = value;
    }
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function fitComment(box, comment) {
    const max = box.maxLength > 0 ? box.maxLength : Infinity;
    if (comment.length <= max) {
      return comment;
    }
    const fallback = COMMENTS.generic.find((t) => t.length <= max);
    return fallback || `${comment.slice(0, Math.max(0, max - 1)).replace(/\s+\S*$/, "")}.`;
  }

  function fillComments(info) {
    const used = new Set();
    return getCommentBoxes().map((box) => {
      const comment = fitComment(box, buildComment(box, info, used));
      setValue(box, comment);
      return comment;
    });
  }

  // ---------------------------------------------------------------- form helpers

  function getSubmitButton() {
    const firstRadio = document.querySelector("input[type='radio']");
    const scope = firstRadio?.form || document;
    return (
      document.querySelector("#SubmitBtn") ||
      scope.querySelector("button[type='submit'], input[type='submit']") ||
      Array.from(scope.querySelectorAll("button, input[type='button']"))
        .find((b) => /submit|save/i.test(b.textContent || b.value)) ||
      null
    );
  }

  function resetForm() {
    document.querySelectorAll("input[type='radio']:checked").forEach((radio) => {
      if (radio.closest("cui-feedback-helper")) {
        return;
      }
      radio.checked = false;
      radio.dispatchEvent(new Event("change", { bubbles: true }));
    });
    getCommentBoxes().forEach((box) => setValue(box, ""));
    closePanel();
    showToast("Form reset.");
  }

  // ---------------------------------------------------------------- fill

  async function fillForm({ trigger = "manual", batchItem = null, forceAuto = false, onBeforeSubmit, onCancel } = {}) {
    if (!isSurveyPage()) {
      showToast("Open a feedback survey to fill it.", true);
      return false;
    }
    if (state.busy) {
      return false;
    }
    state.busy = true;

    try {
      const settings = await getSettings();
      let item = batchItem;
      if (!item) {
        const { cuSurveyInfo } = await chrome.storage.local.get({ cuSurveyInfo: {} }).catch(() => ({ cuSurveyInfo: {} }));
        item = cuSurveyInfo?.[location.pathname.toLowerCase()] || null;
      }
      const info = detectCourseInfo(item);
      const selectedCount = fillRatings(settings.ratingLevel);
      const comments = fillComments(info);
      const submitBtn = getSubmitButton();

      log("Filled form", { trigger, selectedCount, comments });

      if (!selectedCount && !comments.length) {
        showToast("No feedback questions found on this page.", true);
        return false;
      }
      if (!submitBtn) {
        showToast("Form filled, but the submit button was not found. Please submit manually.", true, 6000);
        return false;
      }

      const submit = async () => {
        try {
          await onBeforeSubmit?.();
        } finally {
          submitBtn.click();
        }
      };

      if (forceAuto || settings.submissionMode === "auto") {
        startCountdown({ onComplete: submit, onCancel });
      } else {
        showSummary({ selectedCount, comments, onConfirm: submit, onCancel, onReset: resetForm });
      }
      return true;
    } catch (error) {
      warn("Fill failed", error);
      showToast("Something went wrong while filling the form.", true);
      return false;
    } finally {
      state.busy = false;
    }
  }

  // ---------------------------------------------------------------- batch mode

  async function getBatch() {
    try {
      const { cuBatchState } = await chrome.storage.local.get({ cuBatchState: null });
      return cuBatchState;
    } catch {
      return null;
    }
  }

  function saveBatch(batch) {
    return batch ? chrome.storage.local.set({ cuBatchState: batch }) : chrome.storage.local.remove("cuBatchState");
  }

  async function endBatch(message, isError = false) {
    clearTimeout(state.fallbackTimer);
    closePanel();
    await saveBatch(null);
    showToast(message, isError, 6000);
  }

  function cleanCourse(text) {
    return clean(text).replace(/\(\s*([^)]*?)\s*\)/g, "($1)");
  }

  function cleanInstructor(text) {
    // "Syed Hamed Raza(VF-CS)" -> "Syed Hamed Raza"
    return clean(text).replace(/\s*\([^)]*\)\s*$/, "");
  }

  function surveyUrlFromNode(node) {
    if (node.tagName === "A" && node.href) {
      return node.href;
    }
    const m = (node.getAttribute("onclick") || "").match(/['"]((?:https?:\/\/[^'"]+)?\/[^'"]*Feedback\/Survey\/[^'"]+)['"]/i);
    try {
      return m ? new URL(m[1], location.origin).href : "";
    } catch {
      return "";
    }
  }

  function findAvailableSurveys({ includeAll = false } = {}) {
    const items = [];
    const seen = new Set();

    for (const table of document.querySelectorAll("table")) {
      const headerRow = table.querySelector("thead tr") || table.querySelector("tr");
      const headers = Array.from(headerRow?.querySelectorAll("th, td") || []).map((c) => textOf(c).toLowerCase());
      const idx = (re) => headers.findIndex((h) => re.test(h));

      const statusIndex = idx(/status/);
      if (statusIndex === -1) {
        continue;
      }
      const serialIndex = idx(/serial|s\.?\s*no|^#$/);
      const courseIndex = idx(/course/);
      const facultyIndex = idx(/faculty|instructor|teacher/);

      for (const row of table.querySelectorAll("tr")) {
        if (row === headerRow) {
          continue;
        }
        const cells = row.querySelectorAll("td");
        if (!cells.length) {
          continue;
        }
        const status = textOf(cells[statusIndex]).toLowerCase();
        const available = /\bavailable\b/.test(status) && !/unavailable|not\s+available/.test(status);
        if (!available && !includeAll) {
          continue;
        }

        // CUI puts the link on the row itself: <tr onclick="window.location='/Feedback/Survey/2'">
        const url = [row, ...row.querySelectorAll("a[href], [onclick]")]
          .map(surveyUrlFromNode)
          .find((href) => {
            try {
              const u = new URL(href);
              return u.origin === location.origin && /\/Feedback\/Survey\//i.test(u.pathname);
            } catch {
              return false;
            }
          });

        if (!url || seen.has(url)) {
          continue;
        }
        seen.add(url);

        items.push({
          serialNo: serialIndex >= 0 ? textOf(cells[serialIndex]) : "",
          courseName: courseIndex >= 0 ? cleanCourse(textOf(cells[courseIndex])) : "",
          instructorName: facultyIndex >= 0 ? cleanInstructor(textOf(cells[facultyIndex])) : "",
          surveyUrl: url,
          available
        });
      }
    }
    return items;
  }

  async function startBatch() {
    if (isSurveyPage()) {
      return { ok: false, message: "Open the feedback list (not a single survey) to start batch fill." };
    }
    const items = findAvailableSurveys();
    if (!items.length) {
      return { ok: false, message: "No Available surveys found in the feedback table." };
    }
    const batch = {
      running: true,
      baseUrl: currentPageUrl(),
      items,
      index: 0,
      phase: "navigate",
      failed: 0,
      startedAt: Date.now()
    };
    await saveBatch(batch);
    showToast(`Batch started: ${items.length} survey(s) found.`);
    // Navigate after replying so the popup receives the response.
    setTimeout(() => goToCurrentItem(batch), 600);
    return { ok: true, message: `Batch started for ${items.length} survey(s).` };
  }

  async function goToCurrentItem(batch) {
    if (batch.index >= batch.items.length) {
      const done = batch.items.length - batch.failed;
      await endBatch(
        batch.failed
          ? `Batch finished: ${done} submitted, ${batch.failed} need attention.`
          : `Batch finished: all ${done} survey(s) submitted.`,
        batch.failed > 0
      );
      return;
    }
    const item = batch.items[batch.index];
    showToast(`Opening survey ${batch.index + 1} of ${batch.items.length}…`);
    location.href = item.surveyUrl;
  }

  async function advance(batch, failed = false) {
    const next = { ...batch, index: batch.index + 1, phase: "navigate", failed: batch.failed + (failed ? 1 : 0) };
    await saveBatch(next);
    return next;
  }

  async function resumeBatch(batch) {
    if (Date.now() - (batch.startedAt || 0) > BATCH_STALE_MS) {
      await endBatch("Previous batch expired and was cleared.", true);
      return true;
    }

    const baseUrl = normalizeBaseUrl(batch.baseUrl);
    const item = batch.items[batch.index];

    if (isSurveyPage()) {
      if (batch.phase === "submitted") {
        // We came back to a survey after submitting: the server likely rejected it. Skip it.
        warn("Survey still open after submit; skipping.", item);
        await advance(batch, true);
        location.href = baseUrl;
        return true;
      }

      const ok = await fillForm({
        trigger: "batch",
        batchItem: item,
        forceAuto: true,
        onBeforeSubmit: async () => {
          await saveBatch({ ...batch, phase: "submitted" });
          // If the form submits via AJAX and the page does not navigate, go back ourselves.
          state.fallbackTimer = setTimeout(() => { location.href = baseUrl; }, POST_SUBMIT_FALLBACK_MS);
        },
        onCancel: () => endBatch("Batch stopped.", true)
      });

      if (!ok) {
        await advance(batch, true);
        setTimeout(() => { location.href = baseUrl; }, 2500);
      } else {
        showToast(`Survey ${batch.index + 1} of ${batch.items.length}`);
      }
      return true;
    }

    if (batch.phase === "submitted") {
      batch = await advance(batch);
    }

    if (isMainFeedbackPage(baseUrl) || batch.phase === "navigate") {
      await goToCurrentItem(batch);
      return true;
    }

    location.href = baseUrl;
    return true;
  }

  // ---------------------------------------------------------------- wiring

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    switch (message?.type) {
      case "PING":
        sendResponse({ ok: true, page: isSurveyPage() ? "survey" : isFeedbackPage() ? "list" : "other" });
        return false;
      case "RUN_FILL_COMMAND":
        fillForm({ trigger: "command" }).then((ok) => sendResponse({ ok, message: ok ? "Form filled." : "Nothing to fill." }));
        return true;
      case "START_BATCH_FILL":
        startBatch()
          .then(sendResponse)
          .catch((error) => {
            warn("Batch start failed", error);
            sendResponse({ ok: false, message: "Could not start batch fill." });
          });
        return true;
      case "STOP_BATCH_FILL":
        clearTimeout(state.fallbackTimer);
        endBatch("Batch stopped.", true).then(() => sendResponse({ ok: true, message: "Batch fill stopped." }));
        return true;
      default:
        return false;
    }
  });

  async function rememberSurveyInfo() {
    const info = {};
    for (const item of findAvailableSurveys({ includeAll: true })) {
      info[new URL(item.surveyUrl).pathname.toLowerCase()] = {
        courseName: item.courseName,
        instructorName: item.instructorName
      };
    }
    if (Object.keys(info).length) {
      await chrome.storage.local.set({ cuSurveyInfo: info }).catch(() => {});
    }
  }

  async function init() {
    if (!isFeedbackPage()) {
      return;
    }
    if (!isSurveyPage()) {
      rememberSurveyInfo();
    }
    const batch = await getBatch();
    if (batch?.running) {
      await resumeBatch(batch);
      return;
    }
    if (isSurveyPage()) {
      fillForm({ trigger: "load" });
    }
  }

  // At document_idle the load event may already have fired, so don't rely on it.
  if (document.readyState === "complete") {
    init();
  } else {
    window.addEventListener("load", init, { once: true });
  }
})();
