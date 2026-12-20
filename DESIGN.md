# Design

This is the plan for yt-to-spotify-local. It covers what the extension does and how the pieces fit together. It gets updated as things get built and plans change.

## The problem

Getting a song from YouTube into Spotify on an iPhone takes a lot of manual steps. You look up the `yt-dlp` command again, run it, find where the file went, move it into your Spotify folder, AirDrop it to your phone, then drag it into the Spotify folder in the Files app. This project turns that into one click or one keyboard shortcut.

## How it works

```
right click a YouTube link, or press the shortcut on a video
  -> popup with a name field and a range slider
  -> press Enter
  -> the helper runs yt-dlp for that range
  -> the mp3 lands in your save folder, and a copy goes to iCloud Drive/spotify-inbox
  -> on the iPhone, opening Spotify runs a Shortcut that moves new songs into Spotify's folder
```

On the Mac there are two parts.

The Chrome extension has the right click menu, the keyboard shortcut, the popup and the settings page.

The helper is a small Python script that Chrome starts through native messaging. Chrome extensions can't run programs by themselves, so this is what lets the extension call `yt-dlp`. Chrome starts the helper when a download begins and it exits when the download is done, so nothing runs in the background the rest of the time. It gets registered with a JSON manifest in `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/`. Chrome starts native helpers with a very short PATH, so the helper calls Homebrew tools by their full paths.

The download keeps going if you click away from the popup. The extension's background service worker holds the connection to the helper, and Chrome keeps the worker awake while that connection is open.

## The download

The helper downloads the original audio and the thumbnail with yt-dlp, then uses ffmpeg to cut out each part you picked and convert it to mp3.

```
yt-dlp -f bestaudio/best --no-playlist \
  --write-thumbnail --convert-thumbnails jpg \
  -o "audio.%(ext)s" -o "thumbnail:cover.%(ext)s" "<url>"

ffmpeg -ss <start> -i audio.webm -i cover.jpg -t <length> \
  -map 0:a:0 -c:a libmp3lame -q:a 0 \
  -map 1:v:0 -c:v mjpeg -vf "crop=w='min(iw,ih)':h='min(iw,ih)'" -disposition:v:0 attached_pic \
  -id3v2_version 3 -metadata title=... -metadata artist=... "<name>.mp3"
```

`--no-playlist` stops a link with `&list=` in it from downloading the whole playlist.

The first version used yt-dlp's `--download-sections` to fetch only the part you picked. That streams through ffmpeg, and YouTube throttled it so hard that a five minute section took longer than five minutes, and sometimes stalled completely. Grabbing the whole audio file takes around 10 seconds for a 26 minute video, and cutting it locally is exact.

The thumbnail gets cropped to a centered square since Spotify shows square art.

The file name and tags come from the name field. A name like `Artist - Song` gets split into artist and title tags. Any other name becomes the title, and the channel name becomes the artist.

When the download finishes, the helper copies the file into the iCloud inbox and the extension shows a macOS notification with the song name.

## The popup

The popup has these controls.

- A name field. It fills in with the chapter title when a chapter is picked, and with the video title the rest of the time.
- A range slider over the whole video, with chapter marks when the video has chapters.
- Start and end time fields at each end of the slider. They take times like `1:23` or `1:02:03`, or plain seconds like `83`. Dragging updates the fields and typing moves the handles. Typed times are used exactly and never snap.
- A split into chapters checkbox, shown only for videos with chapters.
- A save button. Pressing Enter does the same thing.

The slider handles snap to chapter marks when you drag them close to one. Holding Option while dragging ignores snapping for that drag. Snapping can be turned off in settings.

The range starts as the full video. When you use the shortcut on a video with chapters, it starts on the chapter that's playing. That can be turned off in settings.

Clicking inside a chapter on the slider selects that chapter.

Right clicking a YouTube link opens the same popup for that link, starting on the full video.

Chapters come from `yt-dlp -J`, which takes a second or two. The slider shows up right away and the chapter marks fill in once they load.

## Split into chapters

With the checkbox on, every chapter fully inside the range gets saved as its own file named after the chapter. Chapters that the range cuts off get skipped. A setting includes them too, trimmed to the range.

While splitting, the name field turns into a preview of the files that will be saved, like `4 files, Song A, Song B, ...`.

Split files get the video title as their album and track numbers in chapter order, so Spotify groups them together like an album. Saving exactly one chapter tags it the same way, split or not.

When only one chapter fits in the range, the popup keeps the name field so you can still rename it.

Splitting is on by default. Using the shortcut already narrows the range to the chapter that's playing, so splitting only changes things when the range covers several chapters, which is usually when you want separate songs. The exception is continuous mixes where songs blend into each other, since splitting cuts the transitions.

The audio gets downloaded once, and ffmpeg cuts each chapter out of it.

## Settings

The settings page has two sections.

### General

- Save folder
- Copy to the phone inbox, on by default
- Start on the current chapter, on by default
- Snap to chapter marks, on by default
- Split into chapters by default, on by default
- Include partial chapters when splitting, off by default
- Skip the popup and save right away, off by default

### Popup

Toggles for which controls show up in the popup. These are the name field, the slider, the time fields and the split checkbox. When a control is hidden, its setting from the General section gets used.

The keyboard shortcut gets set at `chrome://extensions/shortcuts`.

## Getting songs onto an iPhone

Spotify on iPhone only plays local files that are in the Spotify folder under On My iPhone in the Files app. The extension copies each song into an iCloud Drive folder called `spotify-inbox`, and a Shortcut on the phone moves them into the Spotify folder.

The setup steps are in the [README](README.md#getting-songs-onto-your-iphone).

## Build order

All four steps are built.

1. The helper and a plain download. The shortcut saves the whole video to the save folder and the iCloud inbox.
2. The popup, minus the chapter features.
3. Chapters, meaning the marks, snapping, starting on the current chapter and splitting.
4. The settings page and the right click menu.

## Open questions

- Opening the popup from a right click uses `chrome.action.openPopup`, which is fairly new in Chrome. If it acts up, a small separate window with the same contents is the fallback.
- If waiting on `yt-dlp -J` for chapters feels slow, the popup can read them off the YouTube page directly.
- The helper assumes macOS with Homebrew for now.
