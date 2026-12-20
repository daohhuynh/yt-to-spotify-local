#!/usr/bin/env python3
"""Native messaging helper for yt-to-spotify-local.

Chrome starts this when the extension needs it. It reads JSON messages on
stdin and writes JSON messages on stdout, each one prefixed with a 4 byte
length, which is Chrome's native messaging format. It runs yt-dlp and ffmpeg,
then exits when Chrome closes the connection.

Keep this compatible with the Python 3.9 that ships with macOS.
"""

import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import traceback
from datetime import datetime

LOG_PATH = os.path.expanduser("~/Library/Logs/yt-to-spotify-local/helper.log")


class HelperError(Exception):
    """An error with a message that's fine to show the user as is."""


def log(text):
    try:
        os.makedirs(os.path.dirname(LOG_PATH), exist_ok=True)
        with open(LOG_PATH, "a", encoding="utf-8") as f:
            f.write("%s %s\n" % (datetime.now().isoformat(timespec="seconds"), text))
    except OSError:
        pass


# Chrome native messaging framing


def read_message(stream=None):
    stream = stream or sys.stdin.buffer
    raw = stream.read(4)
    if len(raw) < 4:
        return None
    (length,) = struct.unpack("<I", raw)
    return json.loads(stream.read(length).decode("utf-8"))


def encode_message(msg):
    data = json.dumps(msg).encode("utf-8")
    return struct.pack("<I", len(data)) + data


def send(msg):
    sys.stdout.buffer.write(encode_message(msg))
    sys.stdout.buffer.flush()


# Tools


def tool(name):
    path = shutil.which(name)
    if not path:
        raise HelperError("Can't find %s. Install it with brew install %s." % (name, name))
    return path


def tool_env():
    env = dict(os.environ)
    env.setdefault("LANG", "en_US.UTF-8")
    env["PYTHONIOENCODING"] = "utf-8"
    return env


def last_error_line(lines):
    for line in reversed(lines):
        if line.startswith("ERROR:"):
            return line[len("ERROR:"):].strip()
    for line in reversed(lines):
        if line.strip():
            return line.strip()
    return "yt-dlp failed without saying why."


# Files


def expand(path):
    return os.path.abspath(os.path.expanduser(path))


def safe_filename(name):
    name = re.sub(r"[\x00-\x1f/:]", "-", name or "").strip().lstrip(".")
    name = re.sub(r"\s+", " ", name)
    encoded = name.encode("utf-8")
    if len(encoded) > 200:
        name = encoded[:200].decode("utf-8", "ignore").strip()
    return name or "untitled"


def unique_path(folder, stem, ext=".mp3"):
    path = os.path.join(folder, stem + ext)
    n = 2
    while os.path.exists(path):
        path = os.path.join(folder, "%s %d%s" % (stem, n, ext))
        n += 1
    return path


def seconds(value):
    return "%.3f" % float(value)


# Requests


def check():
    out = {"type": "check", "python": sys.version.split()[0]}
    out["ytdlp"] = subprocess.run(
        [tool("yt-dlp"), "--version"], capture_output=True, text=True, env=tool_env()
    ).stdout.strip()
    first = subprocess.run(
        [tool("ffmpeg"), "-version"], capture_output=True, text=True
    ).stdout.splitlines()
    out["ffmpeg"] = first[0].split()[2] if first and len(first[0].split()) > 2 else "unknown"
    return out


def info(url):
    proc = subprocess.run(
        [tool("yt-dlp"), "-J", "--no-playlist", "--no-warnings", "--", url],
        capture_output=True,
        text=True,
        env=tool_env(),
    )
    if proc.returncode != 0:
        raise HelperError(last_error_line(proc.stderr.splitlines()))
    data = json.loads(proc.stdout)
    chapters = []
    for i, ch in enumerate(data.get("chapters") or []):
        chapters.append(
            {
                "start": float(ch.get("start_time") or 0),
                "end": float(ch.get("end_time") or 0),
                "title": (ch.get("title") or "").strip() or "Chapter %d" % (i + 1),
            }
        )
    artists = data.get("artists") or ([data["artist"]] if data.get("artist") else [])
    return {
        "type": "info",
        "id": data.get("id"),
        "title": data.get("title") or "",
        "channel": data.get("channel") or data.get("uploader") or "",
        "artist": ", ".join(artists) or None,
        "track": data.get("track"),
        "duration": float(data.get("duration") or 0),
        "chapters": chapters,
    }


def find_file(folder, prefix):
    for name in sorted(os.listdir(folder)):
        if name.startswith(prefix + ".") and not name.endswith((".part", ".ytdl", ".webp")):
            return os.path.join(folder, name)
    return None


def download(job, progress):
    ytdlp, ffmpeg = tool("yt-dlp"), tool("ffmpeg")
    url = job["url"]
    outputs = job["outputs"]
    if not outputs:
        raise HelperError("Nothing to save.")

    save_dir = expand(job["saveFolder"])
    inbox_dir = expand(job["inboxFolder"]) if job.get("inboxFolder") else None
    os.makedirs(save_dir, exist_ok=True)
    if inbox_dir:
        os.makedirs(inbox_dir, exist_ok=True)

    # Grab the original audio and the thumbnail at full speed, then cut and
    # convert locally. yt-dlp's --download-sections streams through ffmpeg,
    # which YouTube throttles hard enough to stall.
    tmp = tempfile.mkdtemp(prefix="yt-to-spotify-")
    proc = None
    try:
        args = [
            ytdlp, "-f", "bestaudio/best", "--no-playlist",
            "--write-thumbnail", "--convert-thumbnails", "jpg",
            "--newline", "--no-warnings", "--no-mtime",
            "--progress-template", "download:PROGRESS %(progress._percent_str)s",
            "-P", tmp, "-o", "audio.%(ext)s", "-o", "thumbnail:cover.%(ext)s",
            "--", url,
        ]
        progress({"stage": "download", "percent": 0})
        tail = []
        last_percent = 0
        proc = subprocess.Popen(
            args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, errors="replace", env=tool_env(),
        )
        for line in proc.stdout:
            line = line.rstrip()
            tail = (tail + [line])[-30:]
            match = re.match(r"PROGRESS\s+([\d.]+)%", line)
            if match and int(float(match.group(1))) != last_percent:
                last_percent = int(float(match.group(1)))
                progress({"stage": "download", "percent": last_percent})
        if proc.wait() != 0:
            raise HelperError(last_error_line(tail))

        audio = find_file(tmp, "audio")
        if not audio:
            raise HelperError("yt-dlp finished but no audio file showed up.")
        cover = find_file(tmp, "cover")

        saved = []
        for i, out in enumerate(outputs):
            progress({"stage": "encode", "index": i + 1, "total": len(outputs)})
            offset = max(0.0, float(out["start"]))
            length = float(out["end"]) - offset
            if length <= 0:
                raise HelperError("The range for %s is empty." % out.get("title"))

            stem = safe_filename(out.get("filename") or out.get("title"))
            staged = os.path.join(tmp, "out-%d.mp3" % i)
            cmd = [ffmpeg, "-hide_banner", "-loglevel", "error", "-y"]
            if offset > 0.05:
                cmd += ["-ss", seconds(offset)]
            cmd += ["-i", audio]
            if cover:
                cmd += ["-i", cover]
            cmd += ["-t", seconds(length), "-map", "0:a:0", "-c:a", "libmp3lame", "-q:a", "0"]
            if cover:
                # Spotify shows square art, so crop the 16:9 thumbnail to a centered square.
                cmd += [
                    "-map", "1:v:0", "-c:v", "mjpeg",
                    "-vf", "crop=w='min(iw,ih)':h='min(iw,ih)'",
                    "-disposition:v:0", "attached_pic",
                ]
            cmd += ["-map_metadata", "-1", "-id3v2_version", "3"]
            for key in ("title", "artist", "album", "track"):
                if out.get(key) not in (None, ""):
                    cmd += ["-metadata", "%s=%s" % (key, out[key])]
            cmd += ["-f", "mp3", staged]
            result = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
            if result.returncode != 0:
                raise HelperError("ffmpeg couldn't write %s. %s" % (stem, last_error_line(result.stderr.splitlines())))

            dest = unique_path(save_dir, stem)
            shutil.move(staged, dest)
            entry = {"path": dest, "name": os.path.basename(dest)}
            if inbox_dir:
                shutil.copyfile(dest, os.path.join(inbox_dir, os.path.basename(dest)))
                entry["inbox"] = True
            saved.append(entry)
        return {"type": "done", "files": saved}
    finally:
        if proc and proc.poll() is None:
            proc.kill()
        shutil.rmtree(tmp, ignore_errors=True)


def reveal(path):
    path = expand(path)
    if os.path.exists(path):
        subprocess.run(["open", "-R", path])
    return {"type": "ok"}


def handle(msg):
    kind = msg.get("type")
    if kind == "check":
        send(check())
    elif kind == "info":
        send(info(msg["url"]))
    elif kind == "download":
        send(download(msg["job"], lambda p: send(dict(p, type="progress"))))
    elif kind == "reveal":
        send(reveal(msg["path"]))
    else:
        raise HelperError("Unknown request %s." % kind)


def main():
    while True:
        try:
            msg = read_message()
        except (ValueError, OSError):
            break
        if msg is None:
            break
        try:
            handle(msg)
        except BrokenPipeError:
            break
        except HelperError as e:
            log("error %s" % e)
            send({"type": "error", "message": str(e)})
        except Exception:
            log(traceback.format_exc())
            send({"type": "error", "message": "Something broke in the helper. Details are in " + LOG_PATH})


if __name__ == "__main__":
    main()
