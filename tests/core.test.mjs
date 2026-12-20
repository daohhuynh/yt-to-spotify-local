import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SETTINGS, buildJob, chapterAt, chapterMarks, chaptersInRange, defaultName,
  defaultSelection, formatTime, jobKey, mergeSettings, parseTime, snapTime, splitName, suggestedName, videoIdFromUrl,
} from "../extension/lib/core.js";

const chapters = [
  { start: 0, end: 102, title: "Eternally Yours." },
  { start: 102, end: 360, title: "Kanon Wakeshima - Tsukinami" },
  { start: 360, end: 654, title: "Third" },
];
const info = { id: "ybbkIGVyS4E", title: "First love kinda vibes", channel: "YukiV4554", duration: 654, chapters };

test("video ids from the usual link shapes", () => {
  const id = "ybbkIGVyS4E";
  for (const url of [
    `https://www.youtube.com/watch?v=${id}&list=RD${id}&index=2`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?t=30`,
    `https://www.youtube.com/shorts/${id}`,
  ]) assert.equal(videoIdFromUrl(url), id, url);
  assert.equal(videoIdFromUrl("https://www.youtube.com/feed/subscriptions"), null);
  assert.equal(videoIdFromUrl("https://example.com/watch?v=ybbkIGVyS4E"), null);
  assert.equal(videoIdFromUrl("not a url"), null);
});

test("times format and parse", () => {
  assert.equal(formatTime(83), "1:23");
  assert.equal(formatTime(3723), "1:02:03");
  assert.equal(parseTime("83"), 83);
  assert.equal(parseTime("1:23"), 83);
  assert.equal(parseTime("1:02:03"), 3723);
  assert.equal(parseTime("1:23.5"), 83.5);
  assert.equal(parseTime("1:75"), null);
  assert.equal(parseTime("abc"), null);
});

test("chapter lookups", () => {
  assert.equal(chapterAt(chapters, 50), 0);
  assert.equal(chapterAt(chapters, 102), 1);
  assert.equal(chapterAt(chapters, 654), 2);
  assert.deepEqual(chapterMarks(chapters, 654), [0, 102, 360, 654]);
});

test("chapters in a range skip partial ones unless asked", () => {
  const full = chaptersInRange(chapters, 50, 654, false);
  assert.deepEqual(full.map((c) => c.number), [2, 3]);
  const partial = chaptersInRange(chapters, 50, 654, true);
  assert.deepEqual(partial.map((c) => [c.number, c.start, c.partial]), [[1, 50, true], [2, 102, false], [3, 360, false]]);
});

test("snapping only grabs marks inside the threshold", () => {
  assert.equal(snapTime(104, [0, 102, 360], 5), 102);
  assert.equal(snapTime(110, [0, 102, 360], 5), 110);
});

test("names split into artist and title", () => {
  assert.deepEqual(splitName("Kanon Wakeshima - Tsukinami MV HD", "x"), { artist: "Kanon Wakeshima", title: "Tsukinami MV HD" });
  assert.deepEqual(splitName("Eternally Yours.", "YukiV4554"), { artist: "YukiV4554", title: "Eternally Yours." });
  assert.equal(defaultName(info, 102, 360), "Kanon Wakeshima - Tsukinami");
  assert.equal(defaultName(info, 0, 654), "First love kinda vibes");
});

test("default selection follows the playing chapter", () => {
  const s = DEFAULT_SETTINGS;
  assert.deepEqual(defaultSelection(info, s, 200), { start: 102, end: 360, split: true });
  assert.deepEqual(defaultSelection(info, s, null), { start: 0, end: 654, split: true });
  assert.deepEqual(defaultSelection(info, { ...s, startOnCurrentChapter: false }, 200), { start: 0, end: 654, split: true });
  assert.equal(defaultSelection(info, { ...s, splitByDefault: false }, null).split, false);
  assert.equal(defaultSelection({ ...info, chapters: [] }, s, null).split, false);
});

test("jobs for a single range and for splitting", () => {
  const single = buildJob({ info, settings: DEFAULT_SETTINGS, start: 102, end: 360, name: "Kanon Wakeshima - Tsukinami", split: false });
  assert.equal(single.url, "https://www.youtube.com/watch?v=ybbkIGVyS4E");
  assert.deepEqual(single.outputs, [{ start: 102, end: 360, artist: "Kanon Wakeshima", title: "Tsukinami", album: "First love kinda vibes", track: 2, filename: "Kanon Wakeshima - Tsukinami" }]);

  const plain = buildJob({ info, settings: DEFAULT_SETTINGS, start: 30, end: 90, name: "Clip", split: false });
  assert.deepEqual(plain.outputs, [{ start: 30, end: 90, artist: "YukiV4554", title: "Clip", filename: "Clip" }]);
  assert.equal(single.inboxFolder, DEFAULT_SETTINGS.inboxFolder);

  const split = buildJob({ info, settings: { ...DEFAULT_SETTINGS, copyToInbox: false }, start: 0, end: 654, name: "", split: true });
  assert.equal(split.outputs.length, 3);
  assert.deepEqual(split.outputs[1], { start: 102, end: 360, artist: "Kanon Wakeshima", title: "Tsukinami", album: "First love kinda vibes", track: 2, filename: "Kanon Wakeshima - Tsukinami" });
  assert.equal(split.inboxFolder, null);
  assert.equal(split.label, "3 songs from First love kinda vibes");
  assert.notEqual(jobKey(single), jobKey(split));
});

test("saved settings merge over the defaults", () => {
  const s = mergeSettings({ skipPopup: true, show: { slider: false } });
  assert.equal(s.skipPopup, true);
  assert.equal(s.show.slider, false);
  assert.equal(s.show.name, true);
});

test("splitting with one chapter in range saves just that chapter under the typed name", () => {
  // 1:00 to 6:30 fully covers only chapter 2.
  assert.equal(suggestedName(info, DEFAULT_SETTINGS, 60, 390, true), "Kanon Wakeshima - Tsukinami");
  assert.equal(suggestedName(info, DEFAULT_SETTINGS, 60, 390, false), "First love kinda vibes");
  const job = buildJob({ info, settings: DEFAULT_SETTINGS, start: 60, end: 390, name: "My Edit", split: true });
  assert.deepEqual(job.outputs, [{ start: 102, end: 360, artist: "YukiV4554", title: "My Edit", album: "First love kinda vibes", track: 2, filename: "My Edit" }]);
  const none = buildJob({ info, settings: DEFAULT_SETTINGS, start: 110, end: 300, name: "", split: true });
  assert.equal(none.outputs.length, 0);
});
