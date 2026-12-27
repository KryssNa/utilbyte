"""Validate a single provider link without fetching it or following redirects."""

import re
from urllib.parse import parse_qs, urlsplit


_YOUTUBE = {
    "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
    "youtube-nocookie.com", "www.youtube-nocookie.com",
}
_PINTEREST = re.compile(
    r"(?:(?:www|[a-z]{2})\.)?pinterest\."
    r"(?:com|ca|es|fr|de|it|pt|ch|jp|at|cl|nz|se|dk|ph|ru|co\.uk|com\.au|com\.mx|com\.br|co\.kr|co\.in)"
)
_INVALID = "Use a link to one public YouTube, TikTok, Instagram or Pinterest video."


def parse_link(value: str) -> tuple[str, str]:
    if not isinstance(value, str) or not value or len(value) > 4096:
        raise ValueError(_INVALID)
    if re.search(r"[\s\\\x00-\x1f\x7f]|%(?![0-9a-fA-F]{2})", value):
        raise ValueError(_INVALID)

    url = urlsplit(value if value.lower().startswith("https://") else "https://" + value)
    # Check the entire authority so credentials, ports and encoded hosts cannot pass.
    if not re.fullmatch(r"[A-Za-z0-9.-]+", url.netloc):
        raise ValueError(_INVALID)
    host = url.netloc.lower()
    bare = re.sub(r"^(?:www|m)\.", "", host)
    path = url.path

    if host in _YOUTUBE or host in ("youtu.be", "www.youtu.be"):
        if host in _YOUTUBE and path == "/watch":
            ids = parse_qs(url.query, keep_blank_values=True).get("v", [])
            if len(ids) != 1 or not re.fullmatch(r"[\w-]{11}", ids[0], re.ASCII):
                raise ValueError(_INVALID)
            video_id = ids[0]
        else:
            prefix = r"/(?:shorts|embed|live|v)/" if host in _YOUTUBE else "/"
            match = re.fullmatch(prefix + r"([\w-]{11})/?", path, re.ASCII)
            if not match:
                raise ValueError(_INVALID)
            video_id = match[1]
        return "YouTube", f"https://www.youtube.com/watch?v={video_id}"

    if bare == "tiktok.com" or host in ("vm.tiktok.com", "vt.tiktok.com"):
        match = re.fullmatch(
            r"/(?:(@[\w.-]+)/video|player/v1|embed/v2|v|share/video)/(\d{8,24})(?:\.html)?/?",
            path, re.ASCII,
        )
        if match:
            account = match[1] or "share"
            return "TikTok", f"https://www.tiktok.com/{account}/video/{match[2]}"
        if re.fullmatch(r"/t/[\w-]{1,164}/?", path, re.ASCII) or (
            host in ("vm.tiktok.com", "vt.tiktok.com") and re.fullmatch(r"/[\w-]{1,164}/?", path, re.ASCII)
        ):
            target = "www.tiktok.com" if path.startswith("/t/") else host
            return "TikTok", f"https://{target}{path}"

    if bare in ("instagram.com", "instagr.am"):
        share = re.fullmatch(r"/share/((?:(?:reels?|p|tv)/)?[\w-]{5,64})/?", path, re.ASCII)
        if share:
            return "Instagram", f"https://www.instagram.com/share/{share[1]}"
        match = re.fullmatch(r"/(?:[\w.]+/)?(reels?|p|tv)/([\w-]{5,64})(?:/embed)?/?", path, re.ASCII)
        if match:
            section = "reel" if match[1] == "reels" else match[1]
            return "Instagram", f"https://www.instagram.com/{section}/{match[2]}/"

    if bare == "pin.it" and re.fullmatch(r"/[\w-]{3,64}/?", path, re.ASCII):
        return "Pinterest", f"https://pin.it{path}"
    if _PINTEREST.fullmatch(host):
        match = re.fullmatch(r"/pin/(?:[^/]*--)?([0-9]{5,25})/?", path)
        if match:
            return "Pinterest", f"https://www.pinterest.com/pin/{match[1]}/"

    raise ValueError(_INVALID)
