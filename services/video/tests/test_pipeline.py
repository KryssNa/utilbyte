"""Exercise a real job process and MP4 response without contacting a platform."""

from io import BytesIO
import json
from pathlib import Path
import subprocess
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
        formats = [{
            "format_id": "download", "url": f"https://{CASES[dl.provider][1]}/movie.mp4",
            "vcodec": "avc1", "acodec": "none", "ext": "mp4", "filesize": SAMPLE.stat().st_size,
        }]
        if dl.provider == "Instagram":
            formats.append({"url": "https://scontent.cdninstagram.com/sound.m4a", "vcodec": "none",
                            "acodec": "mp4a.40.2", "ext": "m4a"})
        return {"title": dl.provider, "formats": formats}

    def respond(dl, request):
        if isinstance(request, str):
            targets = {"Instagram": "https://www.instagram.com/reel/Example12/?ref=other",
                       "Pinterest": "https://www.pinterest.com/pin/123456/"}
            assert request == CASES[dl.provider][0]
            return Response(BytesIO(), targets[dl.provider], {})
        if request.url == "https://scontent.cdninstagram.com/sound.m4a":
            # A non-silent test tone detects files with an empty or muted track.
            audio = subprocess.check_output([
                "ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "sine=duration=1",
                "-c:a", "aac", "-movflags", "+frag_keyframe+empty_moov", "-f", "mp4", "pipe:1",
            ], timeout=10)
            return Response(BytesIO(audio), request.url, {"Content-Type": "audio/mp4", "Content-Length": str(len(audio))})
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
                    self.assertEqual(response.headers["X-Video-Audio"], "present" if platform == "Instagram" else "silent")
                    self.assertEqual(response.content_type, "video/mp4")
                    data = b"".join(call.args[0] for call in req.writer.write.await_args_list)
                    self.assertEqual(len(data), response.content_length)
                    self.assertGreater(len(data), 100000)
                    self.assertEqual(data[4:8], b"ftyp")
                    if platform == "Instagram":
                        samples = subprocess.check_output([
                            "ffmpeg", "-v", "error", "-i", "pipe:0", "-map", "0:a:0",
                            "-t", "0.5", "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1",
                        ], input=data, timeout=10)
                        self.assertTrue(any(samples), "The separate Instagram audio must be audible")
                    self.assertEqual(downloads.active, 0)


if __name__ == "__main__":
    offline_job()
