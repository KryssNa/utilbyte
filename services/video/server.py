"""Small HTTP boundary around an isolated, one-job video worker."""

import asyncio
from collections import deque
from contextlib import suppress
from dataclasses import dataclass
import ipaddress
import json
import os
from pathlib import Path
import re
import signal
import stat
import sys
import tempfile
import time
import unicodedata
from urllib.parse import quote

from aiohttp import web

from links import parse_link


WORKER = Path(__file__).resolve().with_name("worker.py")
MAX_BODY = 6 * 1024
MAX_VIDEO = 250 * 1024 * 1024
COMPACT = os.getenv("VIDEO_PROFILE") == "compact"
JOB_TIMEOUT = 180 if COMPACT else 110
SEND_TIMEOUT = 90
MAX_TRANSFER_TIME = 600
# Only the documented Render ingress sets the Cloudflare client address.
RENDER_HOST = os.getenv("RENDER_EXTERNAL_HOSTNAME") if os.getenv("RENDER") == "true" else None
STATUS = {
    "invalid": 400, "restricted": 403, "source_verification": 403, "no_video": 404, "too_large": 413,
    "unavailable": 422, "busy": 429, "upstream": 502, "timeout": 504,
}
BASE_HEADERS = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Vary": "Origin"}


def error(code, headers, status=None):
    if not isinstance(code, str) or code not in STATUS:
        code = "upstream"
    return web.json_response({"error": code}, status=status or STATUS[code], headers=headers)


def unique_fields(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Duplicate fields")
    return obj


def safe_title(value):
    text = unicodedata.normalize("NFKC", value)
    text = re.sub(r"\.mp4$", "", text.strip(), flags=re.I)
    base = re.sub(r"[^\w-]+", " ", text).strip()[:96].strip()
    return "video" if not base or re.fullmatch(r"con|prn|aux|nul|com\d|lpt\d", base, re.I) else base


async def run_worker(directory, url, allow_vp9=False):
    env = {
        "PATH": f"{Path(sys.executable).parent}:/usr/local/bin:/usr/bin:/bin",
        "VIDEO_PROFILE": "compact" if COMPACT else "standard",
        "VIDEO_JOB_DEADLINE": str(time.monotonic() + JOB_TIMEOUT),
        "HOME": directory, "TMPDIR": directory, "LANG": "C.UTF-8", "YTDLP_NO_PLUGINS": "1",
    }
    # Use a private file so inherited pipe descriptors cannot block reaping.
    with tempfile.TemporaryFile(dir=directory) as output:
        spawn = asyncio.create_task(asyncio.create_subprocess_exec(
            sys.executable, "-B", str(WORKER), cwd=directory, env=env,
            stdin=asyncio.subprocess.PIPE, stdout=output, stderr=asyncio.subprocess.DEVNULL,
            start_new_session=True,
        ))
        try:
            process = await asyncio.shield(spawn)
            options = {"url": url}
            if allow_vp9:
                options["videoCodec"] = "vp9"
            await process.communicate(json.dumps(options).encode())
        finally:
            # Even if the browser disconnected during spawn, own the entire group.
            process = await spawn
            with suppress(ProcessLookupError):
                os.killpg(process.pid, signal.SIGKILL)
            await process.wait()

        output.seek(0)
        data = output.read(16385)
        if len(data) > 16384:
            return {"error": "upstream"}
        result = json.loads(data)
        if not isinstance(result, dict) or (process.returncode and "error" not in result):
            return {"error": "upstream"}
        return result


def client_key(request):
    # Discard spoofable forwarded chains. Group IPv6 addresses by subnet.
    if RENDER_HOST and request.headers.get("Host") in (RENDER_HOST, "video.utilbyte.app"):
        values = request.headers.getall("CF-Connecting-IP", [])
        if len(values) == 1:
            with suppress(ValueError):
                address = ipaddress.ip_address(values[0])
                if address.is_global and not address.is_multicast:
                    return hash(address.packed[:8] if address.version == 6 else address.packed)
    return hash(request.remote)


@dataclass
class Transfer:
    started: float
    peer: int
    size: int


async def send_video(request, path, title, headers, reserve):
    # Only accept a regular file in the completed job's private directory.
    try:
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or not info.st_size or info.st_nlink != 1:
            return error("upstream", headers)
        if info.st_size > MAX_VIDEO:
            return error("too_large", headers)
        source = path.open("rb")
    except OSError:
        return error("upstream", headers)

    with source:
        transfer = reserve(info.st_size)
        if transfer is None:
            return error("busy", headers)
        base = quote(safe_title(title), safe="")
        response = web.StreamResponse(headers={
            **headers, "Content-Type": "video/mp4", "Content-Length": str(info.st_size),
            "Content-Disposition": f"attachment; filename=\"video.mp4\"; filename*=UTF-8''{base}.mp4",
            "X-Video-Title": base,
            "Access-Control-Expose-Headers": "X-Video-Title, X-Video-Audio, Content-Disposition, Content-Length",
        })
        left = info.st_size
        try:
            await response.prepare(request)
            while left:
                chunk = await asyncio.to_thread(source.read, min(left, 256 * 1024))
                if not chunk:
                    raise ConnectionError("Incomplete video")
                async with asyncio.timeout(SEND_TIMEOUT):
                    await response.write(chunk)
                left -= len(chunk)
            await response.write_eof()
            return response
        finally:
            # Do not charge the unsent remainder after cancellation or failure.
            transfer.size = info.st_size - left


class Downloads:
    def __init__(self, origin):
        self.origin = origin
        self.recent = deque()
        self.transfers = deque()
        self.active = 0
        self.max_jobs = 1 if COMPACT else 2

    def reserve_transfer(self, peer, size):
        # Short-term abuse control. The host enforces the actual monthly cap.
        transfer = Transfer(time.monotonic(), peer, size)
        if COMPACT:
            while self.transfers and self.transfers[0].started <= transfer.started - 900:
                self.transfers.popleft()
            total = sum(item.size for item in self.transfers)
            client = sum(item.size for item in self.transfers if item.peer == peer)
            if total + size > 512 * 1024**2 or client + size > 300 * 1024**2:
                return None
            self.transfers.append(transfer)
        return transfer

    def admit(self, peer):
        # One event loop. Check and reserve without yielding or queueing jobs.
        now = time.monotonic()
        while self.recent and self.recent[0][0] <= now - 60:
            self.recent.popleft()
        if self.active >= self.max_jobs or len(self.recent) >= 60 or sum(ip == peer for _, ip in self.recent) >= 8:
            return False
        self.recent.append((now, peer))
        self.active += 1
        return True

    async def handle(self, request):
        if request.headers.getall("Origin", []) != [self.origin]:
            return error("restricted", BASE_HEADERS)
        headers = {**BASE_HEADERS, "Access-Control-Allow-Origin": self.origin}
        if request.method == "OPTIONS":
            return web.Response(status=204, headers={
                **headers, "Access-Control-Allow-Methods": "POST",
                "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600",
            })
        if (request.content_type != "application/json" or "Content-Encoding" in request.headers
                or len(request.headers.getall("Content-Type", [])) != 1):
            return error("invalid", headers)
        if (request.content_length or 0) > MAX_BODY:
            return error("too_large", headers)
        try:
            async with asyncio.timeout(10):
                body = json.loads((await request.read()).decode("utf-8"), object_pairs_hook=unique_fields)
            if (not isinstance(body, dict) or "url" not in body or body.keys() - {"url", "videoCodec"}
                    or ("videoCodec" in body and body["videoCodec"] != "vp9")):
                return error("invalid", headers)
            _, canonical = parse_link(body["url"])
        except web.HTTPRequestEntityTooLarge:
            return error("too_large", headers)
        except (ValueError, RecursionError):
            return error("invalid", headers)
        except TimeoutError:
            return error("timeout", headers)

        peer = client_key(request)
        if not self.admit(peer):
            return error("busy", headers)
        try:
            with tempfile.TemporaryDirectory(prefix="video-") as directory:
                try:
                    async with asyncio.timeout(JOB_TIMEOUT):
                        result = await run_worker(directory, canonical, body.get("videoCodec") == "vp9")
                except TimeoutError:
                    return error("timeout", headers)
                except (ValueError, RecursionError):
                    return error("upstream", headers)
                except OSError:
                    return error("unavailable", headers, 503)

                if "error" in result:
                    return error(result["error"], headers)
                if not isinstance(result.get("title"), str):
                    return error("upstream", headers)
                if result.get("omit_music") is True:
                    headers["X-Video-Audio"] = "music-omitted"
                elif isinstance(result.get("has_audio"), bool):
                    headers["X-Video-Audio"] = "present" if result["has_audio"] else "silent"
                try:
                    async with asyncio.timeout(MAX_TRANSFER_TIME):
                        return await send_video(request, Path(directory) / "video.mp4", result["title"], headers,
                                                lambda size: self.reserve_transfer(peer, size))
                except TimeoutError as exc:
                    # A partial MP4 cannot be replaced by an error document.
                    if request.transport:
                        request.transport.close()
                    raise ConnectionResetError("Transfer expired") from exc
        finally:
            self.active -= 1


async def health(request):
    return web.json_response({"status": "ok"}, headers=BASE_HEADERS)


def create_app():
    app = web.Application(client_max_size=MAX_BODY, handler_args={"auto_decompress": False})
    downloads = Downloads(os.getenv("VIDEO_WEB_ORIGIN", "https://utilbyte.app"))
    app.router.add_get("/healthz", health)
    app.router.add_options("/api/video/download", downloads.handle)
    app.router.add_post("/api/video/download", downloads.handle)
    return app


if __name__ == "__main__":
    web.run_app(create_app(), host=os.getenv("VIDEO_BIND", "127.0.0.1"), port=int(os.getenv("PORT", "8080")),
                access_log=None, handler_cancellation=True)
