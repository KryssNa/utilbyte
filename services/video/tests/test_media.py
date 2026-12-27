from contextlib import chdir
from io import BytesIO
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import Mock, patch

import media


FIXTURE = Path(__file__).resolve().parents[3] / "public/utilbyte-waves.mp4"
VIDEO = {
    "url": "https://rr.googlevideo.com/video", "ext": "mp4", "vcodec": "avc1",
    "acodec": "none", "width": 1920, "height": 1080, "filesize": 100,
}
AUDIO = {
    "url": "https://rr.googlevideo.com/audio", "ext": "m4a", "vcodec": "none",
    "acodec": "aac", "filesize": 20,
}
PROGRESSIVE = {**VIDEO, "url": "https://rr.googlevideo.com/combined", "acodec": "aac",
               "width": 1280, "height": 720}


class SelectionTests(unittest.TestCase):
    def test_audio_priority_before_resolution_and_codec(self):
        unknown = {**VIDEO, "acodec": None}
        small_unknown = {**PROGRESSIVE, "acodec": None}
        small_video = {**PROGRESSIVE, "vcodec": "vp9", "acodec": "none"}
        with patch.object(media, "COMPACT", False):
            for formats, expected in [
                ([VIDEO, PROGRESSIVE], (PROGRESSIVE, None)),
                ([VIDEO, small_unknown], (small_unknown, None)),
                ([unknown, PROGRESSIVE], (PROGRESSIVE, None)),
                ([unknown, small_video, AUDIO], (small_video, AUDIO)),
            ]:
                with self.subTest(formats=formats):
                    self.assertEqual(media.select_streams("YouTube", {"formats": formats}), expected)

    def test_best_compatible_pair_within_combined_limit(self):
        oversized = {**AUDIO, "filesize": media.LIMIT, "abr": 320}
        formats = [PROGRESSIVE, VIDEO, oversized, AUDIO]
        self.assertEqual(media.select_streams("YouTube", {"formats": formats}), (VIDEO, AUDIO))
        self.assertEqual(media.select_streams("YouTube", {"formats": formats[:-1]}), (PROGRESSIVE, None))
        with self.assertRaisesRegex(media.VideoError, "too_large"):
            media.select_streams("YouTube", {"formats": [VIDEO, oversized]})

    def test_compact_prefers_720p_with_audio_and_keeps_portrait_clips(self):
        portrait = {**VIDEO, "width": 1080, "height": 1920}
        small = {**PROGRESSIVE, "width": 720, "height": 1280}
        with patch.object(media, "COMPACT", True):
            for big, preferred in [(VIDEO, PROGRESSIVE), (portrait, small)]:
                self.assertEqual(media.select_streams("YouTube", {"formats": [big, preferred, AUDIO]}),
                                 (preferred, None))
                self.assertEqual(media.select_streams("YouTube", {"formats": [big, AUDIO]}),
                                 (big, AUDIO))

    def test_unsupported_audio_does_not_silently_remove_sound(self):
        unsupported = {**AUDIO, "protocol": "m3u8_native", "url": "https://rr.googlevideo.com/a.m3u8"}
        formats = [VIDEO, unsupported]
        with self.assertRaises(media.VideoError):
            media.select_streams("YouTube", {"formats": formats})
        self.assertEqual(media.select_streams("YouTube", {"formats": [*formats, PROGRESSIVE]}),
                         (PROGRESSIVE, None))

    def test_tiktok_requires_a_published_download(self):
        playback = {**PROGRESSIVE, "url": "https://v16-webapp-prime.tiktok.com/clip", "format_id": "play"}
        download = {**playback, "format_id": "download", "height": 360}
        with self.assertRaises(media.VideoError):
            media.select_streams("TikTok", {"formats": [playback]})
        self.assertEqual(media.select_streams("TikTok", {"formats": [playback, download]}), (download, None))

    def test_catalog_music_is_never_requested(self):
        clip = {**VIDEO, "url": "https://instagram.fbcdn.net/clip"}
        combined = {**PROGRESSIVE, "url": "https://instagram.fbcdn.net/combined"}
        music = {**AUDIO, "url": "https://instagram.fbcdn.net/audio"}
        info = {"formats": [combined, clip, music], "omit_music": True}
        self.assertEqual(media.select_streams("Instagram", info), (clip, None))
        with self.assertRaisesRegex(media.VideoError, "restricted"):
            media.select_streams("Instagram", {**info, "formats": [combined, music]})
        self.assertEqual(media.select_streams("Instagram", {**info, "omit_music": False}), (clip, music))

    def test_media_hosts_are_scoped_to_the_provider(self):
        for provider, host in [
            ("Pinterest", "v1.pinimg.com"), ("Instagram", "scontent.cdninstagram.com"),
            ("YouTube", "rr.googlevideo.com"), ("TikTok", "v16-webapp-prime.tiktok.com"),
        ]:
            with self.subTest(provider=provider):
                fmt = {**PROGRESSIVE, "format_id": "download", "url": f"https://{host}/video.mp4"}
                self.assertEqual(media.select_streams(provider, {"formats": [fmt]}), (fmt, None))
                for other in [host + ".example.org", "rr.googlevideo.com" if provider != "YouTube" else "v1.pinimg.com"]:
                    with self.assertRaises(media.VideoError):
                        media.select_streams(provider, {"formats": [{**fmt, "url": f"https://{other}/video.mp4"}]})

    def test_restrictions_playlists_and_manifest_formats(self):
        for attributes, error in [
            ({"is_live": True}, "unavailable"), ({"live_status": "is_upcoming"}, "unavailable"),
            ({"availability": "private"}, "restricted"), ({"is_downloadable": False}, "restricted"),
            ({"age_limit": 18}, "restricted"), ({"has_drm": True}, "restricted"),
            ({"_type": "playlist"}, "no_video"),
        ]:
            with self.subTest(attributes=attributes), self.assertRaisesRegex(media.VideoError, error):
                media.select_streams("YouTube", {**attributes, "formats": [PROGRESSIVE]})
        for updates in [
            {"url": "https://rr.googlevideo.com/a.m3u8?token=1"}, {"url": "https://rr.googlevideo.com/a.mpd"},
            {"protocol": "m3u8_native"}, {"fragments": [{"path": "1"}]}, {"has_drm": True},
            {"width": 8192, "height": 4320}, {"filesize": media.LIMIT + 1},
        ]:
            with self.subTest(updates=updates), self.assertRaises(media.VideoError):
                media.select_streams("YouTube", {"formats": [{**PROGRESSIVE, **updates}]})


class Response(BytesIO):
    def __init__(self, data, status=200, mime="video/mp4", **headers):
        super().__init__(data)
        self.status = status
        self.headers = {"Content-Type": mime, **headers}


def partial(data, span):
    return Response(data, 206, **{"Content-Range": "bytes " + span})


class TransferTests(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory()))

    def test_contiguous_ranges_with_safe_headers(self):
        dl = Mock(provider="YouTube")
        dl.urlopen.side_effect = [partial(b"abc", "0-2/5"), partial(b"de", "3-4/5")]
        path = self.folder / "clip"
        with patch.object(media, "CHUNK", 3):
            size = media.transfer(dl, {**VIDEO, "filesize": 5}, path, 5,
                                  {"User-Agent": "test", "Cookie": "test", "Authorization": "test"})
        self.assertEqual(size, 5)
        self.assertEqual(path.read_bytes(), b"abcde")
        headers = [call.args[0].headers for call in dl.urlopen.call_args_list]
        self.assertEqual([h["Range"] for h in headers], ["bytes=0-2", "bytes=3-4"])
        for h in headers:
            self.assertEqual(h["Accept-Encoding"], "identity")
            self.assertEqual(h["User-Agent"], "test")
            self.assertNotIn("Cookie", h)
            self.assertNotIn("Authorization", h)

    def test_chunked_without_a_declared_length(self):
        dl = Mock(provider="Instagram")
        dl.urlopen.return_value = Response(b"clip", mime="application/octet-stream; charset=binary",
                                           **{"Transfer-Encoding": "chunked"})
        path = self.folder / "clip"
        fmt = {"url": "https://scontent.cdninstagram.com/video.mp4"}
        self.assertEqual(media.transfer(dl, fmt, path, 4, {}), 4)
        self.assertEqual(path.read_bytes(), b"clip")
        self.assertNotIn("Range", dl.urlopen.call_args.args[0].headers)

    def test_rejects_oversized_truncated_and_inconsistent_transfers(self):
        for index, (responses, code) in enumerate([
            ([Response(b"html", mime="text/html")], "unavailable"),
            ([Response(b"123456", **{"Transfer-Encoding": "chunked"})], "too_large"),
            ([Response(b"", **{"Content-Length": "6"})], "too_large"),
            ([partial(b"a", "0-0/6")], "too_large"),
            ([Response(b"x", **{"Content-Length": "4"})], "upstream"),
            ([Response(b"")], "upstream"),
            ([Response(b"x", 206)], "upstream"),
            ([partial(b"x", "0-2/3")], "upstream"),
            ([partial(b"ab", "0-1/4"), partial(b"bcd", "1-3/4")], "upstream"),
            ([partial(b"ab", "0-1/4"), partial(b"d", "3-3/4")], "upstream"),
            ([partial(b"ab", "0-1/4"), partial(b"cde", "2-4/5")], "upstream"),
            ([partial(b"ab", "0-1/4"), Response(b"cd")], "upstream"),
        ]):
            dl = Mock(provider="YouTube")
            dl.urlopen.side_effect = responses
            with self.subTest(index=index), self.assertRaisesRegex(media.VideoError, code):
                media.transfer(dl, {"url": VIDEO["url"]}, self.folder / str(index), 5, {})

    def test_metadata_size_mismatch(self):
        dl = Mock(provider="YouTube")
        dl.urlopen.return_value = Response(b"short")
        with self.assertRaisesRegex(media.VideoError, "upstream"):
            media.transfer(dl, VIDEO, self.folder / "clip", 100, {})


class LocalMediaTests(unittest.TestCase):
    def test_vp9_is_preserved_only_when_the_player_supports_it(self):
        with tempfile.TemporaryDirectory() as folder, chdir(folder):
            clip = Path("vp9.mp4")
            subprocess.run([
                "ffmpeg", "-v", "error", "-nostdin", "-f", "lavfi", "-i", "testsrc2=size=160x90",
                "-t", "0.25", "-c:v", "libvpx-vp9", "-threads", "1", "-deadline", "realtime", str(clip),
            ], check=True, timeout=10)
            for allow, expected in [(True, "vp9"), (False, "h264")]:
                self.assertIs(media.prepare(clip, allow_vp9=allow, omit_music=True), False)
                video, audio = media.inspect(Path("video.mp4"))
                self.assertEqual(video["codec_name"], expected)
                self.assertIsNone(audio)
                Path("video.mp4").unlink()

    def test_real_remux_with_a_separate_silent_aac_track(self):
        with tempfile.TemporaryDirectory() as folder, chdir(folder):
            sound = Path("silent.m4a")
            subprocess.run([
                "ffmpeg", "-v", "error", "-nostdin", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
                "-t", "0.25", "-c:a", "aac", str(sound),
            ], check=True, timeout=10)
            self.assertIsNone(media.prepare(FIXTURE, sound))
            video, audio = media.inspect(Path("video.mp4"))
            self.assertEqual(video["codec_name"], "h264")
            self.assertEqual(audio["codec_name"], "aac")
            self.assertGreater(video["width"] * video["height"], 0)

            # Ignore a mislabeled source's audio even when the container contains it.
            combined = Path("video.mp4").rename("combined.mp4")
            self.assertIs(media.prepare(combined, omit_music=True), False)
            silent_video, final_audio = media.inspect(Path("video.mp4"))
            self.assertEqual(silent_video["codec_name"], "h264")
            self.assertIsNone(final_audio)

    def test_sound_after_silence_in_just_one_channel_is_kept(self):
        with tempfile.TemporaryDirectory() as folder, chdir(folder):
            sound = Path("right.m4a")
            subprocess.run([
                "ffmpeg", "-v", "error", "-nostdin", "-f", "lavfi", "-i", "sine=duration=0.25",
                "-af", "pan=stereo|c0=0*c0|c1=c0,adelay=1000:all=1", "-c:a", "aac", str(sound),
            ], check=True, timeout=10)
            self.assertIs(media.prepare(FIXTURE, sound), True)
            self.assertEqual(media.inspect(Path("video.mp4"))[1]["codec_name"], "aac")

    def test_optional_check_yields_to_the_job_deadline(self):
        deadline = media.time.monotonic() + 5
        with patch.dict(media.os.environ, {"VIDEO_JOB_DEADLINE": str(deadline)}), patch("media.subprocess.run") as run:
            self.assertIsNone(media._confirm_audio(FIXTURE))
            run.assert_not_called()

    def test_inconclusive_sound_probe_does_not_fail_the_video(self):
        with patch("media.subprocess.run", side_effect=[
            subprocess.TimeoutExpired("ffmpeg", 4), subprocess.CompletedProcess([], 1, stdout=b"partial"),
            subprocess.CompletedProcess([], 0, stdout=b"\0" * 16),
        ]):
            for _ in range(3):
                self.assertIsNone(media._confirm_audio(FIXTURE))

    def test_playlists_rejected_before_invoking_ffprobe(self):
        with tempfile.TemporaryDirectory() as folder, patch("media.subprocess.run") as run:
            path = Path(folder) / "fake.mp4"
            path.write_bytes(b"#EXTM3U\n#EXTINF:2,\nclip.ts\n")
            with self.assertRaisesRegex(media.VideoError, "no_video"):
                media.inspect(path)
            run.assert_not_called()
