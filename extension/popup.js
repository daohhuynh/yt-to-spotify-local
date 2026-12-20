import {
  buildJob, canonicalUrl, chapterAt, chapterMarks, chaptersInRange, cleanChannel,
  defaultSelection, suggestedName, formatTime, matchingChapter, parseTime, snapTime, videoIdFromUrl,
} from "./lib/core.js";
import { getSettings } from "./lib/settings.js";
import { getInfo } from "./lib/native.js";
import { readPlayer } from "./lib/page.js";

const $ = (id) => document.getElementById(id);
const el = {
  title: $("video-title"), channel: $("channel"), message: $("message"), editor: $("editor"),
  nameRow: $("name-row"), name: $("name"), splitPreview: $("split-preview"), splitCount: $("split-count"),
  splitList: $("split-list"), sliderRow: $("slider-row"), track: $("track"), segments: $("segments"),
  selection: $("selection"), ticks: $("ticks"), hStart: $("handle-start"), hEnd: $("handle-end"), timesRow: $("times-row"),
  start: $("start"), end: $("end"), rangeInfo: $("range-info"), splitRow: $("split-row"), split: $("split"),
  status: $("status"), save: $("save"),
};

const MIN_GAP = 1;
const SNAP_PX = 8;

const state = {
  settings: null,
  target: null,
  info: null,
  duration: 0,
  chapters: [],
  start: 0,
  end: 0,
  split: false,
  name: "",
  playerTime: null,
  touched: { name: false, range: false, split: false },
  pendingSave: false,
  saving: false,
  localStatus: "",
  jobStatus: null,
};

init();

async function init() {
  if (new URLSearchParams(location.search).has("window")) document.body.classList.add("window");
  state.settings = await getSettings();
  const { show } = state.settings;
  el.nameRow.hidden = !show.name;
  el.sliderRow.hidden = !show.slider;
  el.timesRow.hidden = !show.times;

  wireEvents();
  const { status } = await chrome.storage.session.get("status");
  state.jobStatus = status || null;

  state.target = await resolveTarget();
  if (!state.target) {
    el.title.textContent = "Nothing to save here";
    showMessage("Open a YouTube video, or right click a YouTube link to save it.");
    el.editor.hidden = true;
    el.save.disabled = true;
    renderStatus();
    return;
  }

  if (!state.target.fromLink && state.target.tabId != null) {
    const player = await readPlayer(state.target.tabId, state.target.id);
    if (player) {
      state.playerTime = player.time;
      if (player.duration) {
        state.duration = player.duration;
        state.end = player.duration;
      }
      el.title.textContent = player.title;
      state.name = player.title;
    }
  }
  if (!state.duration) el.editor.classList.add("disabled");
  setStatus("Loading video info.");
  render();

  try {
    applyInfo(await getInfo(state.target.url));
  } catch (e) {
    state.pendingSave = false;
    showMessage(e.message, true);
    setStatus("");
  }
}

async function resolveTarget() {
  const { pending } = await chrome.storage.session.get("pending");
  if (pending) {
    await chrome.storage.session.remove("pending");
    if (Date.now() - pending.at < 10000) return pending;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const id = videoIdFromUrl(tab?.url || "");
  return id ? { id, url: canonicalUrl(id), tabId: tab.id, fromLink: false } : null;
}

function applyInfo(info) {
  state.info = info;
  state.duration = info.duration || state.duration;
  state.chapters = info.chapters || [];
  el.title.textContent = info.title;
  el.channel.textContent = cleanChannel(info.channel);
  el.editor.classList.remove("disabled");

  const sel = defaultSelection(info, state.settings, state.playerTime);
  if (!state.touched.range) {
    state.start = sel.start;
    state.end = sel.end;
  } else {
    state.end = Math.min(state.end, state.duration);
    state.start = Math.min(state.start, state.end - MIN_GAP);
  }
  if (!state.touched.split) state.split = sel.split;
  if (!state.touched.name) state.name = suggestedName(info, state.settings, state.start, state.end, state.split);
  el.splitRow.hidden = !(state.settings.show.split && state.chapters.length);

  setStatus("");
  render();
  if (state.pendingSave) save();
}

// Rendering

let segmentsKey = "";

function render() {
  const d = state.duration || 1;
  const pct = (t) => `${(t / d) * 100}%`;

  const key = `${state.duration}|${state.chapters.length}`;
  if (key !== segmentsKey) {
    segmentsKey = key;
    el.segments.replaceChildren();
    el.ticks.replaceChildren();
    const parts = state.chapters.length ? state.chapters : [{ start: 0, end: d, title: "" }];
    parts.forEach((c, i) => {
      const seg = document.createElement("div");
      seg.className = "segment";
      seg.style.left = pct(c.start);
      seg.style.width = pct(c.end - c.start);
      if (c.title) seg.title = c.title;
      el.segments.append(seg);
      if (i > 0) {
        // Divider drawn over the selection too, so chapters stay visible.
        const tick = document.createElement("div");
        tick.className = "tick";
        tick.style.left = pct(c.start);
        el.ticks.append(tick);
      }
    });
  }

  el.selection.style.left = pct(state.start);
  el.selection.style.width = pct(state.end - state.start);
  el.hStart.style.left = pct(state.start);
  el.hEnd.style.left = pct(state.end);
  for (const [h, t] of [[el.hStart, state.start], [el.hEnd, state.end]]) {
    h.setAttribute("aria-valuemin", "0");
    h.setAttribute("aria-valuemax", String(Math.round(d)));
    h.setAttribute("aria-valuenow", String(Math.round(t)));
    h.setAttribute("aria-valuetext", formatTime(t));
  }
  if (document.activeElement !== el.start) el.start.value = formatTime(state.start);
  if (document.activeElement !== el.end) el.end.value = formatTime(state.end);

  const ch = matchingChapter(state.chapters, state.start, state.end);
  const length = formatTime(state.end - state.start);
  el.rangeInfo.textContent = ch >= 0 ? `Chapter ${ch + 1}, ${length}` : length;
  el.rangeInfo.title = ch >= 0 ? state.chapters[ch].title : "";

  if (document.activeElement !== el.name) el.name.value = state.name;
  el.split.checked = state.split;

  // Splitting with exactly one chapter in range is just one song, so keep the
  // name field instead of a one item list.
  const picks = state.split && state.chapters.length
    ? chaptersInRange(state.chapters, state.start, state.end, state.settings.includePartialChapters)
    : null;
  const listing = picks !== null && picks.length !== 1;
  el.nameRow.hidden = listing || !state.settings.show.name;
  el.splitPreview.hidden = !listing;
  if (listing) {
    el.splitCount.textContent = picks.length
      ? `${picks.length} ${picks.length === 1 ? "song" : "songs"}`
      : "No full chapters in this range";
    el.splitList.replaceChildren(
      ...picks.map((c) => {
        const li = document.createElement("li");
        li.value = c.number;
        li.textContent = c.partial ? `${c.title}, trimmed` : c.title;
        if (c.partial) li.className = "partial";
        return li;
      }),
    );
    el.save.textContent = picks.length > 1 ? `Save ${picks.length} songs` : "Save";
    el.save.disabled = state.saving || picks.length === 0;
  } else {
    el.save.textContent = "Save";
    el.save.disabled = state.saving || !state.target;
  }
}

function showMessage(text, isError = false) {
  el.message.textContent = text;
  el.message.classList.toggle("error", isError);
  el.message.hidden = !text;
}

function setStatus(text) {
  state.localStatus = text;
  renderStatus();
}

function renderStatus() {
  let text = state.localStatus;
  const s = state.jobStatus;
  if (!text && s) {
    text =
      s.stage === "download"
        ? `Downloading ${s.label}, ${Math.round(s.percent || 0)}%.`
        : `Converting ${s.label}${s.total > 1 ? `, ${s.index} of ${s.total}` : ""}.`;
    if (s.queued) text += ` ${s.queued} more waiting.`;
  }
  el.status.textContent = text;
  el.status.title = text;
}

// Changing the range

function setRange(start, end) {
  const d = state.duration;
  start = Math.max(0, Math.min(start, d - MIN_GAP));
  end = Math.min(d, Math.max(end, start + MIN_GAP));
  state.start = start;
  state.end = end;
  state.touched.range = true;
  refreshName();
  render();
}

function refreshName() {
  if (state.touched.name || !state.info) return;
  state.name = suggestedName(state.info, state.settings, state.start, state.end, state.split);
}

function timeAtX(clientX) {
  const rect = el.track.getBoundingClientRect();
  const f = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  return f * state.duration;
}

function maybeSnap(t, event) {
  if (!state.settings.snapToChapters || event.altKey || !state.chapters.length) return t;
  const rect = el.track.getBoundingClientRect();
  const threshold = (SNAP_PX / rect.width) * state.duration;
  return snapTime(t, chapterMarks(state.chapters, state.duration), threshold);
}

let drag = null;

function startDrag(which, event) {
  drag = { which, pointerId: event.pointerId, startX: event.clientX };
  try {
    el.track.setPointerCapture(event.pointerId);
  } catch {
    // Synthetic events in tests have no real pointer to capture.
  }
  (which === "end" ? el.hEnd : el.hStart).classList.add("dragging");
}

function onTrackDown(event) {
  if (!state.duration || event.button !== 0) return;
  event.preventDefault();
  const t = timeAtX(event.clientX);
  if (event.target === el.hStart || event.target === el.hEnd) {
    const overlapping = Math.abs(state.end - state.start) / state.duration < 0.02;
    startDrag(overlapping ? null : event.target === el.hStart ? "start" : "end", event);
    (event.target === el.hStart ? el.hStart : el.hEnd).focus();
    return;
  }
  if (state.chapters.length) {
    const i = chapterAt(state.chapters, t);
    if (i >= 0) setRange(state.chapters[i].start, state.chapters[i].end);
    return;
  }
  const which = Math.abs(t - state.start) <= Math.abs(t - state.end) ? "start" : "end";
  startDrag(which, event);
  onTrackMove(event);
}

function onTrackMove(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  if (!drag.which) {
    // Handles sit on top of each other, so pick one by which way the drag goes.
    if (Math.abs(event.clientX - drag.startX) < 2) return;
    drag.which = event.clientX < drag.startX ? "start" : "end";
    (drag.which === "end" ? el.hEnd : el.hStart).classList.add("dragging");
  }
  const t = maybeSnap(timeAtX(event.clientX), event);
  if (drag.which === "start") setRange(Math.min(t, state.end - MIN_GAP), state.end);
  else setRange(state.start, Math.max(t, state.start + MIN_GAP));
}

function onTrackUp(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  el.hStart.classList.remove("dragging");
  el.hEnd.classList.remove("dragging");
  drag = null;
}

function onHandleKey(which, event) {
  const step = event.shiftKey ? 10 : 1;
  let delta = 0;
  if (event.key === "ArrowLeft" || event.key === "ArrowDown") delta = -step;
  else if (event.key === "ArrowRight" || event.key === "ArrowUp") delta = step;
  else return;
  event.preventDefault();
  if (which === "start") setRange(Math.min(state.start + delta, state.end - MIN_GAP), state.end);
  else setRange(state.start, Math.max(state.end + delta, state.start + MIN_GAP));
}

// Returns false if the typed time doesn't parse, so Enter can hold off on saving.
function commitTime(input) {
  const t = parseTime(input.value);
  const ok = t != null && state.duration > 0;
  input.classList.toggle("invalid", !ok);
  if (!ok) return false;
  if (input === el.start) setRange(Math.min(t, state.end - MIN_GAP), state.end);
  else setRange(state.start, Math.max(t, state.start + MIN_GAP));
  input.value = formatTime(input === el.start ? state.start : state.end);
  return true;
}

// Saving

async function save() {
  if (state.saving || !state.target) return;
  if (!state.info) {
    state.pendingSave = true;
    setStatus("Saving as soon as the video info loads.");
    return;
  }
  const job = buildJob({
    info: state.info,
    settings: state.settings,
    start: state.start,
    end: state.end,
    name: state.name,
    split: state.split,
  });
  if (!job.outputs.length) {
    setStatus("No full chapters in this range.");
    return;
  }
  state.saving = true;
  render();
  const reply = await chrome.runtime.sendMessage({ type: "enqueue", job });
  setStatus(reply?.queued ? "Saving. You can close this." : "That one is already saving.");
  setTimeout(() => window.close(), reply?.queued ? 500 : 1500);
}

function wireEvents() {
  el.track.addEventListener("pointerdown", onTrackDown);
  el.track.addEventListener("pointermove", onTrackMove);
  el.track.addEventListener("pointerup", onTrackUp);
  el.track.addEventListener("pointercancel", onTrackUp);
  el.hStart.addEventListener("keydown", (e) => onHandleKey("start", e));
  el.hEnd.addEventListener("keydown", (e) => onHandleKey("end", e));

  for (const input of [el.start, el.end]) {
    input.addEventListener("change", () => commitTime(input));
    input.addEventListener("input", () => input.classList.remove("invalid"));
  }
  el.name.addEventListener("input", () => {
    state.name = el.name.value;
    state.touched.name = true;
  });
  el.split.addEventListener("change", () => {
    state.split = el.split.checked;
    state.touched.split = true;
    refreshName();
    render();
  });
  el.save.addEventListener("click", save);
  $("open-settings").addEventListener("click", () => chrome.runtime.openOptionsPage());

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
    if (e.target === el.start || e.target === el.end) {
      e.preventDefault();
      if (!commitTime(e.target)) return;
    }
    if (e.target === el.save) return;
    e.preventDefault();
    save();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes.status) {
      state.jobStatus = changes.status.newValue || null;
      renderStatus();
    }
  });
}
