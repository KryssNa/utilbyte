import asyncio
import json
from pathlib import Path
import signal
import sys
import unittest
from unittest.mock import AsyncMock, Mock, patch

from aiohttp.test_utils import make_mocked_request

import server


ORIGIN = "https://utilbyte.app"
BODY = b'{"url":"https://youtu.be/Ab_12-34567?ref=123"}'
VIDEO = b"\x00\x00\x00\x18ftypisom" + bytes(300_000)


def request(method="POST", body=BODY, origin=ORIGIN, **headers):
    fields = {"Content-Type": "application/json", **headers}
    if origin is not None:
        fields["Origin"] = origin
    payload = Mock(readany=AsyncMock(side_effect=[body, b""]))
    transport = Mock()
    transport.get_extra_info.side_effect = lambda key: ("192.0.2.1", 1234) if key == "peername" else None
    return make_mocked_request(
        method, "/api/video/download", fields, payload=payload,
        transport=transport, client_max_size=server.MAX_BODY,
    )


class DownloadTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.service = server.Downloads(ORIGIN)
        self.process = Mock(pid=123456, returncode=0, wait=AsyncMock(), communicate=AsyncMock())
        self.spawn = self.enterContext(patch("server.asyncio.create_subprocess_exec", side_effect=self.start))
        self.kill = self.enterContext(patch("server.os.killpg"))
        self.job = {"title": "../Café\r\nclip.mp4"}
        self.started = asyncio.Event()

    async def start(self, *args, **kwargs):
        self.directory = Path(kwargs["cwd"])
        (self.directory / "video.mp4").write_bytes(VIDEO)
        kwargs["stdout"].write(json.dumps(self.job).encode())
        self.started.set()
        return self.process

    def assert_clean(self):
        self.kill.assert_called_once_with(self.process.pid, signal.SIGKILL)
        self.process.wait.assert_awaited_once()
        self.assertFalse(self.directory.exists())
        self.assertEqual(self.service.active, 0)

    async def test_routes_health_and_cors(self):
        app = server.create_app()
        health = make_mocked_request("GET", "/healthz")
        route = await app.router.resolve(health)
        self.assertEqual(json.loads((await route.handler(health)).body), {"status": "ok"})
        for origin in [None, "null", ORIGIN + ".example.org"]:
            for method in ["OPTIONS", "POST"]:
                response = await self.service.handle(request(method, origin=origin))
                self.assertEqual(response.status, 403)
                self.assertNotIn("Access-Control-Allow-Origin", response.headers)
        response = await self.service.handle(request("OPTIONS"))
        self.assertEqual(response.status, 204)
        self.assertEqual(response.headers["Access-Control-Allow-Origin"], ORIGIN)
        self.assertEqual(response.headers["Access-Control-Allow-Methods"], "POST")
        self.assertNotIn("Access-Control-Allow-Credentials", response.headers)
        self.spawn.assert_not_called()

    async def test_invalid_bodies_never_spawn(self):
        for req, status in [
            (request(body=b"{"), 400), (request(body=b'{"url":1}'), 400),
            (request(body=b'{"url":"http://127.0.0.1/"}'), 400),
            (request(body=b'{"url":"not-this","url":"youtu.be/Ab_12-34567"}'), 400),
            (request(body=b'{"url":"youtu.be/Ab_12-34567","proxy":"x"}'), 400),
            (request(body=b'{"url":"youtu.be/Ab_12-34567","videoCodec":"-vf"}'), 400),
            (request(body=b'{"url":"youtu.be/Ab_12-34567","videoCodec":true}'), 400),
            (request(**{"Content-Type": "text/plain"}), 400),
            (request(**{"Content-Encoding": "gzip"}), 400),
            (request(body=BODY.ljust(6145)), 413),
        ]:
            response = await self.service.handle(req)
            self.assertEqual(response.status, status)
            self.assertEqual(response.headers["Access-Control-Allow-Origin"], ORIGIN)
        self.spawn.assert_not_called()

    async def test_isolated_worker_and_chunked_file(self):
        req = request(body=BODY.ljust(6144))
        req.writer.write = AsyncMock()
        response = await self.service.handle(req)
        self.assertEqual(response.status, 200)
        self.assertEqual(response.content_type, "video/mp4")
        self.assertEqual(response.content_length, len(VIDEO))
        self.assertEqual(response.headers["X-Video-Title"], "Caf%C3%A9%20clip")
        self.assertNotIn("X-Video-Audio", response.headers)
        self.assertIn("X-Video-Title", response.headers["Access-Control-Expose-Headers"])
        self.assertTrue(response.headers["Content-Disposition"].startswith("attachment;"))
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        self.assertEqual(response.headers["X-Content-Type-Options"], "nosniff")
        chunks = [call.args[0] for call in req.writer.write.await_args_list]
        self.assertGreater(len(chunks), 1)
        self.assertEqual(b"".join(chunks), VIDEO)
        self.assertEqual(self.spawn.call_args.args, (sys.executable, "-B", str(server.WORKER)))
        options = self.spawn.call_args.kwargs
        self.assertTrue(options["start_new_session"])
        self.assertEqual(Path(options["env"]["HOME"]), self.directory)
        self.assertEqual(set(options["env"]), {
            "PATH", "HOME", "TMPDIR", "LANG", "YTDLP_NO_PLUGINS", "VIDEO_PROFILE", "VIDEO_JOB_DEADLINE",
        })
        remaining = float(options["env"]["VIDEO_JOB_DEADLINE"]) - server.time.monotonic()
        self.assertGreater(remaining, 0)
        self.assertLessEqual(remaining, server.JOB_TIMEOUT)
        self.assertEqual(json.loads(self.process.communicate.await_args.args[0]),
                         {"url": "https://www.youtube.com/watch?v=Ab_12-34567"})
        self.assert_clean()

    async def test_vp9_opt_in_only_passes_the_validated_codec(self):
        self.job = {"error": "no_video"}
        req = request(body=b'{"url":"youtu.be/Ab_12-34567?x=user","videoCodec":"vp9"}')
        self.assertEqual((await self.service.handle(req)).status, 404)
        self.assertEqual(json.loads(self.process.communicate.await_args.args[0]),
                         {"url": "https://www.youtube.com/watch?v=Ab_12-34567", "videoCodec": "vp9"})
        self.assert_clean()

    async def test_audio_header_tracks_confirmed_signal_and_unknown_state(self):
        for present, expected in [(True, "present"), (False, "silent"), (None, None)]:
            with self.subTest(present=present):
                self.job["has_audio"] = present
                req = request()
                req.writer.write = AsyncMock()
                response = await self.service.handle(req)
                self.assertEqual(response.headers.get("X-Video-Audio"), expected)
                self.assertIn("X-Video-Audio", response.headers["Access-Control-Expose-Headers"])

    async def test_omitted_music_is_disclosed_across_origins(self):
        self.job["omit_music"] = True
        self.job["has_audio"] = False
        req = request()
        req.writer.write = AsyncMock()
        response = await self.service.handle(req)
        self.assertEqual(response.headers["X-Video-Audio"], "music-omitted")
        self.assertIn("X-Video-Audio", response.headers["Access-Control-Expose-Headers"])
        self.assert_clean()

    async def test_timeout_reaps_worker(self):
        self.process.communicate.side_effect = self.block
        with patch("server.JOB_TIMEOUT", 0):
            response = await self.service.handle(request())
        self.assertEqual(response.status, 504)
        self.assert_clean()

    @staticmethod
    async def block(_data):
        await asyncio.Event().wait()

    async def test_disconnect_during_job(self):
        self.process.communicate.side_effect = self.block
        task = asyncio.create_task(self.service.handle(request()))
        await asyncio.wait_for(self.started.wait(), 2)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.assert_clean()

    async def test_disconnect_during_stream(self):
        req = request()
        req.writer.write = AsyncMock(side_effect=ConnectionResetError)
        with self.assertRaises(ConnectionResetError):
            await self.service.handle(req)
        self.assert_clean()

    async def test_interrupted_transfer_releases_unsent_bytes(self):
        with patch.object(server, "COMPACT", True):
            req = request()
            req.writer.write = AsyncMock(side_effect=[None, ConnectionResetError])
            with self.assertRaises(ConnectionResetError):
                await self.service.handle(req)
            self.assertEqual(self.service.transfers[0].size, 256 * 1024)
            self.assert_clean()

    async def test_stalled_stream_releases_slot(self):
        req = request()
        req.writer.write = AsyncMock(side_effect=self.block)
        with patch("server.SEND_TIMEOUT", 0.02), self.assertRaises(ConnectionResetError):
            await self.service.handle(req)
        self.assert_clean()

    async def test_actual_size_is_enforced(self):
        with patch("server.MAX_VIDEO", len(VIDEO) - 1):
            response = await self.service.handle(request())
        self.assertEqual(response.status, 413)
        self.assert_clean()

    async def test_worker_failures_return_only_stable_codes(self):
        for code, status in [("no_video", 404), ("restricted", 403), ("unavailable", 422),
                             ("source_verification", 403), ("too_large", 413), ("arbitrary worker detail", 502)]:
            self.job = {"error": code}
            response = await self.service.handle(request())
            self.assertEqual(response.status, status)
            self.assertEqual(json.loads(response.body), {"error": "upstream" if status == 502 else code})
            self.assertFalse(self.directory.exists())

    async def test_compact_profile_admits_only_one_job_and_propagates_to_worker(self):
        with patch.object(server, "COMPACT", True):
            self.service = server.Downloads(ORIGIN)
            self.service.active = 1
            self.assertEqual((await self.service.handle(request())).status, 429)
            self.spawn.assert_not_called()
            self.service.active = 0
            self.job = {"error": "no_video"}
            self.assertEqual((await self.service.handle(request())).status, 404)
            env = self.spawn.call_args.kwargs["env"]
            self.assertEqual(env["VIDEO_PROFILE"], "compact")
            self.assert_clean()

    async def test_trusted_client_address_is_limited_to_the_render_edge(self):
        host = "utilbyte-video.onrender.com"
        req = request(Host=host, **{"CF-Connecting-IP": "1.1.1.1"})
        with patch.object(server, "RENDER_HOST", None):
            fallback = server.client_key(req)
        with patch.object(server, "RENDER_HOST", host):
            self.assertNotEqual(server.client_key(req), fallback)
            custom = request(Host="video.utilbyte.app", **{"CF-Connecting-IP": "1.1.1.1"})
            self.assertEqual(server.client_key(custom), server.client_key(req))
            self.assertEqual(server.client_key(request(Host="elsewhere", **{"CF-Connecting-IP": "8.8.8.8"})), fallback)
            for invalid in ["local", "127.0.0.1", "1.1.1.1, 8.8.8.8"]:
                self.assertEqual(server.client_key(request(Host=host, **{"CF-Connecting-IP": invalid})), fallback)
            def key(suffix):
                return server.client_key(request(Host=host, **{"CF-Connecting-IP": "2606:4700:4700::" + suffix}))
            self.assertEqual(key("1111"), key("2222"))

    async def test_compact_transfer_caps_bytes_per_client_and_in_total(self):
        mib = 1024**2
        with patch.object(server, "COMPACT", True):
            reserve = self.service.reserve_transfer
            self.assertTrue(reserve(1, 250 * mib))
            self.assertFalse(reserve(1, 51 * mib))
            self.assertTrue(reserve(2, 250 * mib))
            self.assertFalse(reserve(3, 13 * mib))
            self.assertTrue(reserve(3, 12 * mib))
            # An exhausted budget must produce a JSON response before any MP4 bytes.
            req = request()
            self.assertEqual((await self.service.handle(req)).status, 429)
            self.assert_clean()
            now = server.time.monotonic()
            with patch("server.time.monotonic", return_value=now + 901):
                self.assertTrue(reserve(1, 250 * mib))

    async def test_slots_and_forwarded_headers_do_not_bypass_limits(self):
        self.service.active = 2
        self.assertEqual((await self.service.handle(request())).status, 429)
        self.service.active = 0
        with patch("server.run_worker", return_value={"error": "no_video"}):
            for i in range(9):
                response = await self.service.handle(request(**{"X-Forwarded-For": f"192.0.2.{i}"}))
                self.assertEqual(response.status, 404 if i < 8 else 429)
        self.spawn.assert_not_called()
