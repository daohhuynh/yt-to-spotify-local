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

The helper runs about the same command people type by hand, with a few additions.

```
yt-dlp -x --audio-format mp3 --audio-quality 0 \
  --no-playlist --embed-metadata --embed-thumbnail \
  --download-sections "*START-END" \
  -P "<save folder>" -o "<name>.%(ext)s" "<url>"
```

`--no-playlist` stops a link with `&list=` in it from downloading the whole playlist.

`--embed-metadata` and `--embed-thumbnail` give the file a title and cover art so it looks right in Spotify.

`--download-sections` downloads only the part you picked, so grabbing one song out of an hour long mix takes a few seconds.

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

Right clicking a YouTube link opens the same popup for that link, starting on the full video.

Chapters come from `yt-dlp -J`, which takes a second or two. The slider shows up right away and the chapter marks fill in once they load.

## Split into chapters

With the checkbox on, every chapter fully inside the range gets saved as its own file named after the chapter. Chapters that the range cuts off get skipped. A setting includes them too, trimmed to the range.

While splitting, the name field turns into a preview of the files that will be saved, like `4 files, Song A, Song B, ...`.

Split files get the video title as their album and track numbers in chapter order, so Spotify groups them together like an album.

`yt-dlp` handles this in one run with one `--download-sections` flag per chapter.

## Settings

The settings page has two sections.

### General

- Save folder
- Copy to the phone inbox, on by default
- Start on the current chapter, on by default
- Snap to chapter marks, on by default
- Split into chapters by default, off by default
- Include partial chapters when splitting, off by default
- Skip the popup and save right away, off by default

### Popup

Toggles for which controls show up in the popup. These are the name field, the slider, the time fields and the split checkbox. When a control is hidden, its setting from the General section gets used.

The keyboard shortcut gets set at `chrome://extensions/shortcuts`.

## Getting songs onto an iPhone

Spotify on iPhone only plays local files that are in the Spotify folder under On My iPhone in the Files app. The extension copies each song into an iCloud Drive folder called `spotify-inbox`, and a Shortcut on the phone moves them into the Spotify folder.

Setting it up on the phone goes like this.

1. Turn on local audio files in Spotify's settings.
2. In the Shortcuts app, make a new shortcut with these actions.
   - Get Contents of Folder, set to iCloud Drive/spotify-inbox
   - Repeat with Each, using the folder contents
   - Inside the repeat, Save File with Repeat Item as the input. Turn Ask Where to Save off and set the folder to On My iPhone/Spotify. Turn Overwrite If File Exists on too.
   - Inside the repeat after that, Delete Files with Repeat Item as the input. Turn Confirm Before Deleting off. Shortcuts hooks this up to Saved File by default, which deletes the copy you just saved into Spotify, so make sure it says Repeat Item.
3. Run it once by hand. When it asks for permission to save into the Spotify folder, pick Always Allow.
4. In the Settings app, go to Apps, then Shortcuts, then Advanced, and turn on Allow Deleting Without Confirmation. Without this the shortcut asks before every delete.
5. In the Automation tab of Shortcuts, add an automation for when Spotify is opened. On recent iOS versions this opens like a regular shortcut with an Automation switch at the top, which needs to be on. Add a Run Shortcut action to it and pick the shortcut from before.

The shortcut only deletes a song from the inbox after saving it worked. If a save fails, the shortcut stops there and the song stays in the inbox for next time.

In testing, songs that got moved in as Spotify opened showed up in Local Files right away.

If you just turned on iCloud Drive on your Mac, its first sync can stall for a while, and nothing uploads until it finishes. After that, new files usually show up on the phone within a few seconds.

## Build order

1. The helper and a plain download. The shortcut saves the whole video to the save folder and the iCloud inbox.
2. The popup, minus the chapter features.
3. Chapters, meaning the marks, snapping, starting on the current chapter and splitting.
4. The settings page and the right click menu.

## Open questions

- Opening the popup from a right click uses `chrome.action.openPopup`, which is fairly new in Chrome. If it acts up, a small separate window with the same contents is the fallback.
- If waiting on `yt-dlp -J` for chapters feels slow, the popup can read them off the YouTube page directly.
- The helper assumes macOS with Homebrew for now.
