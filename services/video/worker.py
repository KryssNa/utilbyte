"""Handle exactly one public post in an isolated directory, then exit."""

import json
from pathlib import Path
import re
import resource
import subprocess
import sys
from urllib.parse import urlsplit

from yt_dlp.extractor.instagram import InstagramIE
from yt_dlp.extractor.pinterest import PinterestIE
from yt_dlp.extractor.tiktok import TikTokIE
from yt_dlp.extractor.youtube import YoutubeIE
from yt_dlp.networking.exceptions import HTTPError, RequestError
from yt_dlp.utils import DownloadError, ExtractorError, GeoRestrictedError

from egress import PublicDownloader, install_guard
from links import parse_link
from media import LIMIT, VideoError, prepare, select_streams, transfer


def check_permissions(data):
    if not isinstance(data, dict):
        return
    for key in ("is_downloadable", "can_download", "allow_download", "downloadAllowed", "canDownload"):
        if data.get(key) is False:
            raise VideoError("restricted")
    if data.get("downloadDisabled") or data.get("is_private") or data.get("privateItem"):
        raise VideoError("restricted")


class PublicTikTokIE(TikTokIE):
    def _parse_aweme_video_web(self, item, *args, **kwargs):
        check_permissions(item)
        check_permissions(item.get("video"))
        for key in ("video_control", "videoControl", "item_control", "itemControl"):
            check_permissions(item.get(key))
        return super()._parse_aweme_video_web(item, *args, **kwargs)


class PublicInstagramIE(InstagramIE):
    def _extract_product_media(self, media):
        check_permissions(media)
        check_permissions(media.get("user"))
        result = super()._extract_product_media(media)
        clips = media.get("clips_metadata") or {}
        music = clips.get("music_info") or {}
        # Only request the standalone video stream for a catalog soundtrack.
        if music.get("music_asset_info") or (music.get("music_consumption_info") or {}).get("should_mute_audio"):
            result["omit_music"] = True
        return result


class PublicPinterestIE(PinterestIE):
    def _extract_video(self, data, *args, **kwargs):
        check_permissions(data)
        return super()._extract_video(data, *args, **kwargs)


EXTRACTORS = {
    "YouTube": YoutubeIE, "TikTok": PublicTikTokIE,
    "Instagram": PublicInstagramIE, "Pinterest": PublicPinterestIE,
}


def resolve(dl, url):
    # Resolve share redirects within the submitted platform, then validate the final ID again.
    provider = dl.provider
    parts = urlsplit(url)
    if parts.hostname in {"pin.it", "vm.tiktok.com", "vt.tiktok.com"} or (
            provider == "TikTok" and parts.path.startswith("/t/")) or (
            provider == "Instagram" and parts.path.startswith("/share/")):
        with dl.urlopen(url) as response:
            try:
                target, url = parse_link(response.url)
            except ValueError as exc:
                raise VideoError("unavailable") from exc
        if provider != target:
            raise VideoError("restricted")
        if target == "Instagram" and urlsplit(url).path.startswith("/share/"):
            raise VideoError("unavailable")

    extractor = EXTRACTORS[provider](dl)
    if not extractor.suitable(url):
        raise VideoError("invalid")
    # Register only the requested post extractor. Never follow a playlist or an
    # external site referenced by a Pin, or fall back to a generic page scraper.
    dl.add_info_extractor(extractor)
    info = dl.extract_info(url, download=False, process=False, ie_key=extractor.ie_key())
    if not isinstance(info, dict):
        raise VideoError("no_video")
    check_permissions(info)
    return info


def download(url, *, allow_vp9=False):
    provider, url = parse_link(url)
    install_guard(provider)
    with PublicDownloader(provider) as dl:
        info = resolve(dl, url)
        video, audio = select_streams(provider, info)
        dl.media_only = True
        headers = info.get("http_headers") or {}
        video_path = Path("source-video")
        size = transfer(dl, video, video_path, LIMIT, {**headers, **(video.get("http_headers") or {})})
        audio_path = None
        if audio:
            audio_path = Path("source-audio")
            transfer(dl, audio, audio_path, LIMIT - size, {**headers, **(audio.get("http_headers") or {})})
    omit_music = bool(info.get("omit_music"))
    has_audio = prepare(video_path, audio_path, omit_music=omit_music, allow_vp9=allow_vp9)
    title = str(info.get("title") or f"{provider} {info.get('id') or 'video'}")
    return {"title": title[:180], "omit_music": omit_music, "has_audio": has_audio}


def source_error(exc):
    """Return a stable code without sending provider messages, URLs or IDs to the browser."""
    # yt-dlp wraps errors raised by the post extractor, including HTTP failures.
    if isinstance(exc, DownloadError) and exc.exc_info and exc.exc_info[1] is not None:
        exc = exc.exc_info[1]
    if isinstance(exc, GeoRestrictedError):
        return "restricted"
    cause = exc.cause if isinstance(exc, ExtractorError) and exc.cause else exc
    if isinstance(cause, HTTPError):
        return {401: "restricted", 403: "restricted", 404: "no_video", 429: "busy"}.get(cause.status, "upstream")
    if isinstance(cause, TimeoutError) or isinstance(getattr(cause, "cause", None), TimeoutError):
        return "timeout"
    if isinstance(cause, (RequestError, OSError)):
        return "upstream"

    # Some sources return a normal page with a playback restriction instead of an HTTP error.
    message = (exc.orig_msg if isinstance(exc, ExtractorError) else str(exc)).casefold()
    if "sign in to confirm" in message or "captcha challenge" in message:
        return "source_verification"
    if any(hint in message for hint in ("rate-limit", "rate limit", "too many requests")):
        return "busy"
    if re.search(r"\b(?:sign[ -]in|log in(?:to)?|login required|requiring login for access|registered users|"
                 r"private video|restricted video|account is private|ip address is blocked from accessing)\b", message):
        return "restricted"
    if isinstance(exc, ExtractorError) and not exc.expected:
        return "upstream"
    return "unavailable"


def main():
    resource.setrlimit(resource.RLIMIT_FSIZE, (LIMIT, LIMIT))
    try:
        options = json.load(sys.stdin)
        return download(options["url"], allow_vp9=options.get("videoCodec") == "vp9")
    except VideoError as exc:
        return {"error": str(exc)}
    except (RequestError, ExtractorError, DownloadError) as exc:
        return {"error": source_error(exc)}
    except (TimeoutError, subprocess.TimeoutExpired):
        return {"error": "timeout"}
    except (subprocess.SubprocessError, OSError, ValueError, KeyError, TypeError):
        return {"error": "upstream"}


if __name__ == "__main__":
    print(json.dumps(main()))
