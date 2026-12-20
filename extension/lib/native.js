import { canonicalUrl, videoIdFromUrl } from "./core.js";

export const HOST = "com.daohhuynh.yt_to_spotify_local";
export const HELPER_MISSING =
  "Can't reach the helper. Run helper/install.sh from the repo, then reload the extension.";
const INFO_TTL_MS = 30 * 60 * 1000;

export function friendlyError(message) {
  if (/native messaging host not found|forbidden|Error when communicating/i.test(message || "")) {
    return HELPER_MISSING;
  }
  return message || "Something went wrong.";
}

// One request, one reply. Chrome starts the helper for it and stops it after.
export function nativeRequest(msg) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendNativeMessage(HOST, msg, (reply) => {
      if (chrome.runtime.lastError) return reject(new Error(friendlyError(chrome.runtime.lastError.message)));
      if (!reply) return reject(new Error(HELPER_MISSING));
      if (reply.type === "error") return reject(new Error(reply.message));
      resolve(reply);
    });
  });
}

// Video info from yt-dlp, cached for a while so reopening the popup is instant.
export async function getInfo(url) {
  const id = videoIdFromUrl(url);
  const key = `info:${id}`;
  const cached = (await chrome.storage.session.get(key))[key];
  if (cached && Date.now() - cached.at < INFO_TTL_MS) return cached.info;
  const info = await nativeRequest({ type: "info", url: canonicalUrl(id) });
  await chrome.storage.session.set({ [key]: { at: Date.now(), info } });
  return info;
}
