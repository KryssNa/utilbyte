"""Resolve a browser-readable page using the official yt-dlp wheel in a web worker."""

import json
from urllib.parse import urljoin, urlsplit

from yt_dlp import YoutubeDL
from yt_dlp.extractor.generic import GenericIE
from yt_dlp.utils import determine_ext


class OfflineDL(YoutubeDL):
    # All networking belongs to the browser. No plugins, credentials, manifest requests or JS runtimes.
    def urlopen(self, request):
        raise OSError("Only the supplied metadata is available")


class PageIE(GenericIE):
    def _extract_m3u8_formats(self, *args, **kwargs):
        return []

    def _extract_mpd_formats(self, *args, **kwargs):
        return []


def page_media(dl, source, body):
    extractor = PageIE(dl)
    schema = extractor._search_json_ld(body, "video", expected_type="VideoObject", default={})
    title = schema.get("title") or extractor._og_search_title(body, default=None)
    link = schema.get("url") or extractor._og_search_video_url(body, default=None)
    if link and determine_ext(link) in ("mp4", "webm", "m4v", "mov", "ogv", "ogg"):
        return [{"url": urljoin(source, link)}], title

    # A gallery or a page with video ads is ambiguous. Do not auto-save the first one.
    groups = {}
    for entry in extractor._parse_html5_media_entries(source, body, "video"):
        videos = [f for f in entry.get("formats", []) if f.get("vcodec") != "none"]
        if videos:
            groups[frozenset(f["url"] for f in videos)] = videos
    if len(groups) == 1:
        return next(iter(groups.values())), title
    if not groups and link:
        return [{"url": urljoin(source, link)}], title
    return [], None


def peer_media(dl, source, video_id, body):
    from yt_dlp.extractor.peertube import PeerTubeIE

    video = json.loads(body)
    if video.get("downloadEnabled") is not True or video.get("isLive") or video.get("requiresPassword"):
        return [], None
    if video_id not in (video.get("uuid"), video.get("shortUUID")):
        return [], None

    class PublicVideoIE(PeerTubeIE):
        def _call_api(self, host, video_id, path, **kwargs):
            return video if not path else {}

        def _extract_m3u8_formats(self, *args, **kwargs):
            return []

    host = urlsplit(source).hostname
    result = PublicVideoIE(dl)._real_extract(f"peertube:{host}:{video_id}")
    return result["formats"], result["title"]


def resolve(request):
    dl = OfflineDL({
        "quiet": True, "no_warnings": True, "cachedir": False,
        "js_runtimes": {}, "noplaylist": True, "skip_download": True,
    }, auto_init=False)
    if request.get("id"):
        formats, title = peer_media(dl, request["url"], request["id"], request["body"])
    else:
        formats, title = page_media(dl, request["url"], request["body"])

    choices = []
    for fmt in formats:
        url = fmt.get("url", "")
        if not url.startswith("https://") or fmt.get("has_drm") or fmt.get("vcodec") == "none":
            continue
        if (fmt.get("filesize") or 0) > request["limit"]:
            continue
        ext = fmt.get("ext") or determine_ext(url)
        if ext in ("mp4", "m4v", "mov", "webm", "ogv", "ogg", "unknown_video"):
            choices.append((fmt.get("height") or 0, ext == "mp4", url))
    if choices:
        return {"url": max(choices)[2], "title": title if isinstance(title, str) else None}
    return None


json.dumps(resolve(json.loads(request_json)))
