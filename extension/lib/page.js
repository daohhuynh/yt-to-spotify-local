import { videoIdFromUrl } from "./core.js";

// Reads the playing position off the YouTube tab, as long as the tab is still
// on the same video.
export async function readPlayer(tabId, videoId) {
  try {
    const [{ result } = {}] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const v = document.querySelector("#movie_player video") || document.querySelector("video");
        return {
          url: location.href,
          title: document.title.replace(/^\(\d+\)\s*/, "").replace(/\s*-\s*YouTube( Music)?$/, ""),
          time: v ? v.currentTime : null,
          duration: v && Number.isFinite(v.duration) ? v.duration : null,
        };
      },
    });
    if (!result || videoIdFromUrl(result.url) !== videoId) return null;
    return result;
  } catch {
    return null;
  }
}
