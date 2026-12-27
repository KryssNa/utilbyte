"""Bounded transfers and local-only MP4 preparation."""

import json
import os
import re
import subprocess
import time
from pathlib import Path
from urllib.parse import urlsplit

from yt_dlp.networking import Request

from egress import allowed_media_url

LIMIT = 250 * 1024 * 1024
CHUNK = 8 * 1024 * 1024
COMPACT = os.getenv("VIDEO_PROFILE") == "compact"
MAX_PIXELS = 1920 * 1080 if COMPACT else 4096 * 2160
THREADS = "1" if COMPACT else "2"


class VideoError(Exception):
    pass


def _size(fmt):
    return int(fmt.get("filesize") or 0)


def select_streams(provider, info):
    if info.get("is_live") or info.get("live_status") in {"is_live", "is_upcoming", "post_live"}:
        raise VideoError("unavailable")
    if (info.get("has_drm") or info.get("availability") not in (None, "public", "unlisted")
            or info.get("is_downloadable") is False or info.get("age_limit", 0) and info["age_limit"] >= 18):
        raise VideoError("restricted")
    if info.get("_type", "video") != "video":
        raise VideoError("no_video")

    def usable(fmt):
        url = fmt.get("url") or ""
        return (allowed_media_url(provider, url) and not fmt.get("has_drm") and not fmt.get("fragments")
                and fmt.get("protocol") in (None, "https")
                and fmt.get("ext") in (None, "mp4", "m4a", "webm", "mov")
                and not urlsplit(url).path.lower().endswith((".m3u8", ".mpd")))

    formats = info.get("formats") or [info]
    files = list(filter(usable, formats))
    if provider == "TikTok":
        files = [f for f in files if f.get("format_id") == "download"]
        if not files:
            raise VideoError("restricted")
    if info.get("omit_music"):
        files = [f for f in files if f.get("acodec") == "none" and f.get("vcodec") not in (None, "none")]
        if not files:
            raise VideoError("restricted")
    has_separate_audio = not info.get("omit_music") and any(
        f.get("vcodec") == "none" and f.get("acodec") != "none" for f in formats)
    audio = [f for f in files if f.get("vcodec") == "none" and f.get("acodec") != "none"]
    audio.sort(key=lambda f: (f.get("ext") == "m4a", f.get("abr") or 0), reverse=True)
    choices = []
    too_big = False
    for video in files:
        if video.get("vcodec") == "none" or video.get("ext") == "m4a":
            continue
        if _size(video) > LIMIT:
            too_big = True
            continue
        sound = None
        if video.get("acodec") == "none" and has_separate_audio:
            if not audio:
                continue
            sound = next((a for a in audio if _size(a) + _size(video) <= LIMIT), None)
            if not sound:
                too_big = True
                continue
        width, height = video.get("width") or 0, video.get("height") or 0
        if width * height > MAX_PIXELS:
            continue
        # A missing codec leaves embedded audio uncertain. Prefer a known track
        # over that uncertainty, and either over a declared video-only stream.
        codec = video.get("acodec")
        score = (
            sound is not None or codec not in (None, "", "unknown", "none"),
            sound is not None or codec != "none",
            str(video.get("vcodec") or "").startswith(("h264", "avc1")),
            max(width, height) <= (1280 if COMPACT else 1920), min(width, height) or height,
            sound is None and video.get("acodec") != "none", video.get("tbr") or 0,
        )
        choices.append((score, video, sound))
    if not choices:
        if any(f.get("has_drm") for f in formats):
            raise VideoError("restricted")
        raise VideoError("too_large" if too_big else "no_video")
    _, video, sound = max(choices, key=lambda candidate: candidate[0])
    return video, sound


def transfer(dl, fmt, dest, remaining, headers):
    """Read only the chosen media. Reject truncated or overlapping byte ranges."""
    if remaining <= 0:
        raise VideoError("too_large")
    safe = {k: v for k, v in headers.items() if k.lower() in ("user-agent", "referer", "origin")}
    safe["Accept-Encoding"] = "identity"
    total = None
    size = 0
    with dest.open("xb") as output:
        for _ in range(40):
            # Some sources serve only a prefix per response.
            if dl.provider == "YouTube" or size:
                safe["Range"] = f"bytes={size}-{min(size + CHUNK, remaining) - 1}"
            with dl.urlopen(Request(fmt["url"], headers=safe)) as response:
                mime = (response.headers.get("Content-Type") or "").split(";")[0].lower()
                if mime and not mime.startswith(("video/", "audio/")) and mime not in (
                        "application/octet-stream", "application/mp4", "binary/octet-stream"):
                    raise VideoError("unavailable")
                length = int(response.headers.get("Content-Length", 0))
                stop = None
                if response.status == 206:
                    match = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)", response.headers.get("Content-Range", ""))
                    if not match:
                        raise VideoError("upstream")
                    start, end, advertised = map(int, match.groups())
                    if start != size or not start <= end < advertised or total not in (None, advertised):
                        raise VideoError("upstream")
                    total, stop = advertised, end + 1
                elif response.status == 200 and not size:
                    total = length or None
                else:
                    raise VideoError("upstream")
                if length + size > remaining or (total or 0) > remaining:
                    raise VideoError("too_large")
                while data := response.read(128 * 1024):
                    size += len(data)
                    if size > remaining:
                        raise VideoError("too_large")
                    output.write(data)
                if stop is not None and stop != size:
                    raise VideoError("upstream")
                if total is None or total == size:
                    if not size or (_size(fmt) and size != _size(fmt)):
                        raise VideoError("upstream")
                    return size
                if not stop:
                    raise VideoError("upstream")
    raise VideoError("upstream")


def _input(path):
    with path.open("rb") as stream:
        prefix = stream.read(12)
    if prefix[4:8] == b"ftyp":
        container = "mov"
    elif prefix[:4] == b"\x1a\x45\xdf\xa3":
        container = "matroska"
    else:
        raise VideoError("no_video")
    # Force a local video demuxer. Playlists and external protocols are never opened.
    return ["-protocol_whitelist", "file", "-f", container, "-i", str(path)]


def inspect(path):
    output = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height,pix_fmt:stream_disposition=attached_pic",
         "-of", "json", *_input(path)], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, timeout=10, check=True)
    streams = json.loads(output.stdout)["streams"]
    video = next((s for s in streams if s["codec_type"] == "video" and not s.get("disposition", {}).get("attached_pic")), None)
    audio = next((s for s in streams if s["codec_type"] == "audio"), None)
    return video, audio


def _confirm_audio(path) -> bool | None:
    # Some providers mux an all-zero AAC track into silent clips. Only label
    # sound if playback produces a signal. This probe never changes the MP4.
    try:
        # Give the worker time to return an already verified file.
        timeout = 4
        deadline = os.getenv("VIDEO_JOB_DEADLINE")
        if deadline and float(deadline) - time.monotonic() <= timeout + 2:
            return None
        probe = subprocess.run(
            ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-filter_threads", THREADS,
             "-threads", THREADS, "-t", "60", *_input(path), "-map", "0:a:0",
             "-af", "silenceremove=start_periods=1:start_threshold=0:start_mode=any:detection=peak",
             "-frames:a", "1", "-f", "f32le", "-"],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=timeout)
    except (subprocess.TimeoutExpired, OSError, ValueError):
        return None
    # A quiet introduction, an empty track or an inconclusive probe all keep
    # the original track and leave the player free to offer local audio.
    return True if probe.returncode == 0 and any(probe.stdout) else None


def prepare(video_path, sound_path=None, *, omit_music=False, allow_vp9=False) -> bool | None:
    video, audio = inspect(video_path)
    if not video or not 0 < video.get("width", 0) * video.get("height", 0) <= MAX_PIXELS:
        raise VideoError("no_video")
    inputs = ["-filter_threads", THREADS, "-threads", THREADS, *_input(video_path)]
    if omit_music:
        audio = None
    elif sound_path:
        _, audio = inspect(sound_path)
        if not audio:
            raise VideoError("no_video")
        inputs.extend(_input(sound_path))
    streams = ["-map", "0:V:0"]
    if omit_music:
        streams += ["-an"]
    elif audio:
        streams += ["-map", "1:a:0" if sound_path else "0:a:0",
                    "-c:a", "copy" if audio.get("codec_name") == "aac" else "aac"]
    # Only preserve VP9 when the requesting player supports this MP4 codec.
    # Copying the bitstream keeps quality and avoids a full software encode.
    copy_vp9 = allow_vp9 and video.get("codec_name") == "vp9" and video.get("pix_fmt") == "yuv420p"
    if copy_vp9 or (video.get("codec_name") == "h264" and video.get("pix_fmt") in ("yuv420p", "yuvj420p")):
        streams += ["-c:v", "copy"]
    else:
        streams += ["-c:v", "libx264", "-preset", "ultrafast" if COMPACT else "veryfast",
                    "-crf", "24" if COMPACT else "22", "-pix_fmt", "yuv420p",
                    "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-threads", THREADS]
        if COMPACT:
            streams += ["-tune", "zerolatency"]
    dest = Path("video.mp4")
    result = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-xerror", *inputs, *streams,
                             "-map_metadata", "-1", "-map_chapters", "-1", "-movflags", "+faststart",
                             "-f", "mp4", str(dest)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL, timeout=145 if COMPACT else 85)
    if dest.exists() and dest.stat().st_size >= LIMIT:
        raise VideoError("too_large")
    if result.returncode:
        raise VideoError("upstream")
    final_video, final_audio = inspect(dest)
    if omit_music and final_audio:
        raise VideoError("restricted")
    expected_codec = "vp9" if copy_vp9 else "h264"
    if not final_video or final_video.get("codec_name") != expected_codec or (audio and not final_audio):
        raise VideoError("no_video")
    # A container can declare a track with no decodable frames.
    decoded = subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-filter_threads", THREADS, "-threads", THREADS, *_input(dest),
         "-map", "0:V:0", "-frames:v", "1", "-vf", "scale=1:1", "-pix_fmt", "gray", "-f", "rawvideo", "-"],
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=10)
    if decoded.returncode or len(decoded.stdout) != 1:
        raise VideoError("no_video")
    return _confirm_audio(dest) if final_audio is not None else False
