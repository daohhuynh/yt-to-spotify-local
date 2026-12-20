# YT to Spotify Local

A Chrome extension for saving songs from YouTube into Spotify local files on your Mac, and from there onto your iPhone.

Press a shortcut on a YouTube video, or right click a YouTube link. Pick the part you want and press Enter. You get an mp3 with proper tags and square cover art. On long playlist videos with chapters, it can save each chapter as its own song.

<p>
  <img src="docs/popup.png" width="380" alt="The popup with a chapter selected on the slider">
  <img src="docs/popup-split.png" width="380" alt="The popup splitting a playlist video into six songs">
</p>

## What you need

- A Mac with [Homebrew](https://brew.sh)
- Chrome, or another Chromium browser like Brave or Arc
- yt-dlp and ffmpeg, which you can get with `brew install yt-dlp ffmpeg`
- Spotify with local files turned on

## Install

1. Clone the repo somewhere it can stay, since the helper runs from there.

   ```
   git clone https://github.com/daohhuynh/yt-to-spotify-local.git
   cd yt-to-spotify-local
   ```

2. Register the helper with your browser.

   ```
   ./helper/install.sh
   ```

3. Open `chrome://extensions` and turn on Developer mode in the top right.
4. Click Load unpacked and pick the `extension` folder.
5. Open the extension's settings and set the folder you want songs saved to. The helper status at the top should say it's working.

## Using it

Press ⌥⇧S on a YouTube video, or right click any YouTube link and pick Save to Spotify local files. You can also click the toolbar icon.

In the popup, drag the handles or type start and end times to pick the part you want. On videos with chapters, the handles snap to the chapter marks, and clicking inside a chapter selects it. Hold Option while dragging to skip the snap. The Split into chapters checkbox saves every chapter in the range as its own song, tagged like an album. It's on by default. Turn it off for mixes where the songs blend into each other.

Press Enter to save. The badge on the toolbar icon shows progress, and a notification shows up when it's done. Click the notification to see the file in Finder.

You can change the shortcut at `chrome://extensions/shortcuts`.

## Settings

The General section has the save folder and the phone inbox. It also has the chapter options, like starting on the chapter that's playing and snapping the slider to chapter marks. You can turn the popup off completely, so the shortcut and the right click menu save right away with those defaults.

The Popup section hides controls you don't use. A hidden control falls back to its setting from General.

## Getting songs onto your iPhone

Spotify on iPhone only plays local files from the Spotify folder under On My iPhone in the Files app. The extension can copy every song into an iCloud Drive folder, and a Shortcut on your phone moves them into Spotify whenever you open it.

On your Mac, turn on iCloud Drive in System Settings. You can leave Desktop and Documents syncing off. The extension copies songs to `iCloud Drive/spotify-inbox` by default.

On your iPhone, start by turning on local audio files in Spotify's settings. Then in the Shortcuts app, make a shortcut with these actions.

1. Get Contents of Folder, set to iCloud Drive/spotify-inbox.
2. Repeat with Each, using the folder contents.
3. Inside the repeat, Save File with Repeat Item as the input. Turn Ask Where to Save off and set the folder to On My iPhone/Spotify. Turn Overwrite If File Exists on too.
4. Inside the repeat after that, Delete Files with Repeat Item as the input. Turn Confirm Before Deleting off. Shortcuts hooks this up to Saved File by default, which would delete the copy you just saved into Spotify, so make sure it says Repeat Item.

Run it once by hand. When it asks for permission to save into the Spotify folder, pick Always Allow.

In the Settings app on your iPhone, go to Apps, then Shortcuts, then Advanced, and turn on Allow Deleting Without Confirmation. Otherwise it asks before every delete.

Last, in the Automation tab of Shortcuts, add an automation for when Spotify is opened. On recent iOS versions this opens like a regular shortcut with an Automation switch at the top, which needs to be on. Add a Run Shortcut action to it and pick the shortcut from before.

Now opening Spotify moves any new songs in. The shortcut only deletes a song from the inbox after saving it worked, so a failed save just leaves it there for next time.

If you just turned on iCloud Drive, its first sync on the Mac can stall for a while, and nothing uploads until it finishes. After that, new files usually reach the phone within a few seconds.

## Troubleshooting

If the settings page can't reach the helper, run `./helper/install.sh` again and reload the extension in `chrome://extensions`. Moving the repo folder breaks the helper until you run the script again.

If downloads start failing with YouTube errors, update yt-dlp with `brew upgrade yt-dlp`. YouTube changes things often and yt-dlp keeps up.

If notifications never show up, macOS might be blocking them for Chrome. Check Google Chrome under Notifications in System Settings.

The helper writes errors to `~/Library/Logs/yt-to-spotify-local/helper.log`.

To remove the helper, run `./helper/install.sh --uninstall`.

## How it works

The extension can't run programs by itself, so it talks to a small Python helper through Chrome's native messaging. Chrome starts the helper when you save something and it exits when the download is done. The helper downloads the audio and thumbnail with yt-dlp, then cuts and converts each song with ffmpeg. [DESIGN.md](DESIGN.md) has the details.

## Development

The extension's logic has node tests, and the helper has Python tests.

```
node --test
python3 -m unittest discover -s tests
```

## License

MIT
