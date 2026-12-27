"""Network boundary for one short-lived extractor process. No general URL relay."""

import io
import ipaddress
import re
import socket
import sys
from urllib.parse import urlsplit
from urllib.request import BaseHandler, addinfourl

from yt_dlp import YoutubeDL
from yt_dlp.networking._urllib import UrllibRH

# An origin can only use its own API and CDNs, including when following redirects.
DOMAINS = {
    "YouTube": ("youtube.com", "youtu.be", "youtube-nocookie.com", "googlevideo.com",
                "youtubei.googleapis.com", "ytimg.com"),
    "TikTok": ("tiktok.com", "tiktokv.com", "tiktokcdn.com", "tiktokcdn-us.com",
               "tiktokcdn-eu.com", "tiktokcdn-in.com", "tiktokv.us", "tiktokcdn-us.net",
               "tiktokrow-cdn.com", "byteoversea.com", "ibytedtos.com", "muscdn.com"),
    "Instagram": ("instagram.com", "cdninstagram.com", "fbcdn.net"),
    "Pinterest": ("pin.it", "pinterest.com", "pinimg.com"),
}


MEDIA_DOMAINS = {
    "YouTube": ("googlevideo.com",),
    "TikTok": DOMAINS["TikTok"],
    "Instagram": ("cdninstagram.com", "fbcdn.net"),
    "Pinterest": ("pinimg.com",),
}
MAX_PAGE = 12 * 1024 * 1024


def allowed_host(provider, host):
    if not isinstance(host, str) or not re.fullmatch(r"[a-z0-9.-]{1,253}", host, re.ASCII | re.I):
        return False
    host = host.lower()
    return ".." not in host and any(
        host == domain or host.endswith("." + domain) for domain in DOMAINS[provider]
    )


def allowed_url(provider, url):
    try:
        parsed = urlsplit(url)
        return (parsed.scheme == "https" and parsed.port in (None, 443)
                and parsed.username is None and parsed.password is None
                and allowed_host(provider, parsed.hostname) and "\\" not in parsed.netloc)
    except (ValueError, TypeError, AttributeError):
        return False


def allowed_media_url(provider, url):
    if not allowed_url(provider, url):
        return False
    host = urlsplit(url).hostname
    return any(host == domain or host.endswith("." + domain) for domain in MEDIA_DOMAINS[provider])


def public_ip(value):
    ip = ipaddress.ip_address(value)
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped or ip.sixtofour or ip.teredo or ip.is_site_local or ip in ipaddress.ip_network("64:ff9b::/96"):
            return False
    return ip.is_global and not ip.is_multicast and not ip.is_reserved


def install_guard(provider):
    """Validate every upstream resolution and the actual IP used by urllib.

    The worker has one job and never accepts client-supplied headers, plugins,
    cookies or proxy settings. A redirect to a different origin is checked again.
    """
    resolve = socket.getaddrinfo
    approved = set()

    def checked_lookup(host, port, *args, **kwargs):
        if port != 443 or not allowed_host(provider, host):
            raise PermissionError("Unapproved host")
        addresses = resolve(host, port, *args, **kwargs)
        if not addresses or any(not public_ip(a[4][0]) for a in addresses):
            raise PermissionError("Unapproved address")
        approved.update((a[4][0], port) for a in addresses)
        return addresses

    def guard(event, args):
        if event == "socket.connect":
            endpoint = args[1]
            if not isinstance(endpoint, tuple) or tuple(endpoint[:2]) not in approved:
                raise PermissionError("Unapproved connection")

    socket.getaddrinfo = checked_lookup
    sys.addaudithook(guard)


class PublicDownloader(YoutubeDL):
    def __init__(self, provider):
        self.provider = provider
        self.media_only = False
        self.metadata_budget = 40 * 1024 * 1024
        super().__init__({
            "quiet": True, "no_warnings": True, "noprogress": True, "logtostderr": True,
            "cachedir": False, "proxy": "", "noplaylist": True, "playlistend": 1,
            "socket_timeout": 12, "retries": 0, "extractor_retries": 0, "fragment_retries": 0,
            "skip_download": True, "js_runtimes": {"node": {}} if provider == "YouTube" else {},
            "remote_components": set(), "enable_file_urls": False, "allow_unplayable_formats": False,
        }, auto_init=False)

    def build_request_director(self, handlers, preferences=None):
        # Keep network access inside the guarded Python socket path.
        dl = self
        provider = self.provider

        class CheckOrigin(BaseHandler):
            handler_order = 50

            def https_request(self, req):
                permitted = allowed_media_url if dl.media_only else allowed_url
                if not permitted(provider, req.full_url):
                    raise PermissionError("Blocked redirect")
                req.add_header("Accept-Encoding", "identity")
                return req

            def https_response(self, req, resp):
                # Run before yt-dlp's eager decompression and redirect handlers.
                if resp.headers.get("Content-Encoding", "identity").lower() != "identity":
                    resp.close()
                    raise PermissionError("Encoded response")
                if dl.media_only and resp.code in (200, 206):
                    return resp
                remaining = min(MAX_PAGE, dl.metadata_budget)
                try:
                    data = resp.read(remaining + 1)
                finally:
                    resp.close()
                if len(data) > remaining:
                    raise PermissionError("Metadata limit")
                dl.metadata_budget -= len(data)
                result = addinfourl(io.BytesIO(data), resp.headers, resp.url, resp.code)
                result.msg, result.reason = resp.msg, resp.reason
                return result

            http_request = ftp_request = data_request = https_request

        class ApprovedRH(UrllibRH):
            def _create_instance(self, *args, **kwargs):
                opener = super()._create_instance(*args, **kwargs)
                opener.add_handler(CheckOrigin())
                return opener

        return super().build_request_director([ApprovedRH])

    def urlopen(self, request):
        url = request if isinstance(request, str) else request.url
        permitted = allowed_media_url if self.media_only else allowed_url
        if not permitted(self.provider, url):
            raise PermissionError("Unapproved source")
        response = super().urlopen(request)
        if not permitted(self.provider, response.url):
            response.close()
            raise PermissionError("Unapproved redirect")
        return response
