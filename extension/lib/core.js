// Pure logic shared by the popup and the background worker. No chrome APIs
// in here, so it can be tested with plain node.

export const DEFAULT_SETTINGS = {
  saveFolder: "~/Music/yt-to-spotify-local",
  copyToInbox: true,
  inboxFolder: "~/Library/Mobile Documents/com~apple~CloudDocs/spotify-inbox",
  startOnCurrentChapter: true,
  snapToChapters: true,
  splitByDefault: true,
  includePartialChapters: false,
  skipPopup: false,
  show: { name: true, slider: true, times: true, split: true },
};

export function mergeSettings(saved) {
  const s = saved || {};
  return { ...DEFAULT_SETTINGS, ...s, show: { ...DEFAULT_SETTINGS.show, ...(s.show || {}) } };
}

// URLs

const ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function videoIdFromUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\.|^m\./, "");
  let id = null;
  if (host === "youtu.be") {
    id = u.pathname.split("/")[1];
  } else if (host === "youtube.com" || host === "music.youtube.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else {
      const m = u.pathname.match(/^\/(shorts|live|embed)\/([^/?#]+)/);
      if (m) id = m[2];
    }
  }
  return id && ID_RE.test(id) ? id : null;
}

export function canonicalUrl(id) {
  return `https://www.youtube.com/watch?v=${id}`;
}

// Times

export function formatTime(sec) {
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

// Takes "83", "1:23", "1:02:03" or "1:23.5". Returns seconds, or null if it
// doesn't parse.
export function parseTime(text) {
  const t = String(text).trim();
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(t)) return null;
  const parts = t.split(":").map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

// Chapters

const EPS = 0.5;

export function chapterAt(chapters, t) {
  return chapters.findIndex((c, i) => t >= c.start && (t < c.end || i === chapters.length - 1));
}

export function matchingChapter(chapters, start, end) {
  return chapters.findIndex((c) => Math.abs(c.start - start) < EPS && Math.abs(c.end - end) < EPS);
}

// Chapters to save when splitting. Full chapters always count. Partial ones
// only count with includePartial, trimmed to the range, and only if more than
// a second of them is inside it.
export function chaptersInRange(chapters, start, end, includePartial) {
  const out = [];
  chapters.forEach((c, i) => {
    const full = c.start >= start - EPS && c.end <= end + EPS;
    if (full) {
      out.push({ ...c, number: i + 1, partial: false });
      return;
    }
    const s = Math.max(c.start, start);
    const e = Math.min(c.end, end);
    if (includePartial && e - s > 1) out.push({ ...c, start: s, end: e, number: i + 1, partial: true });
  });
  return out;
}

export function chapterMarks(chapters, duration) {
  const marks = new Set([0, duration]);
  for (const c of chapters) {
    marks.add(c.start);
    marks.add(c.end);
  }
  return [...marks].filter((t) => t >= 0 && t <= duration).sort((a, b) => a - b);
}

// Snap t to the closest mark if it's within thresholdSec of one.
export function snapTime(t, marks, thresholdSec) {
  let best = t;
  let bestDist = thresholdSec;
  for (const m of marks) {
    const d = Math.abs(m - t);
    if (d <= bestDist) {
      best = m;
      bestDist = d;
    }
  }
  return best;
}

// Names and tags

export function cleanChannel(name) {
  return (name || "").replace(/\s*-\s*Topic$/, "").trim();
}

// "Artist - Song" becomes artist and title tags. Anything else keeps the
// whole name as the title and uses the fallback artist.
export function splitName(name, fallbackArtist) {
  const m = name.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { artist: fallbackArtist || null, title: name.trim() };
}

export function videoName(info) {
  if (info.artist && info.track) return `${info.artist} - ${info.track}`;
  return info.title;
}

export function defaultName(info, start, end) {
  const i = matchingChapter(info.chapters, start, end);
  return i >= 0 ? info.chapters[i].title : videoName(info);
}

// The name to fill in. With splitting on and exactly one chapter in the
// range, that chapter's title, since that's the only song getting saved.
export function suggestedName(info, settings, start, end, split) {
  if (split && info.chapters.length) {
    const picks = chaptersInRange(info.chapters, start, end, settings.includePartialChapters);
    if (picks.length === 1) return picks[0].title;
  }
  return defaultName(info, start, end);
}

// Where the range starts when the popup opens, or when saving without it.
export function defaultSelection(info, settings, currentTime) {
  const chapters = info.chapters || [];
  let start = 0;
  let end = info.duration;
  if (settings.startOnCurrentChapter && chapters.length && currentTime != null) {
    const i = chapterAt(chapters, currentTime);
    if (i >= 0) ({ start, end } = chapters[i]);
  }
  return { start, end, split: Boolean(settings.splitByDefault && chapters.length) };
}

// Turns what's picked in the popup into a job for the helper.
export function buildJob({ info, settings, start, end, name, split }) {
  const artist = cleanChannel(info.artist || info.channel);
  const chapters = info.chapters || [];
  const picks = split && chapters.length
    ? chaptersInRange(chapters, start, end, settings.includePartialChapters)
    : null;
  let outputs;
  if (picks && picks.length !== 1) {
    outputs = picks.map((c) => ({
      start: c.start,
      end: c.end,
      ...splitName(c.title, artist),
      album: info.title,
      track: c.number,
      filename: c.title,
    }));
  } else {
    // One song. If it's exactly one chapter, tag it like the split files so it
    // groups with the rest of the video in Spotify.
    const one = picks ? picks[0] : null;
    const s = one ? one.start : start;
    const e = one ? one.end : end;
    const n = (name || "").trim() || suggestedName(info, settings, start, end, split);
    const i = one ? one.number - 1 : matchingChapter(chapters, s, e);
    const tags = i >= 0 ? { album: info.title, track: i + 1 } : {};
    outputs = [{ start: s, end: e, ...splitName(n, artist), ...tags, filename: n }];
  }
  const label =
    outputs.length === 1 ? outputs[0].filename : `${outputs.length} songs from ${info.title}`;
  return {
    url: canonicalUrl(info.id),
    label,
    outputs,
    saveFolder: settings.saveFolder,
    inboxFolder: settings.copyToInbox ? settings.inboxFolder : null,
  };
}

export function jobKey(job) {
  return [job.url, ...job.outputs.map((o) => `${o.start}-${o.end}-${o.filename}`)].join("|");
}
