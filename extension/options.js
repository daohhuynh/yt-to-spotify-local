import { DEFAULT_SETTINGS } from "./lib/core.js";
import { getSettings, saveSettings } from "./lib/settings.js";
import { nativeRequest } from "./lib/native.js";

const TEXT = ["saveFolder", "inboxFolder"];
const BOOLS = [
  "copyToInbox", "startOnCurrentChapter", "snapToChapters",
  "splitByDefault", "includePartialChapters", "skipPopup",
];
const SHOW = ["name", "slider", "times", "split"];
const $ = (id) => document.getElementById(id);

let settings;
let savedTimer;

init();

async function init() {
  settings = await getSettings();

  for (const key of TEXT) {
    const input = $(key);
    input.value = settings[key];
    input.addEventListener("change", () => {
      const value = input.value.trim() || DEFAULT_SETTINGS[key];
      input.value = value;
      settings[key] = value;
      persist();
    });
  }
  for (const key of BOOLS) {
    const input = $(key);
    input.checked = settings[key];
    input.addEventListener("change", () => {
      settings[key] = input.checked;
      persist();
    });
  }
  for (const key of SHOW) {
    const input = $(`show-${key}`);
    input.checked = settings.show[key];
    input.addEventListener("change", () => {
      settings.show[key] = input.checked;
      persist();
    });
  }

  $("change-shortcut").addEventListener("click", () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" }));
  window.addEventListener("focus", showShortcut);
  showShortcut();
  syncInboxField();
  checkHelper();
}

async function persist() {
  syncInboxField();
  await saveSettings(settings);
  const saved = $("saved");
  saved.classList.add("show");
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => saved.classList.remove("show"), 1200);
}

function syncInboxField() {
  $("inbox-field").classList.toggle("disabled", !settings.copyToInbox);
  $("inboxFolder").disabled = !settings.copyToInbox;
}

async function showShortcut() {
  const commands = await chrome.commands.getAll();
  const cmd = commands.find((c) => c.name === "save-current");
  $("shortcut").textContent = cmd?.shortcut || "Not set";
}

async function checkHelper() {
  const el = $("helper-status");
  try {
    const r = await nativeRequest({ type: "check" });
    el.textContent = `The helper is working. yt-dlp ${r.ytdlp}, ffmpeg ${r.ffmpeg}, Python ${r.python}.`;
    el.className = "helper ok";
  } catch (e) {
    el.textContent = e.message;
    el.className = "helper error";
  }
}
