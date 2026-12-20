import { mergeSettings } from "./core.js";

export async function getSettings() {
  const { settings } = await chrome.storage.sync.get("settings");
  return mergeSettings(settings);
}

export async function saveSettings(settings) {
  await chrome.storage.sync.set({ settings: mergeSettings(settings) });
}
