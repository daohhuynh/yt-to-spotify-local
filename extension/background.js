import { buildJob, canonicalUrl, defaultName, defaultSelection, jobKey, videoIdFromUrl } from "./lib/core.js";
import { getSettings } from "./lib/settings.js";
import { HOST, friendlyError, getInfo, nativeRequest } from "./lib/native.js";
import { readPlayer } from "./lib/page.js";

const LINK_PATTERNS = [
  "*://*.youtube.com/watch*",
  "*://*.youtube.com/shorts/*",
  "*://*.youtube.com/live/*",
  "*://youtu.be/*",
];

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "save-link",
      title: "Save to Spotify local files",
      contexts: ["link"],
      targetUrlPatterns: LINK_PATTERNS,
    });
  });
  chrome.action.setBadgeBackgroundColor({ color: "#6d4aff" });
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "save-current") begin({ url: tab?.url, tabId: tab?.id, fromLink: false });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "save-link") begin({ url: info.linkUrl, tabId: tab?.id, fromLink: true });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "enqueue") sendResponse({ queued: enqueue(msg.job) });
});

chrome.notifications.onClicked.addListener(async (id) => {
  const key = `notif:${id}`;
  const path = (await chrome.storage.session.get(key))[key];
  if (path) nativeRequest({ type: "reveal", path }).catch(() => {});
  chrome.notifications.clear(id);
});

// Shortcut or right click. Opens the popup, or saves right away when the
// popup is turned off in settings.
async function begin(target) {
  const id = videoIdFromUrl(target.url || "");
  if (!id) {
    notify("Nothing to save", "Open a YouTube video first, or right click a YouTube link.");
    return;
  }
  target = { ...target, id, url: canonicalUrl(id) };
  const settings = await getSettings();
  if (settings.skipPopup) {
    quickSave(target, settings);
    return;
  }
  await chrome.storage.session.set({ pending: { ...target, at: Date.now() } });
  try {
    await chrome.action.openPopup();
  } catch {
    await chrome.windows.create({
      url: chrome.runtime.getURL("popup.html?window=1"),
      type: "popup",
      width: 420,
      height: 520,
    });
  }
}

let preparing = 0;

async function quickSave(target, settings) {
  preparing++;
  updateStatus();
  try {
    const info = await getInfo(target.url);
    const player = target.fromLink ? null : await readPlayer(target.tabId, target.id);
    const sel = defaultSelection(info, settings, player?.time ?? null);
    enqueue(buildJob({ info, settings, ...sel, name: defaultName(info, sel.start, sel.end) }));
  } catch (e) {
    notify("Couldn't save that video", friendlyError(e.message));
  } finally {
    preparing--;
    updateStatus();
  }
}

// Download queue. One job at a time, each on its own connection to the helper.

const queue = [];
let current = null;

function enqueue(job) {
  const key = jobKey(job);
  if ((current && jobKey(current.job) === key) || queue.some((j) => jobKey(j) === key)) return false;
  queue.push(job);
  runNext();
  return true;
}

async function runNext() {
  if (current || !queue.length) {
    updateStatus();
    return;
  }
  const job = queue.shift();
  current = { job, stage: "download", percent: 0 };
  updateStatus();
  try {
    const result = await runJob(job, (p) => {
      Object.assign(current, p);
      updateStatus();
    });
    notifyDone(job, result.files);
  } catch (e) {
    notify(`Couldn't save ${job.label}`, friendlyError(e.message));
  }
  current = null;
  runNext();
}

function runJob(job, onProgress) {
  return new Promise((resolve, reject) => {
    let port;
    try {
      port = chrome.runtime.connectNative(HOST);
    } catch (e) {
      reject(e);
      return;
    }
    let finished = false;
    port.onMessage.addListener((msg) => {
      if (msg.type === "progress") return onProgress(msg);
      finished = true;
      port.disconnect();
      if (msg.type === "done") resolve(msg);
      else reject(new Error(msg.message || "The helper sent something unexpected."));
    });
    port.onDisconnect.addListener(() => {
      if (!finished) reject(new Error(chrome.runtime.lastError?.message || "The helper stopped early."));
    });
    port.postMessage({ type: "download", job });
  });
}

// Badge and status

function updateStatus() {
  let text = "";
  if (current) {
    text = current.stage === "download" ? `${Math.round(current.percent || 0)}%` : "mp3";
  } else if (preparing) {
    text = "…";
  }
  chrome.action.setBadgeText({ text });
  const status = current
    ? {
        label: current.job.label,
        stage: current.stage,
        percent: current.percent,
        index: current.index,
        total: current.total,
        queued: queue.length,
      }
    : null;
  chrome.storage.session.set({ status });
}

// Notifications

function notify(title, message, onClickPath) {
  const id = `n${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  chrome.notifications.create(id, {
    type: "basic",
    iconUrl: "icons/icon-128.png",
    title,
    message,
  });
  if (onClickPath) chrome.storage.session.set({ [`notif:${id}`]: onClickPath });
}

function notifyDone(job, files) {
  const inbox = files.some((f) => f.inbox);
  const what = files.length === 1 ? "Saved." : `Saved ${files.length} songs.`;
  const extra = inbox ? " Copied to the phone inbox too." : "";
  notify(job.label, `${what}${extra} Click to show it in Finder.`, files[0]?.path);
}
