"""Exercise a real job process and MP4 response without contacting a platform."""

from io import BytesIO
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import AsyncMock, patch

SAMPLE = Path(__file__).resolve().parents[3] / "public" / "utilbyte-waves.mp4"
CASES = {
    "YouTube": ("https://youtu.be/Ab_12-34567", "rr.example.googlevideo.com"),
    "TikTok": ("https://www.tiktok.com/@example/video/123456789", "v16-webapp-prime.tiktok.com"),
    "Instagram": ("https://www.instagram.com/share/Example12", "scontent.cdninstagram.com"),
    "Pinterest": ("https://pin.it/Example12", "v1.pinimg.com"),
}


def offline_job():
    # Run only in the test subprocess. Replace provider metadata and HTTP responses
    # while keeping the worker, link validation, stream policy and FFmpeg intact.
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from yt_dlp import YoutubeDL
    from yt_dlp.networking import Response
    from worker import main

    def metadata(dl, url, **options):
        assert "share/Example12" not in url and "pin.it" not in url
        assert not options["download"] and not options["process"]
        return {"title": dl.provider, "formats": [{
            "format_id": "download", "url": f"https://{CASES[dl.provider][1]}/movie.mp4",
            "vcodec": "avc1", "acodec": "none", "ext": "mp4", "filesize": SAMPLE.stat().st_size,
        }]}

    def respond(dl, request):
        if isinstance(request, str):
            targets = {"Instagram": "https://www.instagram.com/reel/Example12/?ref=other",
                       "Pinterest": "https://www.pinterest.com/pin/123456/"}
            assert request == CASES[dl.provider][0]
            return Response(BytesIO(), targets[dl.provider], {})
        assert request.url == f"https://{CASES[dl.provider][1]}/movie.mp4"
        return Response(SAMPLE.open("rb"), request.url,
                        {"Content-Type": "video/mp4", "Content-Length": str(SAMPLE.stat().st_size)})

    with patch.object(YoutubeDL, "extract_info", metadata), patch.object(YoutubeDL, "urlopen", respond):
        print(json.dumps(main()))


class Pipeline(unittest.IsolatedAsyncioTestCase):
    async def test_four_public_posts_return_playable_file_bytes(self):
        import server
        from test_server import request, ORIGIN
        # The service starts a fresh interpreter, reads the file, then deletes the job.
        downloads = server.Downloads(ORIGIN)
        with patch.object(server, "WORKER", Path(__file__).resolve()):
            for platform, (url, _) in CASES.items():
                with self.subTest(platform=platform):
                    req = request(body=json.dumps({"url": url}).encode())
                    req.writer.write = AsyncMock()
                    response = await downloads.handle(req)
                    self.assertEqual(response.status, 200)
                    self.assertEqual(response.headers["X-Video-Title"], platform)
                    self.assertEqual(response.content_type, "video/mp4")
                    data = b"".join(call.args[0] for call in req.writer.write.await_args_list)
                    self.assertEqual(len(data), response.content_length)
                    self.assertGreater(len(data), 100000)
                    self.assertEqual(data[4:8], b"ftyp")
                    self.assertEqual(downloads.active, 0)


if __name__ == "__main__":
    offline_job()
